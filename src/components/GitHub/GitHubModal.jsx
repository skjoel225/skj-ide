import React, { useCallback, useEffect, useState } from 'react'
import Icon from '../common/Icon'
import './GitHubModal.css'

export default function GitHubModal({ projectRoot, onClose }) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [data, setData] = useState(null)
  const [tab, setTab] = useState('issues')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await window.electronAPI?.github?.list?.(projectRoot)
      if (res && res.success) {
        setData(res)
      } else {
        setData(null)
        setError((res && res.error) || 'Impossible de charger les données GitHub.')
      }
    } catch (err) {
      setError(err.message || String(err))
    } finally {
      setLoading(false)
    }
  }, [projectRoot])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const openExternal = (url) => {
    if (!url) return
    try { window.electronAPI?.shell?.openExternal?.(url) } catch { /* ignore */ }
  }

  const items = tab === 'issues' ? (data?.issues || []) : (data?.pulls || [])

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div className="github-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="GitHub">
        <div className="github-head">
          <div className="github-title">
            <Icon name="github" size={18} strokeWidth={1.2} />
            <div>
              <strong>GitHub</strong>
              <span>{data?.repo?.fullName || 'Dépôt du projet'}</span>
            </div>
          </div>
          <div className="github-head-actions">
            <button type="button" className="github-btn" onClick={load} disabled={loading}>Actualiser</button>
            <button type="button" className="github-close" onClick={onClose} aria-label="Fermer"><Icon name="close" size={14} /></button>
          </div>
        </div>

        <div className="github-tabs">
          <button
            type="button"
            className={`github-tab ${tab === 'issues' ? 'active' : ''}`}
            onClick={() => setTab('issues')}
          >
            Issues <span>{data?.issues?.length ?? 0}</span>
          </button>
          <button
            type="button"
            className={`github-tab ${tab === 'pulls' ? 'active' : ''}`}
            onClick={() => setTab('pulls')}
          >
            Pull Requests <span>{data?.pulls?.length ?? 0}</span>
          </button>
        </div>

        <div className="github-body">
          {loading && <div className="github-empty">Chargement des données GitHub…</div>}
          {!loading && error && (
            <div className="github-error">
              <div>{error}</div>
              <p>Vérifiez que le projet possède un remote <code>origin</code> pointant vers GitHub.</p>
            </div>
          )}
          {!loading && !error && items.length === 0 && (
            <div className="github-empty">Aucun élément ouvert pour le moment.</div>
          )}
          {!loading && !error && items.map((item) => (
            <button
              type="button"
              key={`${tab}-${item.number}`}
              className="github-item"
              onClick={() => openExternal(item.url)}
              title={item.url}
            >
              <span className="github-item-number">#{item.number}</span>
              <span className="github-item-main">
                <span className="github-item-title">{item.title}</span>
                <span className="github-item-meta">
                  {item.user ? `par ${item.user}` : ''}
                  {item.head && item.base ? ` · ${item.head} → ${item.base}` : ''}
                  {item.created_at ? ` · ${new Date(item.created_at).toLocaleDateString('fr-FR')}` : ''}
                </span>
              </span>
              <Icon name="openExternal" size={12} />
            </button>
          ))}
        </div>

        <div className="github-foot">
          <span>Données publiques GitHub (limite : 60 requêtes/heure).</span>
        </div>
      </div>
    </div>
  )
}
