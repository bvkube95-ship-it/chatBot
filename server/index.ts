import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import { z } from 'zod'
import rateLimit from 'express-rate-limit'

import prisma from './db'
import SYSTEM_PROMPT from './prompts/SYSTEM_PROMPT'
import { TITLE_SYSTEM, TITLE_EXAMPLES } from './prompts/TITLE_PROMPTS'
import { authRouter, requireAuth, optionalAuth } from './auth'
import { chatsRouter } from './chats'


const app = express()
app.use(cors({
    origin: 'http://localhost:5173',
    credentials: true,
}))
app.use(express.json())
app.use(cookieParser())

app.use('/auth', authRouter)
app.use('/api/chats', requireAuth, chatsRouter)

const chatLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 20, // 20 messages per minute for one IP
    standardHeaders: true,
    legacyHeaders: false,
})

const OLLAMA_URL = 'http://localhost:11434/api/chat'
const AI_MODEL = 'qwen3.5:4b'

function parseTitle(raw: string): string | null {
    try {
        const { title } = JSON.parse(raw) as { title?: unknown }
        if (typeof title !== 'string') return null

        const clean = title
            .trim()
            .replace(/^["'«“]+|["'»”.]+$/g, '')
            .slice(0, 40)
            .trim()

        if (!clean || clean.split(/\s+/).length > 6) return null
        if (/^(okay|ok|we are|the user|let me)/i.test(clean)) return null

        return clean
    } catch {
        return null
    }
}

const chatBodySchema = z.object({
    chatId: z.string().uuid(),
    message: z.string().trim().min(1).max(10000),
})

app.post('/api/chat', chatLimiter, optionalAuth, async (req, res) => {
    const parsed = chatBodySchema.safeParse(req.body)
    if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid request' })
    }

    const { chatId, message } = parsed.data
    const userId = req.userId!

    if (userId) {
        // The chat is created together with its first message.
        // For an existing chat, make sure it belongs to this user.
        const existing = await prisma.chat.findUnique({
            where: { id: chatId },
            select: { userId: true },
        })
        if (existing && existing.userId !== userId) {
            return res.status(404).json({ error: 'Chat not found' })
        }
        if (!existing) {
            await prisma.chat.create({ data: { id: chatId, userId } })
        }
        await prisma.message.create({
            data: { chatId, sender: 'user', content: message },
        })
    }

    // Full text of the reply, collected while streaming so it can be saved
    let reply = ''
    let replySaved = false

    async function saveReply() {
        if (!userId || replySaved || !reply.trim()) return
        replySaved = true
        try {
            await prisma.message.create({
                data: { chatId, sender: 'bot', content: reply },
            })
        } catch (error) {
            console.error('Failed to save reply:', error)
        }
    }

    const controller = new AbortController()

    // Client left (Stop pressed or tab closed): stop the generation in Ollama too
    res.on('close', () => {
        if (!res.writableEnded) {
            controller.abort()
        }
    })

    try {
        const ollamaRes = await fetch(OLLAMA_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                model: AI_MODEL,
                messages: [
                    { role: 'system', content: SYSTEM_PROMPT },
                    { role: 'user', content: message }
                ],
                stream: true,
                keep_alive: '30m'
            }),
            signal: controller.signal,
        })

        if (!ollamaRes.ok || !ollamaRes.body) {
            throw new Error(`Ollama API error: ${ollamaRes.statusText}`)
        }

        // Headers are only sent with the first write
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.setHeader('Cache-Control', 'no-cache')
        res.setHeader('X-Accel-Buffering', 'no')

        const reader = ollamaRes.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''

        // Ollama streams one JSON object per line
        const forward = (line: string) => {
            if (!line.trim()) return

            const data = JSON.parse(line)
            if (data.error) throw new Error(data.error)

            // Thinking tokens arrive in message.thinking and are skipped on purpose
            const content = data.message?.content
            if (content) {
                reply += content
                res.write(content)
            }
        }

        while (true) {
            const { done, value } = await reader.read()
            if (done) break

            buffer += decoder.decode(value, { stream: true })
            const lines = buffer.split('\n')
            buffer = lines.pop() ?? ''

            for (const line of lines) forward(line)
        }

        forward(buffer)
        await saveReply()
        res.end()
    } catch (error) {
        // Whatever was generated before Stop or a failure is kept
        await saveReply()

        if ((error as Error).name === 'AbortError') {
            return
        }
        console.log(error)

        if (res.headersSent) {
            // Too late for a 500: cut the connection so the client sees the failure
            res.destroy()
        } else {
            res.status(500).json({ error: 'Internal server error' })
        }
    }
})


// --------- POST request to get chat title ---------
app.post('/api/title', optionalAuth, async (req, res) => {
    const { message } = req.body as { message: string }

    if (!message) {
        return res.status(400).json({ error: 'Message is required' })
    }

    try {
        const ollamaRes = await fetch(OLLAMA_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                model: AI_MODEL,
                messages: [
                    { role: 'system', content: TITLE_SYSTEM },
                    ...TITLE_EXAMPLES,
                    { role: 'user', content: `Message: ${message.slice(0, 500)}` },
                ],
                format: {
                    type: 'object',
                    properties: {
                        language: { type: 'string' },   // should be first
                        title: { type: 'string' },
                    },
                    required: ['language', 'title'],
                },
                think: false,
                stream: false,
                options: { temperature: 0.3, num_predict: 80 },
                keep_alive: '30m',
            }),
        })

        if (!ollamaRes.ok) {
            throw new Error(`Ollama API error: ${ollamaRes.statusText}`)
        }

        const data = await ollamaRes.json()

        res.json({ title: parseTitle(data.message.content) })
    } catch (error) {
        console.log(error)
        if (!res.headersSent) {
            res.status(500).json({ error: 'Internal server error' })
        }
    }
})

const PORT = 3001
app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`)
})