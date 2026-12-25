import React from 'react'
import CollabMirrorPane from '../Terminal/CollabMirrorPane'
import Icon from '../common/Icon'
import { useHostMirrorState } from './useHostMirrorState'
import '../SkjCode/SkjCodePanel.css'
import './CollabMirror.css'

/**
 * Panneau SKJ Code affiché chez l'invité : c'est l'agent de l'hôte qui
 * s'affiche et qui répond. Tout ce qui est tapé ici part directement dans le
 * PTY SKJ Code de l'hôte (aucune clé API ni installation locale requise).
 */
export default function CollabAgentMirror() {
  const hostState = useHostMirrorState()
  const projectName = hostState?.projectName || ''

  return (
    <div className="skjcode-panel collab-agent-mirror">
      <div className="skjcode-header">
        <div className="skjcode-title" title={projectName || 'SKJ Code — session de l’hôte'}>
          <span className="skjcode-badge">SKJ</span>
          <span className="skjcode-name">SKJ Code</span>
          {projectName && <span className="skjcode-project">{projectName}</span>}
          <span className="collab-shared-badge" title="Agent SKJ Code de l'hôte, partagé en direct">
            <span className="collab-dot-live" /> Partagé par l’hôte
          </span>
        </div>
      </div>

      <div className="collab-agent-banner">
        <Icon name="sparkle" size={12} strokeWidth={1.5} />
        <span>
          Vous utilisez l’agent SKJ Code de l’hôte. Vos messages sont envoyés directement à son agent.
        </span>
      </div>

      <div className="skjcode-terminal collab-agent-terminal">
        <CollabMirrorPane channel="agent" terminalId="skjcode-panel" fontSize={12} />
      </div>
    </div>
  )
}
