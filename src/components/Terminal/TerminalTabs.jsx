import React, { useState, useCallback, useEffect, useRef } from 'react'
import TerminalPane from './TerminalPane'
import ProblemsPanel from './ProblemsPanel'
import ErrorExplainerPanel from './ErrorExplainerPanel'
import Icon from '../common/Icon'
import { terminalService } from '../../services/terminalService'
import { collaborationService } from '../../services/collaborationService'
import { settingsService } from '../../services/settingsService'
import { toastService } from '../../services/toastService'
import { notifyDesktop } from '../../services/notificationService'
import './TerminalTabs.css'

const TERMINAL_STATE_KEY = 'skj.terminalState'
const HISTORY_KEY = 'skj.terminalHistory'
const VALID_VIEWS = ['terminal', 'problems', 'errors']

let nextId = 1

function termNumber(id) {
  const n = Number(String(id || '').replace(/^term-/, ''))
  return Number.isFinite(n) ? n : 0
}

function loadTerminalState() {
  try {
    const raw = localStorage.getItem(TERMINAL_STATE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || !Array.isArray(parsed.terminals) || parsed.terminals.length === 0) return null
    const terminals = parsed.terminals
      .filter((t) => t && typeof t.id === 'string')
      .map((t) => ({
        id: t.id,
        label: typeof t.label === 'string' && t.label ? t.label : t.id,
        cwd: typeof t.cwd === 'string' ? t.cwd : undefined,
        profileId: typeof t.profileId === 'string' ? t.profileId : undefined,
      }))
    if (terminals.length === 0) return null
    return {
      terminals,
      activeTerminal: terminals.some((t) => t.id === parsed.activeTerminal)
        ? parsed.activeTerminal
        : terminals[0].id,
      activeView: VALID_VIEWS.includes(parsed.activeView) ? parsed.activeView : 'terminal',
      splitTerminalId:
        typeof parsed.splitTerminalId === 'string' &&
        parsed.splitTerminalId !== parsed.activeTerminal &&
        terminals.some((t) => t.id === parsed.splitTerminalId)
          ? parsed.splitTerminalId
          : null,
    }
  } catch {
    return null
  }
}

function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string').slice(0, 80) : []
  } catch {
    return []
  }
}

function defaultProfileId() {
  const id = settingsService.get('defaultShell')
  return id || undefined
}

function makeInitialTerminals() {
  const saved = loadTerminalState()
  if (saved) {
    nextId = Math.max(nextId, ...saved.terminals.map((t) => termNumber(t.id)))
    return { terminals: saved.terminals, activeTerminal: saved.activeTerminal, activeView: saved.activeView, splitTerminalId: saved.splitTerminalId }
  }
  const profileId = defaultProfileId()
  return {
    terminals: [{ id: 'term-1', label: 'Terminal 1', profileId }],
    activeTerminal: 'term-1',
    activeView: 'terminal',
    splitTerminalId: null,
  }
}

