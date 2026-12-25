import React, { useEffect, useMemo, useState } from 'react'
import CollabMirrorPane from './CollabMirrorPane'
import Icon from '../common/Icon'
import { useHostMirrorState } from '../Collaboration/useHostMirrorState'
import './TerminalTabs.css'
import '../Collaboration/CollabMirror.css'

/**
 * Panneau terminal affiché chez l'invité pendant une session de
 * collaboration : il reproduit en direct les terminaux de l'hôte (onglets,
 * terminal actif, sortie ANSI) et transmet la saisie au PTY de l'hôte.
 */
export default function CollabTerminalMirror({
  height = 240,
  isResizing = false,
  onResizeStart,
  onResizeReset,
}) {
  const hostState = useHostMirrorState()
  const terminals = useMemo(
    () => (Array.isArray(hostState?.terminals) ? hostState.terminals : []),
    [hostState]
  )
  const hostActiveId = hostState?.activeTerminal || terminals[0]?.id || null

  // Par défaut l'invité suit le terminal actif de l'hôte. Il peut néanmoins
  // cliquer sur un autre onglet de l'hôte pour le consulter sans le changer.
  const [selectedId, setSelectedId] = useState(hostActiveId)

  useEffect(() => {
    setSelectedId(hostActiveId)
  }, [hostActiveId])

  useEffect(() => {
    if (selectedId && !terminals.some((t) => t.id === selectedId)) {
      setSelectedId(hostActiveId)
    }
  }, [terminals, selectedId, hostActiveId])

  const activeId =
    selectedId && terminals.some((t) => t.id === selectedId) ? selectedId : hostActiveId

  return (
    <div
      className={`terminal-panel collab-mirror-panel ${isResizing ? 'resizing' : ''}`}
      style={{ height: `${height}px` }}
    >
      {/* Même poignée de redimensionnement que le terminal local */}
      <div
        className={`terminal-resize-handle ${isResizing ? 'dragging' : ''}`}
        onMouseDown={onResizeStart}
        onDoubleClick={onResizeReset}
        role="separator"
        aria-orientation="horizontal"
        aria-label="Redimensionner le panneau du terminal"
        title="Glisser pour redimensionner — double-clic pour réinitialiser"
      />

      <div className="terminal-tabbar collab-mirror-tabbar">
        <div className="terminal-tabs-scroll">
          <span className="collab-mirror-pill" title="Terminal de l'hôte affiché en direct">
            <span className="collab-dot-live" /> Terminal de l’hôte
          </span>
          {terminals.map((term) => (
            <div
              key={term.id}
              className={`terminal-tab collab-mirror-tab ${activeId === term.id ? 'active' : ''}`}
              onClick={() => setSelectedId(term.id)}
              role="tab"
              aria-selected={activeId === term.id}
              title={`${term.label} — terminal de l’hôte`}
            >
              <span className="terminal-tab-icon">
                <Icon name="terminal" size={13} strokeWidth={1.5} />
              </span>
              <span className="terminal-tab-label">{term.label}</span>
              {term.id === hostActiveId && <span className="collab-mirror-live-dot" title="Terminal actif de l'hôte" />}
            </div>
          ))}
          {terminals.length === 0 && (
            <span className="collab-mirror-empty-tab">Aucun terminal ouvert chez l’hôte</span>
          )}
        </div>

        <div className="terminal-actions">
          <span className="collab-mirror-hint" title="Ce que vous tapez ici est envoyé au terminal de l'hôte">
            Sortie en direct · saisie envoyée à l’hôte
          </span>
        </div>
      </div>

      <div className="terminal-content collab-mirror-content">
        {activeId ? (
          <div className="terminal-instances">
            <div className="terminal-pane-wrap">
              <CollabMirrorPane
                key={`${activeId}`}
                channel="terminal"
                terminalId={activeId}
                fontSize={13}
              />
            </div>
          </div>
        ) : (
          <div className="collab-mirror-wait">
            <Icon name="terminal" size={22} strokeWidth={1.3} />
            <div className="collab-mirror-wait-title">Le terminal de l’hôte n’est pas ouvert</div>
            <div className="collab-mirror-wait-sub">
              Dès que l’hôte ouvre son panneau terminal, il s’affiche ici automatiquement.
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
