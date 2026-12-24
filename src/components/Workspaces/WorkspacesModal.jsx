import React, { useEffect } from 'react'
import Icon from '../common/Icon'
import './WorkspacesModal.css'

function formatDate(ts) {
  try {
    return new Date(ts).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })
  } catch {
    return ''
  }
}

export default function WorkspacesModal({
  workspaces = [],
  projectRoot,
  onOpen,
  onDelete,
  onSaveCurrent,
  onClose,
}) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div className="workspaces-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Espaces de travail">
        <div className="workspaces-head">
          <div>
            <strong>Espaces de travail enregistrés</strong>
            <span>Dossiers + disposition de l’interface</span>
          </div>
          <button className="workspaces-close" onClick={onClose} aria-label="Fermer"><Icon name="close" size={14} /></button>
        </div>
        <div className="workspaces-body">
          {workspaces.length === 0 ? (
            <div className="workspaces-empty">
              Aucun espace de travail enregistré. Ouvrez vos dossiers puis cliquez sur « Enregistrer l’espace actuel ».
            </div>
          ) : (
            workspaces.map((ws) => (
              <div className="workspace-item" key={ws.id}>
                <div className="workspace-item-main">
                  <span className="workspace-name">{ws.name}</span>
                  <span className="workspace-meta">
                    {(ws.folders || []).length} dossier{(ws.folders || []).length > 1 ? 's' : ''}
                    {ws.savedAt ? ` · ${formatDate(ws.savedAt)}` : ''}
                  </span>
                  <span className="workspace-folders truncate" title={(ws.folders || []).join('\n')}>
                    {(ws.folders || []).map((f) => String(f).split(/[\\/]/).filter(Boolean).pop()).join(' · ')}
                  </span>
                </div>
                <div className="workspace-actions">
                  <button type="button" className="workspaces-btn primary" onClick={() => onOpen(ws)}>Ouvrir</button>
                  <button type="button" className="workspaces-btn danger" onClick={() => onDelete(ws.id)} title="Supprimer">
                    <Icon name="trash" size={12} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="workspaces-foot">
          <span>{projectRoot ? 'Enregistre les dossiers ouverts et la disposition actuelle.' : 'Ouvrez un dossier pour enregistrer un espace.'}</span>
          <button type="button" className="workspaces-btn" onClick={onSaveCurrent} disabled={!projectRoot}>
            Enregistrer l’espace actuel
          </button>
        </div>
      </div>
    </div>
  )
}
