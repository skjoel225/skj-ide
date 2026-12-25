import React, { useState } from 'react'
import TerminalPane from '../Terminal/TerminalPane'
import Icon from '../common/Icon'
import '../Collaboration/CollabMirror.css'
import './SkjCodePanel.css'

export default function SkjCodePanel({ projectRoot, isSharing = false }) {
  const [restartKey, setRestartKey] = useState(0)

  const projectName = projectRoot
    ? projectRoot.split(/[\\/]/).filter(Boolean).pop()
    : ''

  return (
    <div className="skjcode-panel">
      <div className="skjcode-header">
        <div className="skjcode-title" title={projectRoot || 'SKJ Code'}>
          <span className="skjcode-badge">SKJ</span>
          <span className="skjcode-name">SKJ Code</span>
          {projectName && <span className="skjcode-project">{projectName}</span>}
          {isSharing && (
            <span
              className="collab-shared-badge"
              title="Les invités voient et utilisent cet agent SKJ Code en direct"
            >
              <span className="collab-dot-live" /> Partagé
            </span>
          )}
        </div>
        {projectRoot && (
          <div className="skjcode-actions">
            <button
              type="button"
              className="skjcode-restart"
              onClick={() => window.dispatchEvent(new Event('skj:skjcode-send-context'))}
              title="Envoyer le fichier actif et la position du curseur à SKJ Code"
            >
              <Icon name="file" size={12} strokeWidth={1.5} /> Contexte
            </button>
            <button
              type="button"
              className="skjcode-restart"
              onClick={() => window.dispatchEvent(new Event('skj:show-skjcode-history'))}
              title="Historique des demandes envoyées à SKJ Code"
            >
              <Icon name="history" size={12} strokeWidth={1.5} /> Historique
            </button>
            <button
              type="button"
              className="skjcode-restart"
              onClick={() => setRestartKey(k => k + 1)}
              title="Redémarrer SKJ Code"
            >
              <Icon name="refresh" size={12} strokeWidth={1.6} /> Relancer
            </button>
          </div>
        )}
      </div>

      {projectRoot ? (
        <div className="skjcode-terminal">
          <TerminalPane
            key={`${projectRoot}-${restartKey}`}
            id="skjcode-panel"
            cwd={projectRoot}
            profileId="skjcode"
            isActive={true}
            fontSize={12}
          />
        </div>
      ) : (
        <div className="skjcode-empty">
          <div className="skjcode-empty-logo">
            <span className="skjcode-badge large">SKJ</span>
            <div className="skjcode-empty-title">SKJ Code</div>
          </div>
          <p>Ouvrez un dossier pour lancer SKJ Code sur votre projet.</p>
        </div>
      )}
    </div>
  )
}
