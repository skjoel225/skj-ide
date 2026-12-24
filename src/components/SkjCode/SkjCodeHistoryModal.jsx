import React, { useEffect, useState } from 'react'
import Icon from '../common/Icon'
import './SkjCodeHistoryModal.css'

const STORAGE_KEY = 'skj.skjcode.history'

function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((e) => e && e.id && e.text) : []
  } catch {
    return []
  }
}

function saveHistory(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 40)))
  } catch {
    // Ignore.
  }
}

function formatTime(ts) {
  try {
    return new Date(ts).toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return ''
  }
}

export default function SkjCodeHistoryModal({ onClose }) {
  const [entries, setEntries] = useState(loadHistory)
  const [expandedId, setExpandedId] = useState(null)

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const update = (next) => {
    setEntries(next)
    saveHistory(next)
  }

  const resend = (entry) => {
    window.dispatchEvent(new CustomEvent('skj:send-to-skjcode', { detail: { text: entry.text } }))
    onClose()
  }

  const rename = (entry) => {
    const name = window.prompt('Nouveau titre pour cette demande :', entry.customTitle || entry.title || '')
    if (name === null) return
    const clean = name.trim()
    update(entries.map((e) => (e.id === entry.id ? { ...e, customTitle: clean } : e)))
  }

  const remove = (entry) => {
    update(entries.filter((e) => e.id !== entry.id))
  }

  const clearAll = () => {
    if (!window.confirm('Effacer tout l’historique des demandes SKJ Code ?')) return
    update([])
  }

  const totalChars = entries.reduce((sum, e) => sum + String(e.text || '').length, 0)
  const estimateTokens = Math.round(totalChars / 4)

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div className="skjhist-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Historique SKJ Code">
        <div className="skjhist-head">
          <div>
            <strong>SKJ Code — historique des demandes</strong>
            <span>
              {entries.length} demande{entries.length > 1 ? 's' : ''} envoyée{entries.length > 1 ? 's' : ''} depuis SKJ IDE
              {totalChars > 0 ? ` · volume estimé ≈ ${estimateTokens} tokens` : ''}
            </span>
          </div>
          <button className="skjhist-close" onClick={onClose} aria-label="Fermer"><Icon name="close" size={14} /></button>
        </div>
        <div className="skjhist-body">
          {entries.length === 0 ? (
            <div className="skjhist-empty">
              Aucune demande envoyée pour le moment. Utilisez les actions « Envoyer à SKJ Code », « Corriger avec SKJ Code » ou le bouton « Contexte » du panneau SKJ Code.
            </div>
          ) : (
            entries.map((entry) => (
              <div className="skjhist-item" key={entry.id}>
                <div className="skjhist-item-head">
                  <button
                    type="button"
                    className="skjhist-title"
                    onClick={() => setExpandedId((id) => (id === entry.id ? null : entry.id))}
                    title="Afficher / masquer le texte envoyé"
                  >
                    <span className="truncate">{entry.customTitle || entry.title || 'Demande'}</span>
                    <span className="skjhist-time">{formatTime(entry.time)}</span>
                  </button>
                  <div className="skjhist-actions">
                    <button type="button" className="skjhist-btn primary" onClick={() => resend(entry)} title="Renvoyer cette demande à SKJ Code">Renvoyer</button>
                    <button type="button" className="skjhist-btn" onClick={() => rename(entry)}>Renommer</button>
                    <button type="button" className="skjhist-btn danger" onClick={() => remove(entry)} aria-label="Supprimer"><Icon name="trash" size={11} /></button>
                  </div>
                </div>
                {expandedId === entry.id && (
                  <pre className="skjhist-text">{entry.text}</pre>
                )}
              </div>
            ))
          )}
        </div>
        <div className="skjhist-foot">
          <span>Les sessions complètes restent gérées par SKJ Code dans le panneau de droite.</span>
          <button type="button" className="skjhist-btn danger" onClick={clearAll} disabled={entries.length === 0}>Tout effacer</button>
        </div>
      </div>
    </div>
  )
}