export default function TerminalTabs({
  cwd,
  isOpen,
  height = 240,
  isResizing = false,
  onResizeStart,
  onResizeReset,
  problems = [],
  onOpenProblem,
  isSharing = false,
}) {
  const initialRef = useRef(null)
  if (initialRef.current === null) initialRef.current = makeInitialTerminals()
  const initial = initialRef.current

  const [terminals, setTerminals] = useState(initial.terminals)
  const [activeTerminal, setActiveTerminal] = useState(initial.activeTerminal)
  const [activeView, setActiveView] = useState(initial.activeView)
  const [splitTerminalId, setSplitTerminalId] = useState(initial.splitTerminalId || null)
  const [profiles, setProfiles] = useState([])
  const [errorCount, setErrorCount] = useState(0)
  const [hasUnreadExplanation, setHasUnreadExplanation] = useState(false)
  const [renamingId, setRenamingId] = useState(null)
  const [renameValue, setRenameValue] = useState('')
  const [history, setHistory] = useState(loadHistory)
  const [showHistory, setShowHistory] = useState(false)
  const historyRef = useRef(null)

  const activeViewRef = useRef(activeView)
  activeViewRef.current = activeView
  const activeTerminalRef = useRef(activeTerminal)
  activeTerminalRef.current = activeTerminal
  const terminalsRef = useRef(terminals)
  terminalsRef.current = terminals

  // Publie la liste des terminaux de l'hôte (onglets, terminal actif) pour
  // que les invités affichent exactement les mêmes terminaux en direct.
  useEffect(() => {
    collaborationService.publishHostTerminals({
      terminals: terminals.map((t) => ({ id: t.id, label: t.label })),
      activeTerminal,
      activeView,
    })
  }, [terminals, activeTerminal, activeView])

  // Quand l'hôte ferme le panneau terminal (démontage), les invités n'ont
  // plus de terminal à afficher.
  useEffect(() => {
    return () => {
      collaborationService.publishHostTerminals({ terminals: [], activeTerminal: null, activeView: 'terminal' })
    }
  }, [])

  const profilesRef = useRef(profiles)
  profilesRef.current = profiles
  const taskTitlesRef = useRef(new Map())
  const taskScanRef = useRef(new Map())
  const pendingCommandsRef = useRef(new Map())

  // Envoie la commande de tâche dès que le PTY est réellement prêt.
  useEffect(() => {
    const sendPending = (id) => {
      const pending = pendingCommandsRef.current.get(id)
      if (!pending) return
      pendingCommandsRef.current.delete(id)
      try {
        window.electronAPI.terminal.input(id, pending + '\r')
      } catch {
        // Ignore.
      }
    }
    const onReady = (e) => {
      if (e.detail && e.detail.id) sendPending(e.detail.id)
    }
    const onClosed = (e) => {
      if (e.detail && e.detail.terminalId) pendingCommandsRef.current.delete(e.detail.terminalId)
    }
    window.addEventListener('skj:terminal-ready', onReady)
    window.addEventListener('skj:terminal-closed', onClosed)
    return () => {
      window.removeEventListener('skj:terminal-ready', onReady)
      window.removeEventListener('skj:terminal-closed', onClosed)
    }
  }, [])

  // Détecte la fin des tâches (sentinelle émise par le shell) même si le
  // terminal reste ouvert : « __SKJ_TASK_DONE__<id>__<code> ».
  useEffect(() => {
    const off = terminalService.onData((id, data) => {
      const prev = taskScanRef.current.get(id) || ''
      const combined = prev + String(data)
      if (!combined.includes('__SKJ_TASK_DONE__')) {
        taskScanRef.current.set(id, combined.slice(-60))
        return
      }
      const clean = combined.replace(/__SKJ_TASK_DONE__([\w-]+?)__(-?\d+)/g, (full, taskTermId, code) => {
        const title = taskTitlesRef.current.get(taskTermId) || 'Tâche'
        taskTitlesRef.current.delete(taskTermId)
        window.dispatchEvent(new CustomEvent('skj:task-finished', {
          detail: { terminalId: taskTermId, code: Number(code), title },
        }))
        return ''
      })
      taskScanRef.current.set(id, clean.slice(-60))
    })
    return off
  }, [])

  useEffect(() => {
    let cancelled = false
    terminalService.profiles().then((list) => {
      if (!cancelled) setProfiles(list)
    })
    return () => { cancelled = true }
  }, [])

  // ─── Persistance des onglets / vue active / split ─────────────────
  useEffect(() => {
    try {
      localStorage.setItem(
        TERMINAL_STATE_KEY,
        JSON.stringify({
          terminals: terminals.map((t) => ({
            id: t.id,
            label: t.label,
            ...(t.cwd ? { cwd: t.cwd } : {}),
            ...(t.profileId ? { profileId: t.profileId } : {}),
          })),
          activeTerminal,
          activeView,
          splitTerminalId,
        })
      )
    } catch {
      // Ignore storage errors.
    }
  }, [terminals, activeTerminal, activeView, splitTerminalId])

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 80)))
    } catch {
      // Ignore storage errors.
    }
  }, [history])

  // Fermer le menu d'historique au clic extérieur.
  useEffect(() => {
    if (!showHistory) return
    const onDown = (e) => {
      if (historyRef.current && !historyRef.current.contains(e.target)) setShowHistory(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [showHistory])

  const createTerminal = useCallback((options = {}) => {
    const maxExisting = Math.max(0, ...terminalsRef.current.map((t) => termNumber(t.id)))
    nextId = Math.max(nextId, maxExisting) + 1
    const id = `term-${nextId}`
    const profileId = options.profileId || defaultProfileId()
    const profile = profiles.find((p) => p.id === profileId)
    const label = options.label || (profile ? profile.label : `Terminal ${nextId}`)
    const termCwd = options.cwd || undefined
    setTerminals(prev => [...prev, { id, label, cwd: termCwd, profileId }])
    if (options.split) {
      setSplitTerminalId(id)
      setActiveView('terminal')
    } else {
      setActiveTerminal(id)
      setActiveView('terminal')
    }
    return id
  }, [profiles])

  React.useEffect(() => {
    const handleExecute = (e) => {
      const { command } = e.detail
      if (command) {
        window.electronAPI.terminal.input(activeTerminal, command + '\r')
      }
    }
    const handleNewTerminal = () => createTerminal()
    const handleShowProblems = () => setActiveView('problems')
    const handleShowErrorExplainer = () => {
      setActiveView('errors')
      setHasUnreadExplanation(false)
    }
    const handleRunTask = (e) => {
      const { command, title, cwd: taskCwd } = e.detail || {}
      if (!command) return
      const profileId = defaultProfileId()
      const id = createTerminal({ label: title, cwd: taskCwd, profileId })
      const taskTitle = title || command
      taskTitlesRef.current.set(id, taskTitle)
      taskScanRef.current.delete(id)
      window.dispatchEvent(new CustomEvent('skj:task-started', {
        detail: { terminalId: id, title: taskTitle },
      }))
      // Encapsule la commande avec une sentinelle de fin (code de sortie)
      // pour prévenir l'utilisateur quand la tâche se termine.
      const prof = profilesRef.current.find((p) => p.id === profileId)
      const shell = String((prof && prof.shell) || profileId || 'powershell').toLowerCase()
      const marker = `__SKJ_TASK_DONE__${id}__`
      const isCmd = profileId === 'cmd' || /(^|[\\/])cmd(\.exe)?$/.test(shell)
      const isBash =
        profileId === 'gitbash' ||
        profileId === 'wsl' ||
        profileId === 'bash' ||
        /(^|[\\/])(bash|sh|zsh|fish)(\.exe)?$/.test(shell)
      let wrapped
      if (isCmd) {
        wrapped = `${command} & echo ${marker}%ERRORLEVEL%`
      } else if (isBash) {
        wrapped = `${command}; echo "${marker}$?"`
      } else {
        wrapped = `${command}; $skjTaskCode = if ($LASTEXITCODE -ne $null) { $LASTEXITCODE } elseif ($?) { 0 } else { 1 }; Write-Host "${marker}$skjTaskCode"`
      }
      // La commande sera envoyée dès que le PTY sera prêt (événement
      // skj:terminal-ready), avec un délai de secours si l'événement manque.
      pendingCommandsRef.current.set(id, wrapped)
      setTimeout(() => {
        const pending = pendingCommandsRef.current.get(id)
        if (!pending) return
        pendingCommandsRef.current.delete(id)
        try {
          window.electronAPI.terminal.input(id, pending + '\r')
        } catch {
          // Ignore.
        }
      }, 6000)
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
    window.dispatchEvent(new CustomEvent('skj:terminal-closed', { detail: { terminalId: id } }))
    const remaining = terminalsRef.current.filter(t => t.id !== id)
    if (remaining.length === 0) {
      const maxExisting = Math.max(0, ...terminalsRef.current.map((t) => termNumber(t.id)))
      nextId = Math.max(nextId, maxExisting) + 1
      const freshId = `term-${nextId}`
      setTerminals([{ id: freshId, label: 'Terminal 1', profileId: defaultProfileId() }])
      setActiveTerminal(freshId)
      setSplitTerminalId(null)
      return
    }
    setTerminals(remaining)
    setSplitTerminalId(current => (current === id ? null : current))
    if (activeTerminal === id) {
      const next = remaining[remaining.length - 1]
      setActiveTerminal(next.id)
      setSplitTerminalId(current => (current === next.id ? null : current))
    }
  }, [activeTerminal])

  const handleNewTerminal = () => createTerminal()

  const handleToggleSplit = () => {
    if (splitTerminalId) {
      setSplitTerminalId(null)
      return
    }
    createTerminal({ split: true })
  }

  const handleRestartTerminal = () => {
    const id = activeTerminal
    if (!id) return
    setTerminals(prev => prev.map(t => (t.id === id ? { ...t, restartKey: (t.restartKey || 0) + 1 } : t)))
    toastService.info('Terminal relancé', undefined, { duration: 1600 })
  }

  const recordCommand = useCallback((command) => {
    const cmd = String(command || '').trim()
    if (!cmd) return
    setHistory(prev => {
      if (prev[0] === cmd) return prev
      return [cmd, ...prev].slice(0, 80)
    })
  }, [])

  const runFromHistory = (command) => {
    const target = activeTerminal
    setShowHistory(false)
    if (!target || !command) return
    try {
      terminalService.input(target, command + '\r')
    } catch {
      // Ignore.
    }
  }

  const clearHistory = () => {
    setHistory([])
    setShowHistory(false)
  }

  // ─── Renommage d'un onglet ────────────────────────────────────────
  const startRename = (term, e) => {
    e.stopPropagation()
    setRenamingId(term.id)
    setRenameValue(term.label || '')
  }

  const commitRename = () => {
    const id = renamingId
    if (!id) return
    const value = renameValue.trim()
    if (value) {
      setTerminals(prev => prev.map(t => (t.id === id ? { ...t, label: value } : t)))
    }
    setRenamingId(null)
    setRenameValue('')
  }

  const cancelRename = () => {
    setRenamingId(null)
    setRenameValue('')
  }

  // ─── Pastille « nouvelle erreur expliquée » en arrière-plan ───────
  const handleExplained = useCallback((entry) => {
    if (activeViewRef.current === 'errors') return
    setHasUnreadExplanation(true)
    const summary = entry?.summary || 'Nouvelle erreur analysée dans le terminal.'
    toastService.info('Erreur expliquée', summary, {
      duration: 5000,
      action: { label: 'Voir', onClick: () => setActiveView('errors') },
    })
    notifyDesktop('Erreur expliquée', summary)
  }, [])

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
              className={`terminal-tab ${
                activeView === 'terminal' && (activeTerminal === term.id || splitTerminalId === term.id)
                  ? 'active'
                  : ''
              } ${splitTerminalId === term.id ? 'split-pane' : ''}`}
              onClick={() => {
                if (renamingId === term.id) return
                if (splitTerminalId && term.id === splitTerminalId) {
                  setSplitTerminalId(activeTerminal)
                  setActiveTerminal(term.id)
                } else {
                  setActiveTerminal(term.id)
                }
                setActiveView('terminal')
              }}
              onDoubleClick={(e) => startRename(term, e)}
              role="tab"
              aria-selected={activeView === 'terminal' && activeTerminal === term.id}
              title={term.cwd ? `${term.label} — ${term.cwd}` : `${term.label} (double-clic pour renommer)`}
            >
              <span className="terminal-tab-icon"><Icon name="terminal" size={13} strokeWidth={1.5} /></span>
              {renamingId === term.id ? (
                <input
                  className="terminal-tab-rename"
                  value={renameValue}
                  autoFocus
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === 'Enter') commitRename()
                    else if (e.key === 'Escape') cancelRename()
                  }}
                  aria-label="Nom du terminal"
                />
              ) : (
                <span className="terminal-tab-label">{term.label}</span>
              )}
              {terminals.length > 1 && renamingId !== term.id && (
                <button
                  className="terminal-tab-close"
                  onClick={(e) => { e.stopPropagation(); closeTerminal(term.id) }}
                  title="Fermer le terminal"
                  aria-label="Fermer le terminal"
                ><Icon name="close" size={11} strokeWidth={1.6} /></button>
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
            onClick={() => {
              setActiveView('errors')
              setHasUnreadExplanation(false)
            }}
            role="tab"
            aria-selected={activeView === 'errors'}
            title="Erreurs du terminal traduites et expliquées automatiquement"
          >
            <span className="terminal-tab-icon"><Icon name="sparkle" size={12} strokeWidth={1.5} /></span>
            <span>Erreurs IA</span>
            {errorCount > 0 && (
              <span className="terminal-error-badge">{errorCount}</span>
            )}
            {hasUnreadExplanation && activeView !== 'errors' && (
              <span className="terminal-unread-dot" title="Nouvelle erreur expliquée" />
            )}
          </div>
        </div>

        <div className="terminal-actions" ref={historyRef}>
          {isSharing && (
            <span className="collab-shared-badge" title="Ce terminal est affiché en direct aux invités de la session">
              <span className="collab-dot-live" /> Partagé
            </span>
          )}
          {profiles.length > 0 && (
            <select
              className="terminal-profile-select"
              value=""
              title="Nouveau terminal avec un shell précis"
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
            onClick={() => setShowHistory(v => !v)}
            title="Historique des commandes"
            aria-label="Historique des commandes"
          >
            <Icon name="history" size={14} strokeWidth={1.5} />
          </button>
          {showHistory && (
            <div className="terminal-history-menu" role="menu">
              <div className="terminal-history-head">
                <span>Historique</span>
                {history.length > 0 && (
                  <button type="button" onClick={clearHistory}>Effacer</button>
                )}
              </div>
              {history.length === 0 ? (
                <div className="terminal-history-empty">Aucune commande enregistrée.</div>
              ) : (
                <div className="terminal-history-list">
                  {history.slice(0, 25).map((cmd, i) => (
                    <button
                      key={`${cmd}-${i}`}
                      type="button"
                      className="terminal-history-item"
                      title={cmd}
                      onClick={() => runFromHistory(cmd)}
                    >
                      {cmd}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <button
            className={`terminal-action-btn ${splitTerminalId ? 'active' : ''}`}
            onClick={handleToggleSplit}
            title={splitTerminalId ? 'Fermer la division' : 'Diviser le terminal'}
            aria-label={splitTerminalId ? 'Fermer la division' : 'Diviser le terminal'}
          >
            <Icon name="split" size={14} strokeWidth={1.5} />
          </button>
          <button
            className="terminal-action-btn"
            onClick={handleRestartTerminal}
            title="Relancer le terminal actif"
            aria-label="Relancer le terminal actif"
          >
            <Icon name="refresh" size={13} strokeWidth={1.6} />
          </button>
          <button
            className="terminal-action-btn"
            onClick={() => createTerminal()}
            title="Nouveau terminal"
            aria-label="Nouveau terminal"
          ><Icon name="plus" size={15} strokeWidth={1.6} /></button>
        </div>
      </div>

      {/* Terminal instances */}
      <div className="terminal-content">
        <div className={`terminal-instances ${activeView === 'terminal' ? '' : 'hidden'} ${splitTerminalId ? 'split' : ''}`}>
          {terminals.map(term => {
            const shown = term.id === activeTerminal || term.id === splitTerminalId
            return (
              <div
                key={term.id}
                className="terminal-pane-wrap"
                style={{ display: shown ? 'flex' : 'none' }}
              >
                <TerminalPane
                  key={`${term.id}:${term.restartKey || 0}`}
                  id={term.id}
                  cwd={term.cwd || cwd}
                  profileId={term.profileId}
                  isActive={activeView === 'terminal' && (term.id === activeTerminal || term.id === splitTerminalId)}
                  onCommand={recordCommand}
                />
              </div>
            )
          })}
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
            isActive={activeView === 'errors'}
            onExplained={handleExplained}
            onEntryCountChange={setErrorCount}
          />
        </div>
      </div>
    </div>
  )
}
