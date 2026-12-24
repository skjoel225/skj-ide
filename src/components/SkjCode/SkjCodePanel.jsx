import React, { useState } from 'react'
import TerminalPane from '../Terminal/TerminalPane'
import Icon from '../common/Icon'
import './SkjCodePanel.css'

export default function SkjCodePanel({ projectRoot }) {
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
        </div>
        {projectRoot && (
          <button
            type="button"
            className="skjcode-restart"
            onClick={() => setRestartKey(k => k + 1)}
            title="Redémarrer SKJ Code"
          >
            <Icon name="refresh" size={12} strokeWidth={1.6} /> Relancer
          </button>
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
