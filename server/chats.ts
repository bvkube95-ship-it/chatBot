import { Router, Request } from 'express'
import { z } from 'zod'
import prisma from './db'

export const chatsRouter = Router()

const idSchema = z.string().uuid()
const titleSchema = z.object({ title: z.string().trim().min(1).max(100) })

// In Prisma, `where: { userId: undefined }` means "no filter" and would return
// EVERYONE's chats. requireAuth guarantees the id, this is a safety net.
function getUserId(req: Request): string {
    if (!req.userId) throw new Error('requireAuth must run before this route')
    return req.userId
}

// All chats of the signed-in user, newest first, in the shape the frontend uses
chatsRouter.get('/', async (req, res) => {
    const chats = await prisma.chat.findMany({
        where: { userId: getUserId(req) },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
            id: true,
            title: true,
            messages: {
                orderBy: { createdAt: 'asc' },
                select: { id: true, content: true, sender: true },
            },
        },
    })

    res.json({
        chats: chats.map((chat) => ({
            id: chat.id,
            title: chat.title ?? undefined,
            messages: chat.messages.map((m) => ({
                id: m.id,
                message: m.content,
                sender: m.sender === 'user' ? 'user' : 'bot',
            })),
        })),
    })
})

// Save the chat title
chatsRouter.patch('/:id', async (req, res) => {
    const userId = getUserId(req)
    const id = idSchema.safeParse(req.params.id)
    const body = titleSchema.safeParse(req.body)

    if (!id.success || !body.success) {
        return res.status(400).json({ error: 'Invalid request' })
    }

    // userId is part of the filter, so only your own chat can be changed
    const { count } = await prisma.chat.updateMany({
        where: { id: id.data, userId },
        data: { title: body.data.title },
    })

    if (count === 0) return res.status(404).json({ error: 'Chat not found' })
    res.json({ ok: true })
})