import React, { useState, useCallback, useEffect } from 'react'
import TerminalPane from './TerminalPane'
import ProblemsPanel from './ProblemsPanel'
import ErrorExplainerPanel from './ErrorExplainerPanel'
import Icon from '../common/Icon'
import { terminalService } from '../../services/terminalService'
import './TerminalTabs.css'

let nextId = 1

export default function TerminalTabs({
  cwd,
  isOpen,
  height = 240,
  isResizing = false,
  onResizeStart,
  onResizeReset,
  problems = [],
  onOpenProblem,
}) {
  const [terminals, setTerminals] = useState([
    { id: 'term-1', label: 'Terminal 1' }
  ])
  const [activeTerminal, setActiveTerminal] = useState('term-1')
  const [activeView, setActiveView] = useState('terminal')
  const [profiles, setProfiles] = useState([])
  const [errorCount, setErrorCount] = useState(0)

  useEffect(() => {
    let cancelled = false
    terminalService.profiles().then((list) => {
      if (!cancelled) setProfiles(list)
    })
    return () => { cancelled = true }
  }, [])

  const createTerminal = useCallback((options = {}) => {
    nextId++
    const id = `term-${nextId}`
    const profile = profiles.find((p) => p.id === options.profileId)
    const label = options.label || (profile ? profile.label : `Terminal ${nextId}`)
    const termCwd = options.cwd || cwd
    setTerminals(prev => [...prev, { id, label, cwd: termCwd, profileId: options.profileId }])
    setActiveTerminal(id)
    setActiveView('terminal')
    return id
  }, [cwd, profiles])

  React.useEffect(() => {
    const handleExecute = (e) => {
      const { command } = e.detail
      if (command) {
        window.electronAPI.terminal.input(activeTerminal, command + '\r')
      }
    }
    const handleNewTerminal = () => createTerminal()
    const handleShowProblems = () => setActiveView('problems')
    const handleShowErrorExplainer = () => setActiveView('errors')
    const handleRunTask = (e) => {
      const { command, title, cwd: taskCwd } = e.detail || {}
      if (!command) return
      const id = createTerminal({ label: title, cwd: taskCwd })
      // The new pane creates its PTY on mount; give it a moment, then send.
      setTimeout(() => {
        try {
          window.electronAPI.terminal.input(id, command + '\r')
        } catch {
          // Ignore — the terminal may not be ready yet.
        }
      }, 700)
    }
    window.addEventListener('skj:terminal:execute', handleExecute)
    window.addEventListener('skj:terminal:new', handleNewTerminal)
    window.addEventListener('skj:show-problems', handleShowProblems)
    window.addEventListener('skj:show-error-explainer', handleShowErrorExplainer)
    window.addEventListener('skj:terminal:run', handleRunTask)
    return () => {
      window.removeEventListener('skj:terminal:execute', handleExecute)
      window.removeEventListener('skj:terminal:new', handleNewTerminal)
      window.removeEventListener('skj:show-problems', handleShowProblems)
      window.removeEventListener('skj:show-error-explainer', handleShowErrorExplainer)
      window.removeEventListener('skj:terminal:run', handleRunTask)
    }
  }, [activeTerminal, createTerminal])

  const closeTerminal = useCallback((id) => {
    setTerminals(prev => {
      const remaining = prev.filter(t => t.id !== id)
      if (remaining.length === 0) {
        // Always keep at least one terminal placeholder
        return [{ id: 'term-1', label: 'Terminal 1' }]
      }
      return remaining
    })
    setActiveTerminal(prev => {
      if (prev === id) {
        const remaining = terminals.filter(t => t.id !== id)
        return remaining[remaining.length - 1]?.id || 'term-1'
      }
      return prev
    })
  }, [terminals])

  if (!isOpen) return null

  return (
    <div
      className={`terminal-panel ${isResizing ? 'resizing' : ''}`}
      style={{ height: `${height}px` }}
    >
      {/* Poignée de redimensionnement (glisser vers le haut / le bas) */}
      <div
        className={`terminal-resize-handle ${isResizing ? 'dragging' : ''}`}
        onMouseDown={onResizeStart}
        onDoubleClick={onResizeReset}
        role="separator"
        aria-orientation="horizontal"
        aria-label="Redimensionner le panneau du terminal"
        title="Glisser pour redimensionner — double-clic pour réinitialiser"
      />
      {/* Terminal tab bar */}
      <div className="terminal-tabbar">
        <div className="terminal-tabs-scroll">
          {terminals.map(term => (
            <div
              key={term.id}
              className={`terminal-tab ${activeView === 'terminal' && activeTerminal === term.id ? 'active' : ''}`}
              onClick={() => { setActiveTerminal(term.id); setActiveView('terminal') }}
              role="tab"
              aria-selected={activeView === 'terminal' && activeTerminal === term.id}
            >
              <span className="terminal-tab-icon"><Icon name="terminal" size={13} strokeWidth={1.5} /></span>
              <span>{term.label}</span>
              {terminals.length > 1 && (
                <button
                  className="terminal-tab-close"
                  onClick={(e) => { e.stopPropagation(); closeTerminal(term.id) }}
                  title="Close terminal"
                  aria-label="Close terminal"
                >×</button>
              )}
            </div>
          ))}
          <div
            className={`terminal-tab problems-tab ${activeView === 'problems' ? 'active' : ''}`}
            onClick={() => setActiveView('problems')}
            role="tab"
            aria-selected={activeView === 'problems'}
          >
            <span className="terminal-tab-icon"><Icon name="warning" size={12} strokeWidth={1.5} /></span>
            <span>Problems</span>
            {problems.length > 0 && (
              <span className="terminal-problem-badge">{problems.length}</span>
            )}
          </div>
          <div
            className={`terminal-tab problems-tab error-explainer-tab ${activeView === 'errors' ? 'active' : ''}`}
            onClick={() => setActiveView('errors')}
            role="tab"
            aria-selected={activeView === 'errors'}
            title="Erreurs du terminal traduites et expliquées en français par Groq"
          >
            <span className="terminal-tab-icon"><Icon name="sparkle" size={12} strokeWidth={1.5} /></span>
            <span>Erreurs IA</span>
            {errorCount > 0 && (
              <span className="terminal-error-badge">{errorCount}</span>
            )}
          </div>
        </div>

        <div className="terminal-actions">
          {profiles.length > 0 && (
            <select
              className="terminal-profile-select"
              value=""
              title="New terminal with a specific shell"
              aria-label="Terminal profile"
              onChange={(e) => {
                const profileId = e.target.value
                e.target.value = ''
                if (profileId) createTerminal({ profileId })
              }}
            >
              <option value="">Shell…</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          )}
          <button
            className="terminal-action-btn"
            onClick={() => createTerminal()}
            title="New Terminal"
            aria-label="New terminal"
          ><Icon name="plus" size={15} strokeWidth={1.6} /></button>
        </div>
      </div>

      {/* Terminal instances */}
      <div className="terminal-content">
        <div className={`terminal-instances ${activeView === 'terminal' ? '' : 'hidden'}`}>
          {terminals.map(term => (
            <TerminalPane
              key={term.id}
              id={term.id}
              cwd={term.cwd || cwd}
              profileId={term.profileId}
              isActive={activeView === 'terminal' && activeTerminal === term.id}
            />
          ))}
        </div>
        {activeView === 'problems' && (
          <div className="problems-wrapper">
            <ProblemsPanel
              problems={problems}
              projectRoot={cwd}
              onOpenFile={onOpenProblem}
            />
          </div>
        )}
        <div className={`error-explainer-wrapper ${activeView === 'errors' ? '' : 'hidden'}`}>
          <ErrorExplainerPanel
            projectRoot={cwd}
            terminals={terminals}
            onEntryCountChange={setErrorCount}
          />
        </div>
      </div>
    </div>
  )
}
