import React, { useEffect, useState } from 'react'
import { collaborationService } from '../../services/collaborationService'
import './CollabMirror.css'

/**
 * Calque transparent affiché au-dessus de toute l'application : dessine le
 * pointeur de chaque participant (flèche colorée + pseudo) à sa position en
 * direct, comme le pointeur d'un partage d'écran.
 */
export default function CollabCursorsOverlay() {
  const [pointers, setPointers] = useState(() => collaborationService.getRemotePointers())
  const [roomId, setRoomId] = useState(() => collaborationService.roomId)

  useEffect(() => {
    const unsubPointers = collaborationService.onChange('remote-pointers', (list) => {
      setPointers(Array.isArray(list) ? list : [])
    })
    const unsubRoom = collaborationService.onChange('room', (room) => {
      setRoomId(room ? room.roomId : null)
      setPointers(collaborationService.getRemotePointers())
    })
    const unsubParticipants = collaborationService.onChange('participants', () => {
      // Un participant parti sans laisser de pointeur : on resynchronise.
      setPointers(collaborationService.getRemotePointers())
    })
    return () => {
      unsubPointers()
      unsubRoom()
      unsubParticipants()
    }
  }, [])

  if (!roomId || pointers.length === 0) return null

  return (
    <div className="collab-pointer-overlay" aria-hidden="true">
      {pointers.map((p) => {
        const clicked = p.downAt && Date.now() - p.downAt < 380
        const edgeClasses = [
          p.y < 0.07 ? 'near-top' : '',
          p.x > 0.82 ? 'near-right' : '',
        ].filter(Boolean).join(' ')
        return (
          <div
            key={p.userId}
            className={`collab-pointer ${clicked ? 'clicked' : ''} ${edgeClasses}`}
            style={{
              left: `${p.x * 100}%`,
              top: `${p.y * 100}%`,
              '--pointer-color': p.color || '#4d8df0',
            }}
          >
            <span className="collab-pointer-pulse" />
            <svg
              className="collab-pointer-arrow"
              viewBox="0 0 24 24"
              width="22"
              height="22"
              aria-hidden="true"
            >
              <path
                d="M4 2.5 L4 19.5 L8.9 15.1 L12.1 22 L15.1 20.6 L11.9 13.9 L18.7 13.5 Z"
                fill="currentColor"
                stroke="#ffffff"
                strokeWidth="1.15"
                strokeLinejoin="round"
              />
            </svg>
            <span className="collab-pointer-label">{p.username || 'Collaborateur'}</span>
          </div>
        )
      })}
    </div>
  )
}
