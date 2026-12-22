import { useState, useMemo, useEffect } from 'react'
import useFavicon from './hooks/useFavicon'
import useElementHeight from './hooks/useElementHeight'
import useToast from './hooks/useToast'
import useDrafts from './hooks/useDrafts'
import useChatTitles from './hooks/useChatTitles'
import useChats from './hooks/useChats'
import useAuth from './hooks/useAuth'
import useAuthError from './hooks/useAuthError'

import ChatInput from './components/ChatInput'
import ChatMessages from './components/ChatMessages'
import Sidebar from './components/Sidebar'
import Toast from './components/Toast'
import AuthModal from './components/AuthModal'
import ConfirmClearModal from './components/ConfirmClearModal'
import SignInButton from './components/SignInButton'
import ConfirmLogoutModal from './components/ConfirmLogoutModal'

import { getRandomGreeting } from './utils/greetings'
import { fetchChats } from './utils/chatApi'

import './App.css'
import './components/styles/shared.css'

function App() {
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false)
  const [activeChatId, setActiveChatId] = useState<string | null>(null)
  const [isAuthOpen, setIsAuthOpen] = useState(false)
  const [isLogoutConfirmOpen, setIsLogoutConfirmOpen] = useState(false)
  const { user, isLoading: isAuthLoading, logout } = useAuth()

  const { draftText, setDraftText, clearDraft } = useDrafts(activeChatId)

  const {
    chats,
    setChats,
    typingChatIds,
    isBotTyping,
    sendMessage,
    cancelReply,
  } = useChats({
    activeChatId,
    setActiveChatId,
    onMessageSent: clearDraft,
  })
  
  useEffect(() => {
    if (!user) return
    let cancelled = false

    fetchChats()
      .then((loaded) => {
        if (cancelled) return
        // Local chats (sent while loading was in progress) remain at the top
        setChats((prev) => {
          const localIds = new Set(prev.map((c) => c.id))
          return [...prev, ...loaded.filter((c) => !localIds.has(c.id))]
        })
      })
      .catch((e) => console.error(e))

    return () => { cancelled = true }
  }, [user?.id])

  const { chatsWithTitles } = useChatTitles(chats, setChats, typingChatIds)
  const activeTitle = chatsWithTitles.find((c) => c.id === activeChatId)?.title

  const { toast, showToast, hideToast } = useToast({
    hideWhen: !isBotTyping,
    resetOn: activeChatId
  })
  useAuthError(showToast)

  const [inputWrapperRef, inputHeight] = useElementHeight<HTMLDivElement>()
  useFavicon(typingChatIds.size > 0)

  const activeChat = chats.find((c) => c.id === activeChatId)
  const currentMessages = activeChat?.messages ?? []
  const isEmpty = currentMessages.length === 0

  const greetings = useMemo(() => getRandomGreeting(), [activeChatId])

  // While the session is still loading we don't know yet, so nobody is a guest
  const isGuest = !isAuthLoading && !user

  function createNewChat() {
    if (isGuest && chats.length > 0) {
      setIsClearConfirmOpen(true)
      return
    }
    setActiveChatId(null)
  }

  function resetChats() {
    cancelReply()
    setChats([])
    setActiveChatId(null)
  }

  function clearGuestChat() {
    resetChats()
    setIsClearConfirmOpen(false)
  }

  async function handleLogout() {
    await logout()
    resetChats()
  }

  function openAuth() {
    setIsAuthOpen(true)
  }

  return (
    <div className="app-shell">
      <Sidebar 
        chats={chatsWithTitles}
        activeChatId={activeChatId}
        onSelectChat={setActiveChatId}
        onNewChat={createNewChat}
        user={user}
        isAuthLoading={isAuthLoading}
        onSignIn={openAuth}
        onLogout={() => setIsLogoutConfirmOpen(true)}
      />
      <div 
        className={`app-container ${isEmpty ? 'empty-state' : ''}`}
        style={{ '--input-height': `${inputHeight}px` } as React.CSSProperties}
      >
        {!isEmpty && (
          <header className={`topbar ${isGuest ? 'topbar-guest' : ''}`}>
            <h1 className="topbar-title">{activeTitle}</h1>
          </header>
        )}
        {toast && (
          <Toast 
            key={toast.id}
            message={toast.message}
            onDone={hideToast}
          />
        )}
        <ChatMessages 
          chatId={activeChatId}
          chatMessages={currentMessages}
          isBotTyping={isBotTyping}
          inputHeight={inputHeight}
        />
        <div className="chat-input-wrapper" ref={inputWrapperRef}>
          {isEmpty && (
              <p className="welcome-message">
                {greetings}
              </p>
          )}
          <ChatInput 
              isBotTyping={isBotTyping}
              onSend={sendMessage}
              onCancel={cancelReply}
              onBlockedSend={() => showToast('Wait for the response to finish, or press Stop.')}
              inputText={draftText}
              setInputText={setDraftText}
          />
          {!isEmpty && (
              <p className="ai-mistakes-message">AI can make mistakes</p>
          )}
        </div>
      </div>
        {!user && !isAuthLoading && <SignInButton onClick={openAuth} />}
        {isAuthOpen && <AuthModal onClose={() => setIsAuthOpen(false)} />}
        {isClearConfirmOpen && (
        <ConfirmClearModal
          onClose={() => setIsClearConfirmOpen(false)}
          onClear={clearGuestChat}
          onSignIn={() => {
            setIsClearConfirmOpen(false)
            setIsAuthOpen(true)
          }}
        />
      )}
      {user && isLogoutConfirmOpen && (
        <ConfirmLogoutModal
          user={user}
          onClose={() => setIsLogoutConfirmOpen(false)}
          onConfirm={async () => {
            setIsLogoutConfirmOpen(false)
            await handleLogout()
          }}
        />
      )}
    </div>
  )
}

export default App