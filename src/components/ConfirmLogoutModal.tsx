import { useEffect, useState } from 'react'
import type { User } from '../utils/authApi'
import './styles/Modal.css'

interface ConfirmLogoutModalProps {
  user: User
  onClose: () => void
  onConfirm: () => void
}

function ConfirmLogoutModal({ user, onClose, onConfirm }: ConfirmLogoutModalProps) {
  const [avatarFailed, setAvatarFailed] = useState(false)
  const initial = (user.name ?? user.email).trim().charAt(0).toUpperCase()

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      className="modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="logout-title">
        <button className="modal-close" onClick={onClose} aria-label="Close">×</button>

        <h2 id="logout-title" className="modal-title logout-modal-title">Log out of NYX Assist?</h2>

        <div className="logout-account">
          {user.avatarUrl && !avatarFailed ? (
            <img
              className="logout-avatar"
              src={user.avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
            />
          ) : (
            <span className="logout-avatar logout-avatar-fallback">{initial}</span>
          )}
          <div className="logout-account-info">
            {user.name && <span className="logout-account-name">{user.name}</span>}
            <span className="logout-account-email">{user.email}</span>
          </div>
        </div>

        <p className="modal-text">To access your chats, you'll need to sign in again.</p>

        <div className="modal-actions">
          <button className="modal-btn-light" onClick={onConfirm} autoFocus>Log out</button>
          <button className="modal-btn-secondary" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}

export default ConfirmLogoutModal