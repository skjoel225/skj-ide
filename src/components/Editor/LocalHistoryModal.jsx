import React, { useCallback, useEffect, useState } from 'react'
import Icon from '../common/Icon'
import './LocalHistoryModal.css'

function formatDate(ts) {
  try {
    return new Date(ts).toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  } catch {
    return ''
  }
}

function formatSize(bytes) {
  if (!Number.isFinite(bytes)) return ''
  if (bytes < 1024) return `${bytes} o`
  return `${(bytes / 1024).toFixed(1)} Ko`
}

export default function LocalHistoryModal({ projectRoot, filePath, onClose }) {
  const [loading, setLoading] = useState(true)
  const [snapshots, setSnapshots] = useState([])
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await window.electronAPI?.history?.list?.(filePath)
      if (res && res.success) setSnapshots(res.snapshots || [])
      else setError((res && res.error) || 'Impossible de charger l’historique.')
    } catch (err) {
      setError(err.message || String(err))
    } finally {
      setLoading(false)
    }
  }, [filePath])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const handleRestore = async (snap) => {
    setBusyId(snap.id)
    try {
      const res = await window.electronAPI?.history?.read?.(filePath, snap.id)
      if (!res || !res.success) {
        setError((res && res.error) || 'Instantané illisible.')
        return
      }
      window.dispatchEvent(new CustomEvent('skj:history:restore', {
        detail: { filePath, content: res.content },
      }))
      onClose()
    } finally {
      setBusyId('')
    }
  }

  const handleCompare = async (snap) => {
    setBusyId(snap.id)
    try {
      const res = await window.electronAPI?.history?.read?.(filePath, snap.id)
      if (!res || !res.success) {
        setError((res && res.error) || 'Instantané illisible.')
        return
      }
      window.dispatchEvent(new CustomEvent('skj:history:compare', {
        detail: { filePath, content: res.content, time: snap.time },
      }))
      onClose()
    } finally {
      setBusyId('')
    }
  }

  const handleClear = async () => {
    if (!window.confirm('Effacer tout l’historique local de ce fichier ?')) return
    await window.electronAPI?.history?.clear?.(filePath)
    setSnapshots([])
  }

  const name = String(filePath || '').split(/[\\/]/).pop()

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div className="history-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Historique local">
        <div className="history-head">
          <div>
            <strong>Historique local</strong>
            <span className="history-file" title={filePath}>{name}</span>
          </div>
          <button className="history-close" onClick={onClose} aria-label="Fermer"><Icon name="close" size={14} /></button>
        </div>
        <div className="history-body">
          {loading && <div className="history-empty">Chargement…</div>}
          {!loading && error && <div className="history-error">{error}</div>}
          {!loading && !error && snapshots.length === 0 && (
            <div className="history-empty">
              Aucun instantané pour ce fichier. Une copie est enregistrée à chaque sauvegarde (Ctrl+S).
            </div>
          )}
          {!loading && !error && snapshots.map((snap) => (
            <div className="history-item" key={snap.id}>
              <div className="history-item-main">
                <span className="history-time">{formatDate(snap.time)}</span>
                <span className="history-size">{formatSize(snap.size)}</span>
              </div>
              <div className="history-item-actions">
                <button className="history-btn" onClick={() => handleCompare(snap)} disabled={busyId === snap.id}>Comparer</button>
                <button className="history-btn primary" onClick={() => handleRestore(snap)} disabled={busyId === snap.id}>Restaurer</button>
              </div>
            </div>
          ))}
        </div>
        <div className="history-foot">
          <span>15 derniers instantanés conservés localement (contenu non suivi par Git).</span>
          <button className="history-btn danger" onClick={handleClear} disabled={snapshots.length === 0}>Effacer l’historique</button>
        </div>
      </div>
    </div>
  )
}
