import React, { useEffect, useState } from 'react'
import { toastService } from '../../services/toastService'
import Icon from './Icon'
import './ToastContainer.css'

const TYPE_ICONS = {
  success: 'check',
  error: 'error',
  warning: 'warning',
  info: 'info',
}

export default function ToastContainer() {
  const [toasts, setToasts] = useState([])

  useEffect(() => toastService.subscribe(setToasts), [])

  if (toasts.length === 0) return null

  return (
    <div className="toast-container" role="region" aria-live="polite" aria-label="Notifications">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`toast toast-${toast.type || 'info'}`}
          role={toast.type === 'error' ? 'alert' : 'status'}
        >
          <span className="toast-icon">
            <Icon name={toast.icon || TYPE_ICONS[toast.type] || 'info'} size={15} strokeWidth={1.6} />
          </span>
          <div className="toast-body">
            {toast.title && <div className="toast-title">{toast.title}</div>}
            {toast.message && <div className="toast-message">{toast.message}</div>}
          </div>
          {toast.action && toast.action.label && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                try {
                  toast.action.onClick?.()
                } finally {
                  toastService.dismiss(toast.id)
                }
              }}
            >
              {toast.action.label}
            </button>
          )}
          <button
            type="button"
            className="toast-close"
            onClick={() => toastService.dismiss(toast.id)}
            aria-label="Fermer la notification"
            title="Fermer"
          >
            <Icon name="close" size={11} strokeWidth={1.6} />
          </button>
        </div>
      ))}
    </div>
  )
}
