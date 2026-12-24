import React, { useEffect, useMemo, useRef, useState } from 'react'
import { collaborationService } from '../../services/collaborationService'
import { stripAnsi } from '../Terminal/errorDetection'
import Icon from '../common/Icon'
import './CollabPanel.css'

function formatTime(ts) {
  try {
    return new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase()
}

export default function CollabPanel() {
  const [room, setRoom] = useState(() =>
    collaborationService.roomId
      ? { roomId: collaborationService.roomId, isHost: collaborationService.isHost, username: collaborationService.username }
      : null
  )
  const [open, setOpen] = useState(false)
  const [participants, setParticipants] = useState(() => collaborationService.getParticipants())
  const [messages, setMessages] = useState(() => collaborationService.getChatMessages())
  const [sharedTerminal, setSharedTerminal] = useState(() => collaborationService.getSharedTerminal())
  const [sharing, setSharing] = useState(() => collaborationService.terminalSharing)
  const [draft, setDraft] = useState('')
  const [unread, setUnread] = useState(0)
  const [copied, setCopied] = useState('')
  const [showTerminal, setShowTerminal] = useState(false)
  const listRef = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => {
    const unsubRoom = collaborationService.onChange('room', (next) => {
      setRoom(next || null)
      if (!next) {
        setOpen(false)
        setUnread(0)
        setDraft('')
      }
      setParticipants(collaborationService.getParticipants())
      setMessages(collaborationService.getChatMessages())
      setSharedTerminal(collaborationService.getSharedTerminal())
      setSharing(collaborationService.terminalSharing)
    })
    const unsubStatus = collaborationService.onChange('status', () => {
      const rid = collaborationService.roomId
      setRoom(rid ? { roomId: rid, isHost: collaborationService.isHost, username: collaborationService.username } : null)
    })
    const unsubParticipants = collaborationService.onChange('participants', (list) => setParticipants(list || []))
    const unsubChat = collaborationService.onChange('chat-message', (msg) => {
      setMessages(collaborationService.getChatMessages())
      if (msg && !msg.isSelf) {
        setUnread((n) => (openRef.current ? n : n + 1))
      }
    })
    const unsubShared = collaborationService.onChange('shared-terminal', (data) => setSharedTerminal(data || { text: '' }))
    const unsubSharing = collaborationService.onChange('terminal-sharing', (enabled) => setSharing(!!enabled))
    return () => {
      unsubRoom()
      unsubStatus()
      unsubParticipants()
      unsubChat()
      unsubShared()
      unsubSharing()
    }
  }, [])

  const openRef = useRef(open)
  useEffect(() => {
    openRef.current = open
  }, [open])

  useEffect(() => {
    if (!open) return
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [messages, open])

  useEffect(() => {
    if (open) {
      setUnread(0)
      setTimeout(() => inputRef.current?.focus(), 80)
    }
  }, [open])

  const sharedText = useMemo(() => {
    if (!sharedTerminal || !sharedTerminal.text) return ''
    return stripAnsi(sharedTerminal.text).slice(-6000)
  }, [sharedTerminal])

  const unreadShared = !!(sharedTerminal && sharedTerminal.text && !open)

  if (!room) return null

  const inviteLink = `skj-ide://join/${room.roomId}`

  const copy = async (text, kind) => {
    try {
      if (window.electronAPI?.clipboard?.writeText) await window.electronAPI.clipboard.writeText(text)
      else await navigator.clipboard.writeText(text)
      setCopied(kind)
      setTimeout(() => setCopied((c) => (c === kind ? '' : c)), 1800)
    } catch {
      // Ignore.
    }
  }

  const send = () => {
    const text = draft.trim()
    if (!text) return
    collaborationService.sendChatMessage(text)
    setDraft('')
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  return (
    <div className="collab-wrap">
      <button
        type="button"
        className={`collab-pill ${open ? 'active' : ''}`}
        onClick={() => setOpen((v) => !v)}
        title="Collaboration : participants, chat et terminal partagé"
      >
        <span className="collab-avatars">
          {participants.slice(0, 4).map((p) => (
            <span
              key={p.userId}
              className="collab-avatar"
              style={{ backgroundColor: p.color || '#4d8df0' }}
              title={p.username + (p.isSelf ? ' (vous)' : '')}
            >
              {initials(p.username)}
            </span>
          ))}
        </span>
        <span className="collab-pill-text">
          {participants.length} en ligne
        </span>
        <span className="collab-chat-icon">
          <Icon name="chat" size={14} strokeWidth={1.5} />
          {unread > 0 && <span className="collab-unread">{unread}</span>}
          {unread === 0 && unreadShared && <span className="collab-unread dot" />}
        </span>
      </button>

      {open && (
        <div className="collab-popup" role="dialog" aria-label="Panneau de collaboration">
          <div className="collab-head">
            <div>
              <div className="collab-title">
                <span className="collab-dot-live" /> Session {room.roomId}
              </div>
              <div className="collab-sub">{room.isHost ? 'Vous êtes l’hôte' : 'Invité'}</div>
            </div>
            <button type="button" className="collab-close" onClick={() => setOpen(false)} aria-label="Fermer" title="Fermer">
              <Icon name="close" size={13} />
            </button>
          </div>

          <div className="collab-section collab-people">
            <div className="collab-section-title">Participants</div>
            <div className="collab-people-list">
              {participants.map((p) => (
                <span className="collab-person" key={p.userId} title={p.username}>
                  <span className="collab-dot" style={{ backgroundColor: p.color || '#4d8df0' }} />
                  <span className="truncate">{p.username}{p.isSelf ? ' (vous)' : ''}</span>
                </span>
              ))}
            </div>
            <div className="collab-cursor-hint">
              Les curseurs des participants s’affichent automatiquement dans l’éditeur.
            </div>
          </div>

          <div className="collab-section collab-invite">
            <div className="collab-invite-row">
              <span className="collab-code">{room.roomId}</span>
              <button type="button" className="collab-mini-btn" onClick={() => copy(room.roomId, 'code')}>
                {copied === 'code' ? 'Code copié' : 'Copier le code'}
              </button>
              <button type="button" className="collab-mini-btn accent" onClick={() => copy(inviteLink, 'link')} title={inviteLink}>
                {copied === 'link' ? 'Lien copié' : "Copier le lien d'invitation"}
              </button>
            </div>
          </div>

          <div className="collab-section collab-terminal-toggle">
            <label className="collab-switch">
              <input
                type="checkbox"
                checked={sharing}
                onChange={(e) => collaborationService.setTerminalSharing(e.target.checked)}
              />
              <span>Partager mon terminal actif (lecture seule)</span>
            </label>
            {sharedText && (
              <button
                type="button"
                className="collab-mini-btn"
                onClick={() => setShowTerminal((v) => !v)}
                style={{ marginTop: 6 }}
              >
                {showTerminal ? 'Masquer' : 'Afficher'} le terminal partagé{sharedTerminal.from ? ` de ${sharedTerminal.from}` : ''}
              </button>
            )}
            {showTerminal && sharedText && (
              <pre className="collab-shared-terminal">{sharedText}</pre>
            )}
          </div>

          <div className="collab-section collab-chat">
            <div className="collab-section-title">Chat</div>
            <div className="collab-messages" ref={listRef}>
              {messages.length === 0 ? (
                <div className="collab-empty">Aucun message. Écrivez pour discuter avec les participants.</div>
              ) : (
                messages.map((msg) => (
                  <div key={msg.id} className={`collab-msg ${msg.isSelf ? 'self' : ''}`}>
                    <div className="collab-msg-meta">
                      <span className="collab-dot" style={{ backgroundColor: msg.color || '#4d8df0' }} />
                      <span className="collab-msg-author">{msg.username}</span>
                      <span className="collab-msg-time">{formatTime(msg.time)}</span>
                    </div>
                    <div className="collab-msg-text">{msg.text}</div>
                  </div>
                ))
              )}
            </div>
            <div className="collab-input-row">
              <input
                ref={inputRef}
                type="text"
                className="collab-input"
                placeholder="Écrire un message…"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    send()
                  }
                }}
              />
              <button type="button" className="collab-send" onClick={send} disabled={!draft.trim()} title="Envoyer" aria-label="Envoyer">
                <Icon name="send" size={13} strokeWidth={1.6} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
