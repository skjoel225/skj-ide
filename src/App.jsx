import React, { useState, useCallback, useEffect, useRef } from 'react'
import TitleBar from './components/TitleBar/TitleBar'
import FileTree from './components/Explorer/FileTree'
import ContextMenu from './components/Explorer/ContextMenu'
import TabBar from './components/Editor/TabBar'
import TerminalTabs from './components/Terminal/TerminalTabs'
import ActivityBar from './components/ActivityBar/ActivityBar'
import SearchPane from './components/Sidebar/SearchPane'
import SourceControlPane from './components/Sidebar/SourceControlPane'
import ExtensionsPane from './components/Sidebar/ExtensionsPane'
import StatusBar from './components/StatusBar/StatusBar'
import SkjCodePanel from './components/SkjCode/SkjCodePanel'
import CollabTerminalMirror from './components/Terminal/CollabTerminalMirror'
import CollabAgentMirror from './components/Collaboration/CollabAgentMirror'
import CollabCursorsOverlay from './components/Collaboration/CollabCursorsOverlay'
import MigrationModal from './components/Migration/MigrationModal'
import CollaborationModal from './components/Collaboration/CollaborationModal'
import PermissionsModal from './components/Collaboration/PermissionsModal'
import UpdateNotification from './components/Updater/UpdateNotification'
import StartCenter from './components/Start/StartCenter'
import WhatsNewModal from './components/WhatsNew/WhatsNewModal'
import LocalHistoryModal from './components/Editor/LocalHistoryModal'
import WorkspacesModal from './components/Workspaces/WorkspacesModal'
import GitHubModal from './components/GitHub/GitHubModal'
import SkjCodeHistoryModal from './components/SkjCode/SkjCodeHistoryModal'
import { getWorkspaces, saveWorkspace, deleteWorkspace } from './services/workspaceService'
import Icon from './components/common/Icon'
import ToastContainer from './components/common/ToastContainer'
import { applyTemplate } from './services/templateService'
import { APP_VERSION } from './data/whatsNew'
import { fileService } from './services/fileService'
import { projectService } from './services/projectService'
import { collaborationService } from './services/collaborationService'
import { commandService } from './services/commandService'
import { settingsService } from './services/settingsService'
import { editorService } from './services/editorService'
import { terminalService } from './services/terminalService'
import { toastService } from './services/toastService'
import { notifyDesktop } from './services/notificationService'
import { detectLanguage } from './utils/languageDetector'
import { basename, dirname, joinPath, validateFilename } from './utils/pathUtils'
import { isImageFile } from './utils/imageUtils'
import './App.css'

const api = window.electronAPI

// Chargement différé des composants lourds (Monaco, panneaux) pour accélérer
// le démarrage à froid.
const EditorPane = React.lazy(() => import('./components/Editor/EditorPane'))
const ImagePreview = React.lazy(() => import('./components/Editor/ImagePreview'))
const ExtensionDetailsPane = React.lazy(() => import('./components/Editor/ExtensionDetailsPane'))
const CompareView = React.lazy(() => import('./components/Editor/CompareView'))
const SettingsModal = React.lazy(() => import('./components/Settings/SettingsModal'))
const TasksModal = React.lazy(() => import('./components/Tasks/TasksModal'))
const CommandPalette = React.lazy(() => import('./components/CommandPalette/CommandPalette'))
const QuickOpen = React.lazy(() => import('./components/QuickOpen/QuickOpen'))
const DebugPane = React.lazy(() => import('./components/Debug/DebugPane'))

function EditorLoading() {
  return (
    <div className="editor-loading">
      <div className="editor-loading-spinner" />
      Chargement…
    </div>
  )
}

function readStoredBool(key, fallback) {
  try {
    const value = localStorage.getItem(key)
    return value === null ? fallback : value === '1'
  } catch {
    return fallback
  }
}

function readStoredNumber(key, fallback, min, max) {
  try {
    const value = Number(localStorage.getItem(key))
    return Number.isFinite(value) && value >= min && value <= max ? value : fallback
  } catch {
    return fallback
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    // Ignore storage errors.
  }
}

const ACTIVITY_IDS = ['explorer', 'search', 'sourcecontrol', 'debug', 'extensions']

export default function App() {
  // ─── Project State ──────────────────────────────────────────────
  const [projectRoot, setProjectRoot] = useState(null)
  const [workspaceFolders, setWorkspaceFolders] = useState([])
  const [projectName, setProjectName] = useState('')
  const [fileTree, setFileTree] = useState([])
  const [recentProjects, setRecentProjects] = useState([])


  // ─── Editor State ───────────────────────────────────────────────
  const [tabs, setTabs] = useState([])
  const [activeTab, setActiveTab] = useState(null)
  const [cursorPosition, setCursorPosition] = useState(null)
  const [pendingReveal, setPendingReveal] = useState(null)

  // ─── UI State ───────────────────────────────────────────────────
  const [selectedPath, setSelectedPath] = useState(null)
  const [contextMenu, setContextMenu] = useState(null) // { x, y, node }
  const [isTerminalOpen, setIsTerminalOpen] = useState(() => readStoredBool('skj.isTerminalOpen', true))
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => readStoredBool('skj.isSidebarOpen', true))
  const [isQuickOpenVisible, setIsQuickOpenVisible] = useState(false)
  const [sidebarWidth, setSidebarWidth] = useState(() => readStoredNumber('skj.sidebarWidth', 260, 160, 600))
  const [isDraggingSidebar, setIsDraggingSidebar] = useState(false)
  const [terminalHeight, setTerminalHeight] = useState(() =>
    readStoredNumber('skj.terminalHeight', 240, 110, 1200)
  )
  const [isDraggingTerminal, setIsDraggingTerminal] = useState(false)
  const [activeActivity, setActiveActivity] = useState(() => {
    try {
      const saved = localStorage.getItem('skj.activeActivity')
      return ACTIVITY_IDS.includes(saved) ? saved : 'explorer'
    } catch {
      return 'explorer'
    }
  })
  const [showRightSidebar, setShowRightSidebar] = useState(true)
  const [isFileDragOver, setIsFileDragOver] = useState(false)
  const fileDragDepthRef = useRef(0)
  const openingPathsRef = useRef(new Set())
  const [showMigrationModal, setShowMigrationModal] = useState(true)
  const [showSettings, setShowSettings] = useState(false)
  const [showWhatsNew, setShowWhatsNew] = useState(false)
  const [showGitHub, setShowGitHub] = useState(false)
  const [showWorkspaces, setShowWorkspaces] = useState(false)
  const [localHistoryPath, setLocalHistoryPath] = useState(null)
  const [showSkjHistory, setShowSkjHistory] = useState(false)
  const [workspaces, setWorkspaces] = useState(() => getWorkspaces())
  const [isCommandPaletteVisible, setIsCommandPaletteVisible] = useState(false)
  const [settings, setSettings] = useState(() => settingsService.getAll())
  const [problems, setProblems] = useState([])
  const [isZenMode, setIsZenMode] = useState(false)
  const [splitEnabled, setSplitEnabled] = useState(false)
  const [secondaryTab, setSecondaryTab] = useState(null)

  // ─── Debugger State ─────────────────────────────────────────────
  const [debugStatus, setDebugStatus] = useState('idle') // idle | running | paused
  const [debugCallFrames, setDebugCallFrames] = useState([])
  const [debugPausedReason, setDebugPausedReason] = useState('')
  const [debugOutput, setDebugOutput] = useState([])
  const [debugConfigs, setDebugConfigs] = useState([])
  const [debugConfigName, setDebugConfigName] = useState('')
  const [debugConfigError, setDebugConfigError] = useState('')
  const [breakpoints, setBreakpoints] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('skj.breakpoints') || '{}')
    } catch {
      return {}
    }
  })
  const [showTasks, setShowTasks] = useState(false)
  const autoSave = settings.autoSave
  const theme = settings.theme
  const [isOnline, setIsOnline] = useState(navigator.onLine)
  const [chatWidth, setChatWidth] = useState(() => readStoredNumber('skj.chatWidth', 540, 240, 1000))
  const [isDraggingChat, setIsDraggingChat] = useState(false)
  const [isChatOpen, setIsChatOpen] = useState(() => readStoredBool('skj.isChatOpen', true))

  // ─── Persistance de la disposition de l'interface ────────────────
  useEffect(() => { writeStored('skj.isTerminalOpen', isTerminalOpen ? '1' : '0') }, [isTerminalOpen])
  useEffect(() => { writeStored('skj.isSidebarOpen', isSidebarOpen ? '1' : '0') }, [isSidebarOpen])
  useEffect(() => { writeStored('skj.isChatOpen', isChatOpen ? '1' : '0') }, [isChatOpen])
  useEffect(() => { writeStored('skj.activeActivity', activeActivity) }, [activeActivity])
  
  // ─── Collaboration State ─────────────────────────────────────────
  const [collabModal, setCollabModal] = useState(null) // { type: 'create-prompt' | 'join', code?: string }
  const [collabStatus, setCollabStatus] = useState('idle')
  const [collabRoom, setCollabRoom] = useState(() =>
    collaborationService.roomId
      ? { roomId: collaborationService.roomId, isHost: collaborationService.isHost, username: collaborationService.username }
      : null
  )
  const [mirrorState, setMirrorState] = useState(() => collaborationService.getHostMirrorState())
  const preCollabRef = useRef(null)
  const [showPermissions, setShowPermissions] = useState(false)
  const [errorMessage, setErrorMessage] = useState(null)

  const isCollabGuest = !!(collabRoom && !collabRoom.isHost)
  const isCollabHost = !!(collabRoom && collabRoom.isHost)

  useEffect(() => {
    const unsubStatus = collaborationService.onChange('status', (status) => setCollabStatus(status))
    const unsubTree = collaborationService.onChange('file-tree', (tree) => setFileTree(tree))
    const unsubMirror = collaborationService.onChange('mirror-state', (next) => {
      setMirrorState(next || collaborationService.getHostMirrorState())
    })
    const unsubEdit = collaborationService.onChange('file-edit', (data) => {
      // If a guest/host edits a file, and we have it open, update its content
      setTabs(prev => prev.map(t => {
        if (t.path !== data.path) return t;
        return { ...t, content: data.content, isDirty: data.content !== t.originalContent }
      }))
    })
    const unsubRoom = collaborationService.onChange('room', (room) => {
      setCollabRoom(room || null)
      if (!room) {
        setMirrorState(collaborationService.getHostMirrorState())
        // Fin de session côté invité (départ, arrêt de l'hôte, déconnexion) :
        // on restaure exactement l'état local d'avant la session miroir.
        const snapshot = preCollabRef.current
        if (snapshot) {
          preCollabRef.current = null
          setTabs(snapshot.tabs || [])
          setActiveTab(snapshot.activeTab ?? null)
          setSelectedPath(snapshot.selectedPath ?? null)
          setSecondaryTab(snapshot.secondaryTab ?? null)
          setSplitEnabled(!!snapshot.splitEnabled)
          setFileTree(snapshot.fileTree || [])
        }
      }
    })

    return () => {
      unsubStatus()
      unsubTree()
      unsubMirror()
      unsubEdit()
      unsubRoom()
    }
  }, [])

  useEffect(() => settingsService.onChange(setSettings), [])

  // Collaboration : notifications de session + lien d'invitation skj-ide://join/CODE
  useEffect(() => {
    const unsubNotice = collaborationService.onChange('collab-notice', (notice) => {
      if (!notice) return
      toastService[notice.type === 'error' ? 'error' : 'info']('Collaboration', notice.message || '')
    })
    let offLink = null
    try {
      offLink = window.electronAPI?.collab?.onJoinLink?.((url) => {
        const match = /join\/([A-Za-z0-9]{6,12})/i.exec(String(url || ''))
        if (match) setCollabModal({ type: 'join', code: match[1].toUpperCase() })
      })
    } catch {
      // Ignore.
    }
    return () => {
      unsubNotice()
      if (typeof offLink === 'function') offLink()
    }
  }, [])

  // Monaco diagnostics (Problems panel).
  useEffect(() => {
    const handler = (e) => setProblems(e.detail || [])
    window.addEventListener('skj:markers', handler)
    return () => window.removeEventListener('skj:markers', handler)
  }, [])

  // ─── Debugger: launch configurations ────────────────────────────
  useEffect(() => {
    if (!projectRoot || !window.electronAPI?.debug?.getConfigs) {
      setDebugConfigs([])
      setDebugConfigError('')
      return
    }
    let cancelled = false
    window.electronAPI.debug.getConfigs(projectRoot).then((res) => {
      if (cancelled) return
      const configs = res?.configurations || []
      setDebugConfigs(configs)
      setDebugConfigError(res?.error || '')
      setDebugConfigName(prev => (configs.some(c => c.name === prev) ? prev : configs[0]?.name || ''))
    })
    return () => { cancelled = true }
  }, [projectRoot])

  // ─── Debugger: session events ───────────────────────────────────
  useEffect(() => {
    if (!window.electronAPI?.debug?.onEvent) return
    const handleEvent = (event) => {
      if (!event || !event.type) return
      switch (event.type) {
        case 'started':
          setDebugStatus('running')
          setDebugOutput(prev => [...prev, { level: 'system', text: event.pid ? `Debugger started (pid ${event.pid}).` : 'Debugger attached.' }])
          break
        case 'paused':
          setDebugStatus('paused')
          setDebugPausedReason(event.reason || '')
          setDebugCallFrames(event.callFrames || [])
          break
        case 'resumed':
          setDebugStatus('running')
          setDebugCallFrames([])
          setDebugPausedReason('')
          break
        case 'output':
          setDebugOutput(prev => [...prev.slice(-499), { level: event.level || 'log', text: event.text || '' }])
          break
        case 'terminated':
          setDebugStatus('idle')
          setDebugCallFrames([])
          setDebugPausedReason('')
          if (event.error) {
            setDebugOutput(prev => [...prev.slice(-499), { level: 'error', text: event.error }])
          }
          break
        default:
          break
      }
    }
    window.electronAPI.debug.onEvent(handleEvent)
    return () => {
      window.electronAPI.debug.removeAllListeners?.()
    }
  }, [])

  // Persist breakpoints between sessions.
  useEffect(() => {
    try {
      localStorage.setItem('skj.breakpoints', JSON.stringify(breakpoints))
    } catch {
      // Ignore quota errors.
    }
  }, [breakpoints])

  // Push breakpoint changes to a running debug session.
  useEffect(() => {
    if (debugStatus === 'idle' || !window.electronAPI?.debug?.setBreakpoints) return
    for (const [filePath, lines] of Object.entries(breakpoints)) {
      window.electronAPI.debug.setBreakpoints(filePath, lines).catch(() => {})
    }
  }, [breakpoints, debugStatus])

  const debugToggleBreakpoint = useCallback((filePath, line) => {
    if (!filePath || !line) return
    setBreakpoints(prev => {
      const current = prev[filePath] || []
      const next = current.includes(line)
        ? current.filter(l => l !== line)
        : [...current, line].sort((a, b) => a - b)
      const copy = { ...prev }
      if (next.length) copy[filePath] = next
      else delete copy[filePath]
      return copy
    })
  }, [])

  const debugRemoveBreakpoint = useCallback((filePath, line) => {
    setBreakpoints(prev => {
      const next = (prev[filePath] || []).filter(l => l !== line)
      const copy = { ...prev }
      if (next.length) copy[filePath] = next
      else delete copy[filePath]
      return copy
    })
  }, [])

  const debugStart = useCallback(async () => {
    if (!window.electronAPI?.debug) return
    if (!projectRoot) {
      showError('Open a folder before starting the debugger.')
      return
    }
    const config = debugConfigs.find(c => c.name === debugConfigName)
    if (!config) {
      showError('No launch configuration. Add one to .vscode/launch.json.')
      return
    }
    setDebugOutput([])
    // Register stored breakpoints before the session starts so they are armed
    // for the very first script.
    for (const [filePath, lines] of Object.entries(breakpoints)) {
      try {
        await window.electronAPI.debug.setBreakpoints(filePath, lines)
      } catch {
        // Ignore individual failures.
      }
    }
    const result = await window.electronAPI.debug.start({ cwd: projectRoot, config })
    if (!result?.success) {
      setDebugStatus('idle')
      setDebugOutput(prev => [...prev, { level: 'error', text: result?.error || 'Failed to start the debugger.' }])
    }
  }, [projectRoot, debugConfigs, debugConfigName, breakpoints])

  const debugStop = useCallback(async () => {
    try {
      await window.electronAPI?.debug?.stop()
    } catch {
      // Ignore
    }
    setDebugStatus('idle')
    setDebugCallFrames([])
    setDebugPausedReason('')
  }, [])

  const debugResume = useCallback(() => window.electronAPI?.debug?.resume(), [])
  const debugPause = useCallback(() => window.electronAPI?.debug?.pause(), [])
  const debugStepOver = useCallback(() => window.electronAPI?.debug?.stepOver(), [])
  const debugStepInto = useCallback(() => window.electronAPI?.debug?.stepInto(), [])
  const debugStepOut = useCallback(() => window.electronAPI?.debug?.stepOut(), [])

  const debugEvaluate = useCallback(async (expression, callFrameId) => {
    if (!window.electronAPI?.debug?.evaluate) return
    setDebugOutput(prev => [...prev.slice(-499), { level: 'input', text: `› ${expression}` }])
    const result = await window.electronAPI.debug.evaluate(expression, callFrameId)
    setDebugOutput(prev => [...prev.slice(-499), {
      level: result?.success ? 'log' : 'error',
      text: result?.success ? String(result.value) : String(result?.value || 'Evaluation failed'),
    }])
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme === 'dark' ? '' : theme)
  }, [theme])

  // Zoom de l'interface (fenêtre Electron) mémorisé dans les paramètres.
  useEffect(() => {
    const factor = Math.min(1.5, Math.max(0.75, (Number(settings.uiZoom) || 100) / 100))
    try {
      window.electronAPI?.window?.setZoom?.(factor)
    } catch {
      // Ignore.
    }
  }, [settings.uiZoom])

  // GitHub, historique local et restauration d'instantanés.
  useEffect(() => {
    const onShowGithub = () => setShowGitHub(true)
    const onShowSkjHistory = () => setShowSkjHistory(true)
    const onSendContext = () => {
      const p = latest.current.activeTab
      if (!p || p.startsWith('extension:') || p.startsWith('compare:')) {
        toastService.info('SKJ Code', "Aucun fichier actif à envoyer.", { duration: 1800 })
        return
      }
      const c = latest.current.cursorPosition
      window.dispatchEvent(new CustomEvent('skj:send-to-skjcode', {
        detail: { text: `Contexte : fichier ${p}${c ? `, ligne ${c.lineNumber}, colonne ${c.column}` : ''}. Tiens-en compte pour la suite.` },
      }))
    }
    const onHistoryRestore = (e) => {
      const { filePath, content } = e.detail || {}
      if (!filePath || typeof content !== 'string') return
      setTabs(prev => prev.map(t => (
        t.path === filePath ? { ...t, content, isDirty: content !== t.originalContent } : t
      )))
      setActiveTab(filePath)
      try { editorService.setContent(content) } catch { /* ignore */ }
      toastService.info('Instantané restauré', `${basename(filePath)} — non enregistré. Ctrl+S pour sauvegarder.`, { duration: 4200 })
    }
    const onHistoryCompare = (e) => {
      const { filePath, content, time } = e.detail || {}
      if (!filePath || typeof content !== 'string') return
      const active = (latest.current.tabs || []).find(t => t.path === filePath)
      const rightContent = active ? (active.content ?? '') : ''
      const tabPath = `compare:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`
      const label = new Date(time || Date.now()).toLocaleString('fr-FR')
      setTabs(prev => [...prev, {
        path: tabPath,
        type: 'compare',
        isDirty: false,
        name: `Comparer : instantané ↔ ${basename(filePath)}`,
        compare: {
          leftPath: filePath,
          rightPath: filePath,
          leftLabel: `Instantané ${label}`,
          rightLabel: `${basename(filePath)} (actuel)`,
          leftContent: content,
          rightContent,
        },
      }])
      setActiveTab(tabPath)
    }
    window.addEventListener('skj:show-github', onShowGithub)
    window.addEventListener('skj:show-skjcode-history', onShowSkjHistory)
    window.addEventListener('skj:skjcode-send-context', onSendContext)
    window.addEventListener('skj:history:restore', onHistoryRestore)
    window.addEventListener('skj:history:compare', onHistoryCompare)
    return () => {
      window.removeEventListener('skj:show-github', onShowGithub)
      window.removeEventListener('skj:show-skjcode-history', onShowSkjHistory)
      window.removeEventListener('skj:skjcode-send-context', onSendContext)
      window.removeEventListener('skj:history:restore', onHistoryRestore)
      window.removeEventListener('skj:history:compare', onHistoryCompare)
    }
  }, [])

  // Fenêtre « Quoi de neuf » : uniquement lors d'une mise à jour, jamais au
  // tout premier lancement (elle reste accessible via le menu Fichier).
  useEffect(() => {
    if (showMigrationModal) return undefined
    try {
      const hasLaunched = localStorage.getItem('skj.hasLaunched') === '1'
      if (!hasLaunched) {
        localStorage.setItem('skj.hasLaunched', '1')
        localStorage.setItem('skj.whatsNewSeen', APP_VERSION)
        return undefined
      }
      if (localStorage.getItem('skj.whatsNewSeen') === APP_VERSION) return undefined
    } catch {
      return undefined
    }
    const timer = setTimeout(() => setShowWhatsNew(true), 450)
    return () => clearTimeout(timer)
  }, [showMigrationModal])

  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  // ─── Session Persistence ─────────────────────────────────────────
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (projectRoot) {
        const session = {
          projectRoot,
          projectName,
          workspaceFolders: workspaceFolders.map(f => ({ path: f.path, name: f.name })),
          // Keep unsaved content so a restart does not lose work (hot exit).
          // Les onglets de comparaison (éphémères) ne sont pas restaurés.
          tabs: tabs.filter(t => t.type !== 'compare').map(t => ({
            path: t.path,
            isDirty: !!t.isDirty,
            content: t.isDirty ? t.content : undefined,
          })),
          activeTab
        };
        localStorage.setItem('skj.lastSession', JSON.stringify(session));
      } else {
        localStorage.removeItem('skj.lastSession');
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [projectRoot, projectName, workspaceFolders, tabs, activeTab]);

  // ─── Dialog/Modal State ─────────────────────────────────────────
  const [dialog, setDialog] = useState(null) // { type, node, defaultValue, onConfirm }
  const [dialogValue, setDialogValue] = useState('')
  const [dialogError, setDialogError] = useState('')
  const dialogInputRef = useRef(null)

  // ─────────────────────────────────────────────────────────────────
  // Project: Open Folder
  // ─────────────────────────────────────────────────────────────────
  const handleOpenFolder = useCallback(async (pathParam) => {
    const folderPath = typeof pathParam === 'string' ? pathParam : await api.dialog.openFolder()
    if (!folderPath) return
    try {
      const tree = await fileService.readDir(folderPath)
      projectService.setRoot(folderPath)
      setProjectRoot(folderPath)
      const pName = basename(folderPath)
      setProjectName(pName)
      setFileTree(tree)
      setWorkspaceFolders([{ path: folderPath, name: pName, tree }])
      
      // Update recent projects
      setRecentProjects(prev => {
        const newRecents = [{ path: folderPath, name: pName, at: Date.now() }, ...prev.filter(p => p.path !== folderPath)].slice(0, 10)
        localStorage.setItem('skj.recentProjects', JSON.stringify(newRecents))
        return newRecents
      })

      // Watch for changes
      await fileService.watchDir(folderPath)
    } catch (err) {
      showError(`Cannot open folder: ${err.message}`)
    }
  }, [])

  // ─── Workspace: add a second folder (multi-root) ─────────────────
  const handleAddFolder = useCallback(async () => {
    const folderPath = await api.dialog.openFolder()
    if (!folderPath) return
    try {
      const tree = await fileService.readDir(folderPath)
      const name = basename(folderPath)
      setWorkspaceFolders(prev => {
        if (prev.some(f => f.path.toLowerCase() === folderPath.toLowerCase())) return prev
        return [...prev, { path: folderPath, name, tree }]
      })
      await fileService.watchDir(folderPath)
    } catch (err) {
      showError(`Cannot add folder: ${err.message}`)
    }
  }, [])
  useEffect(() => {
    const savedRecents = localStorage.getItem('skj.recentProjects')
    if (savedRecents) {
      try { setRecentProjects(JSON.parse(savedRecents)) } catch {}
    }
    
    const restoreSession = async () => {
      const savedSession = localStorage.getItem('skj.lastSession');
      if (savedSession) {
        try {
          const session = JSON.parse(savedSession);
          if (session.projectRoot) {
            await handleOpenFolder(session.projectRoot);
            if (Array.isArray(session.workspaceFolders)) {
              for (const folder of session.workspaceFolders) {
                if (!folder?.path || folder.path.toLowerCase() === String(session.projectRoot).toLowerCase()) continue;
                try {
                  const tree = await fileService.readDir(folder.path);
                  setWorkspaceFolders(prev =>
                    prev.some(f => f.path.toLowerCase() === folder.path.toLowerCase())
                      ? prev
                      : [...prev, { path: folder.path, name: folder.name || basename(folder.path), tree }]
                  );
                } catch {
                  // Folder was moved or deleted; ignore it.
                }
              }
            }
            if (session.tabs && session.tabs.length > 0) {
              const restoredTabs = [];
              for (const item of session.tabs) {
                try {
                  const path = typeof item === 'string' ? item : item.path;
                  if (isImageFile(path)) {
                    const { dataUrl, mime, size } = await fileService.readImage(path);
                    restoredTabs.push({
                      path,
                      type: 'image',
                      content: dataUrl,
                      originalContent: dataUrl,
                      isDirty: false,
                      encoding: 'Image',
                      eol: 'LF',
                      mime,
                      size,
                    });
                    continue;
                  }
                  const { content, encoding, eol } = await fileService.readFile(path);
                  const hotContent =
                    item && typeof item === 'object' && item.isDirty && typeof item.content === 'string'
                      ? item.content
                      : null;
                  restoredTabs.push({
                    path,
                    type: 'file',
                    content: hotContent ?? content,
                    originalContent: content,
                    isDirty: hotContent !== null && hotContent !== content,
                    encoding: encoding || 'UTF-8',
                    eol: eol || 'LF'
                  });
                } catch (e) {
                  // Ignore deleted files
                }
              }
              setTabs(restoredTabs);
              if (session.activeTab && restoredTabs.some(t => t.path === session.activeTab)) {
                setActiveTab(session.activeTab);
              } else if (restoredTabs.length > 0) {
                setActiveTab(restoredTabs[0].path);
              }
            }
          }
        } catch (err) {
          console.error("Failed to restore session", err);
        }
      }
    };
    
    setTimeout(restoreSession, 100);

    // Check for updates
    if (window.electronAPI && window.electronAPI.updater) {
      setTimeout(() => {
        window.electronAPI.updater.check().catch(console.error);
      }, 5000); // Check 5 seconds after startup
    }
  }, [handleOpenFolder])

  // Watch file changes and refresh tree
  useEffect(() => {
    fileService.onFileChange(async ({ type, path }) => {
      if (projectRoot) {
        try {
          const tree = await fileService.readDir(projectRoot)
          setFileTree(tree)
          setWorkspaceFolders(prev => {
            const index = prev.findIndex(f => f.path.toLowerCase() === String(projectRoot).toLowerCase())
            if (index === -1) return prev
            const next = [...prev]
            next[index] = { ...next[index], tree }
            return next
          })
          if (collaborationService.isHost) {
            collaborationService.broadcastFileTree()
          }
        } catch {}
      }
    })
  }, [projectRoot])

  // ─────────────────────────────────────────────────────────────────
  // Editor: Open File
  // ─────────────────────────────────────────────────────────────────
  const openFile = useCallback(async (node) => {
    if (!node || node.isDir) return
    // Already open? Just switch
    const existing = tabs.find(t => t.path === node.path)
    if (existing) {
      setActiveTab(node.path)
      return
    }
    // Un double-clic (ou des clics rapides) ne doit pas lancer deux lectures
    // concurrentes ni créer deux onglets pour le même fichier.
    if (openingPathsRef.current.has(node.path)) return
    openingPathsRef.current.add(node.path)
    try {
      if (isImageFile(node.path)) {
        const { dataUrl, mime, size } = await fileService.readImage(node.path)
        const imageTab = {
          path: node.path,
          type: 'image',
          content: dataUrl,
          originalContent: dataUrl,
          isDirty: false,
          encoding: 'Image',
          eol: 'LF',
          mime,
          size,
        }
        setTabs(prev => (prev.some(t => t.path === node.path) ? prev : [...prev, imageTab]))
        setActiveTab(node.path)
        return
      }
      const { content, encoding, eol } = await fileService.readFile(node.path)
      const newTab = {
        path: node.path,
        type: 'file',
        content,
        originalContent: content,
        isDirty: false,
        encoding: encoding || 'UTF-8',
        eol: eol || 'LF',
      }
      setTabs(prev => (prev.some(t => t.path === node.path) ? prev : [...prev, newTab]))
      setActiveTab(node.path)
    } catch (err) {
      showError(`Cannot open file: ${err.message}`)
    } finally {
      openingPathsRef.current.delete(node.path)
    }
  }, [tabs])

  const handleSearchOpenFile = useCallback(async (path, line) => {
    await openFile({ path, isDir: false })
    if (line) setPendingReveal({ path, line })
  }, [openFile])

  const debugOpenFrame = useCallback((frame) => {
    if (!frame?.filePath) return
    handleSearchOpenFile(frame.filePath, frame.line)
  }, [handleSearchOpenFile])

  const handleOpenFile = useCallback(async () => {
    const filePath = await api.dialog.openFile()
    if (filePath) await openFile({ path: filePath, isDir: false })
  }, [openFile])

  // Reveal a specific line once the requested file is actually mounted.
  useEffect(() => {
    if (!pendingReveal || activeTab !== pendingReveal.path) return
    const timer = setTimeout(() => {
      editorService.revealLine(pendingReveal.line)
      setPendingReveal(null)
    }, 150)
    return () => clearTimeout(timer)
  }, [pendingReveal, activeTab])

  const handleCloseAllTabs = useCallback(() => {
    const dirtyTabs = tabs.filter(t => t.isDirty)
    if (dirtyTabs.length > 0) {
      const confirmed = window.confirm(
        `${dirtyTabs.length} fichier(s) ont des modifications non sauvegardées. Fermer quand même ?`
      )
      if (!confirmed) return
    }
    closedTabsRef.current.push(...tabs.map(t => ({ ...t })))
    if (closedTabsRef.current.length > 25) closedTabsRef.current = closedTabsRef.current.slice(-25)
    setTabs([])
    setActiveTab(null)
  }, [tabs])

  const openExtensionDetails = useCallback((ext, isMarketplace) => {
    const tabPath = `extension:${ext.id}`;
    const existing = tabs.find(t => t.path === tabPath);
    if (existing) {
      setActiveTab(tabPath);
      return;
    }
    setTabs(prev => [...prev, {
      path: tabPath,
      name: `Extension: ${ext.name}`,
      type: 'extension',
      isDirty: false,
      extensionData: { ...ext, isMarketplace }
    }]);
    setActiveTab(tabPath);
  }, [tabs]);

  const autoSaveTimers = useRef({})

  const handleEditorChange = useCallback((path, newContent) => {
    setTabs(prev => prev.map(t => {
      if (t.path !== path) return t
      return { ...t, content: newContent, isDirty: newContent !== t.originalContent }
    }))
    
    if (autoSave) {
      if (autoSaveTimers.current[path]) {
        clearTimeout(autoSaveTimers.current[path])
      }
      autoSaveTimers.current[path] = setTimeout(() => {
        handleSave(path)
      }, 1500)
    }

    // Sync with other collaborators if active
    if (collaborationService.roomId) {
      collaborationService.syncFileEdit(path, newContent)
    }
  }, [])

  // ─────────────────────────────────────────────────────────────────
  // Editor: Save (Ctrl+S)
  // ─────────────────────────────────────────────────────────────────
  const formatTabContent = useCallback(async (tab) => {
    if (!settings.formatOnSave || !window.electronAPI?.format?.document) return tab.content
    try {
      const result = await window.electronAPI.format.document({
        content: tab.content,
        filePath: tab.path,
      })
      if (result?.success && typeof result.content === 'string' && result.content !== tab.content) {
        return result.content
      }
    } catch {
      // Formatting is best-effort; never block the save.
    }
    return tab.content
  }, [settings.formatOnSave])

  const handleSave = useCallback(async (path) => {
    const filePath = path || activeTab
    if (!filePath) return
    const tab = tabs.find(t => t.path === filePath)
    if (!tab) return
    // Les images sont affichées dans l'aperçu intégré : jamais réécrites en texte.
    if (tab.type === 'image' || isImageFile(tab.path)) return
    try {
      const content = await formatTabContent(tab)
      await fileService.writeFile(filePath, content, {
        encoding: tab.encoding || 'UTF-8',
        eol: tab.eol || 'LF',
      })
      if (content !== tab.content && filePath === activeTab) {
        editorService.setContent(content)
      }
      setTabs(prev => prev.map(t =>
        t.path === filePath
          ? { ...t, content, isDirty: false, originalContent: content }
          : t
      ))
      // Historique local : instantané enregistré à chaque sauvegarde.
      try { window.electronAPI?.history?.record?.(filePath, content) } catch { /* ignore */ }
      // Toast discret uniquement pour une sauvegarde manuelle (Ctrl+S / menu).
      if (!path) {
        toastService.success('Fichier enregistré', basename(filePath), { duration: 1600 })
      }
    } catch (err) {
      showError(`Impossible d'enregistrer le fichier : ${err.message}`)
    }
  }, [activeTab, tabs, formatTabContent])

  const handleSaveAll = useCallback(async () => {
    const dirtyTabs = tabs.filter(t => t.isDirty && t.type !== 'image' && !isImageFile(t.path))
    for (const tab of dirtyTabs) {
      try {
        const content = await formatTabContent(tab)
        await fileService.writeFile(tab.path, content, {
          encoding: tab.encoding || 'UTF-8',
          eol: tab.eol || 'LF',
        })
        if (content !== tab.content && tab.path === activeTab) {
          editorService.setContent(content)
        }
        setTabs(prev => prev.map(t =>
          t.path === tab.path
            ? { ...t, content, isDirty: false, originalContent: content }
            : t
        ))
      } catch (err) {
        showError(`Cannot save ${basename(tab.path)}: ${err.message}`)
      }
    }
  }, [tabs, activeTab, formatTabContent])

  // Auto Save Effect
  useEffect(() => {
    if (!autoSave) return
    const dirtyTabs = tabs.filter(t => t.isDirty)
    if (dirtyTabs.length === 0) return

    const timer = setTimeout(() => {
      handleSaveAll()
    }, 1500) // Auto save after 1.5s of no typing

    return () => clearTimeout(timer)
  }, [tabs, autoSave, handleSaveAll])

  // ─────────────────────────────────────────────────────────────────
  // Editor: Save As
  // ─────────────────────────────────────────────────────────────────
  const handleSaveAs = useCallback(async () => {
    if (!activeTab) return
    const tab = tabs.find(t => t.path === activeTab)
    if (!tab) return
    if (tab.type === 'image' || isImageFile(tab.path)) return
    const newPath = await api.dialog.saveFile(activeTab)
    if (!newPath) return
    try {
      await fileService.writeFile(newPath, tab.content, {
        encoding: tab.encoding || 'UTF-8',
        eol: tab.eol || 'LF',
      })
      // Update the tab path
      setTabs(prev => prev.map(t =>
        t.path === activeTab
          ? { ...t, path: newPath, isDirty: false, originalContent: t.content }
          : t
      ))
      setActiveTab(newPath)
      toastService.success('Fichier enregistré', basename(newPath), { duration: 1800 })
      // Refresh file tree
      if (projectRoot) {
        const tree = await fileService.readDir(projectRoot)
        setFileTree(tree)
      }
    } catch (err) {
      showError(`Impossible d'enregistrer le fichier : ${err.message}`)
    }
  }, [activeTab, tabs, projectRoot])

  // ─────────────────────────────────────────────────────────────────
  // Editor: Encoding & line endings
  // ─────────────────────────────────────────────────────────────────
  const handleSetEol = useCallback(async (eol) => {
    const tab = tabs.find(t => t.path === activeTab)
    if (!tab) return
    if (tab.type === 'image' || isImageFile(tab.path)) return
    const normalized = tab.content.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    const newContent = eol === 'CRLF' ? normalized.replace(/\n/g, '\r\n') : normalized
    try {
      await fileService.writeFile(tab.path, newContent, {
        encoding: tab.encoding || 'UTF-8',
        eol,
      })
      setTabs(prev => prev.map(t =>
        t.path === tab.path
          ? { ...t, content: newContent, originalContent: newContent, isDirty: false, eol }
          : t
      ))
    } catch (err) {
      showError(`Cannot change line endings: ${err.message}`)
    }
  }, [tabs, activeTab])

  const handleSetEncoding = useCallback(async (encoding) => {
    const tab = tabs.find(t => t.path === activeTab)
    if (!tab) return
    if (tab.type === 'image' || isImageFile(tab.path)) return
    try {
      await fileService.writeFile(tab.path, tab.content, {
        encoding,
        eol: tab.eol || 'LF',
      })
      setTabs(prev => prev.map(t =>
        t.path === tab.path ? { ...t, encoding, isDirty: false } : t
      ))
    } catch (err) {
      showError(`Cannot change encoding: ${err.message}`)
    }
  }, [tabs, activeTab])

  // ─────────────────────────────────────────────────────────────────
  // Editor: Close Tab
  // ─────────────────────────────────────────────────────────────────
  const closedTabsRef = useRef([])
  const navRef = useRef({ entries: [], index: -1 })
  const suppressNavRef = useRef(false)

  const handleCloseTab = useCallback((path) => {
    const tab = tabs.find(t => t.path === path)
    if (tab?.isDirty) {
      const confirmed = window.confirm(
        `"${basename(path)}" a des modifications non sauvegardées. Fermer quand même ?`
      )
      if (!confirmed) return
    }
    if (tab) {
      closedTabsRef.current.push({ ...tab })
      if (closedTabsRef.current.length > 25) closedTabsRef.current.shift()
    }
    setTabs(prev => {
      const remaining = prev.filter(t => t.path !== path)
      if (activeTab === path) {
        const idx = prev.findIndex(t => t.path === path)
        const next = remaining[Math.min(idx, remaining.length - 1)]
        setActiveTab(next?.path || null)
      }
      return remaining
    })
  }, [tabs, activeTab])

  // ─── Historique de navigation (Alt+← / Alt+→) ─────────────────────
  useEffect(() => {
    if (!activeTab || activeTab.startsWith('extension:')) {
      if (suppressNavRef.current) suppressNavRef.current = false
      return
    }
    if (suppressNavRef.current) {
      suppressNavRef.current = false
      return
    }
    const nav = navRef.current
    if (nav.entries[nav.index] === activeTab) return
    const next = nav.entries.slice(0, nav.index + 1)
    next.push(activeTab)
    nav.entries = next.slice(-60)
    nav.index = nav.entries.length - 1
  }, [activeTab])

  const navigateHistory = useCallback((delta) => {
    const nav = navRef.current
    const targetIndex = nav.index + delta
    if (targetIndex < 0 || targetIndex >= nav.entries.length) {
      toastService.info('Navigation', delta < 0 ? 'Aucun fichier précédent.' : 'Aucun fichier suivant.', { duration: 1400 })
      return
    }
    const target = nav.entries[targetIndex]
    nav.index = targetIndex
    suppressNavRef.current = true
    if (tabs.some(t => t.path === target)) {
      setActiveTab(target)
    } else {
      openFile({ path: target, isDir: false })
      // Si le fichier n'existe plus, ne pas avaler la navigation suivante.
      setTimeout(() => { suppressNavRef.current = false }, 1200)
    }
  }, [tabs, openFile])

  const reopenClosedTab = useCallback(async () => {
    const tab = closedTabsRef.current.pop()
    if (!tab) {
      toastService.info('Onglets', 'Aucun onglet fermé à rouvrir.', { duration: 1600 })
      return
    }
    if (tabs.some(t => t.path === tab.path)) {
      setActiveTab(tab.path)
      return
    }
    if (tab.type === 'extension') {
      setTabs(prev => [...prev, tab])
      setActiveTab(tab.path)
      return
    }
    try {
      const exists = await fileService.exists(tab.path)
      if (!exists) {
        toastService.error('Onglet introuvable', `${basename(tab.path)} n'existe plus sur le disque.`)
        return
      }
    } catch {
      // On tente quand même de restaurer le tampon.
    }
    setTabs(prev => [...prev, tab])
    setActiveTab(tab.path)
  }, [tabs])

  const activateRelativeTab = useCallback((delta) => {
    const list = latest.current.tabs || []
    if (list.length < 2) return
    const idx = list.findIndex(t => t.path === latest.current.activeTab)
    const nextIdx = ((idx < 0 ? 0 : idx + delta) % list.length + list.length) % list.length
    setActiveTab(list[nextIdx].path)
  }, [])

  const handleReorderTabs = useCallback((sourcePath, targetPath, position) => {
    if (!sourcePath || !targetPath || sourcePath === targetPath) return
    setTabs(prev => {
      const sourceIdx = prev.findIndex(t => t.path === sourcePath)
      if (sourceIdx === -1) return prev
      const moving = prev[sourceIdx]
      const without = prev.filter(t => t.path !== sourcePath)
      let targetIdx = without.findIndex(t => t.path === targetPath)
      if (targetIdx === -1) return prev
      if (position === 'after') targetIdx += 1
      const next = [...without.slice(0, targetIdx), moving, ...without.slice(targetIdx)]
      return next
    })
  }, [])

  // ─────────────────────────────────────────────────────────────────
  // Explorer: Context Menu Actions
  // ─────────────────────────────────────────────────────────────────
  const handleContextMenu = useCallback((e, node) => {
    setContextMenu({ x: e.clientX, y: e.clientY, node })
  }, [])

  const handleContextAction = useCallback(async (action, node) => {
    switch (action) {
      case 'open':
        openFile(node)
        break
      case 'rename':
        openDialog('rename', node, basename(node.path))
        break
      case 'delete':
        openDialog('delete', node)
        break
      case 'new-file':
        openDialog('new-file', node)
        break
      case 'new-folder':
        openDialog('new-folder', node)
        break
      case 'copy-path':
        navigator.clipboard.writeText(node.path)
        break
      case 'refresh':
        await refreshTree()
        break
      case 'reveal':
        try { await api.shell.showItemInFolder(node.path) } catch { /* ignore */ }
        break
      case 'compare':
        if (!activeTab || activeTab.startsWith('extension:') || activeTab.startsWith('compare:')) {
          toastService.info('Comparaison', "Ouvrez d'abord un fichier à comparer.", { duration: 2200 })
          break
        }
        await openCompareFiles(activeTab, node.path)
        break
    }
  }, [openFile, activeTab])

  const refreshTree = async () => {
    if (!projectRoot) return
    try {
      const folders = workspaceFolders.length
        ? workspaceFolders
        : [{ path: projectRoot, name: projectName, tree: fileTree }]
      const updated = await Promise.all(
        folders.map(async (folder) => {
          try {
            return { ...folder, tree: await fileService.readDir(folder.path) }
          } catch {
            return folder
          }
        })
      )
      setWorkspaceFolders(updated)
      const primary = updated.find(f => f.path.toLowerCase() === String(projectRoot).toLowerCase()) || updated[0]
      if (primary) setFileTree(primary.tree)
    } catch (err) {
      showError(`Impossible d'actualiser l'explorateur : ${err.message}`)
    }
  }

  // ─── Révéler dans l'Explorateur Windows ───────────────────────────
  const handleRevealInExplorer = useCallback(async (targetPath) => {
    const target = targetPath || activeTab
    if (!target || String(target).startsWith('extension:')) return
    try {
      await api.shell.showItemInFolder(target)
    } catch {
      // Ignore.
    }
  }, [activeTab])

  // ─── Déplacer un fichier / dossier (glisser-déposer dans l'explorateur) ──
  const handleMoveNode = useCallback(async (sourcePath, destPath) => {
    if (!sourcePath || !destPath || sourcePath === destPath) return
    try {
      await fileService.rename(sourcePath, destPath)
      const norm = (s) => String(s).replace(/\\/g, '/').toLowerCase()
      const src = norm(sourcePath)
      const remap = (p) => {
        if (norm(p) === src) return destPath
        if (norm(p).startsWith(src + '/')) return destPath + p.slice(sourcePath.length)
        return p
      }
      setTabs(prev => prev.map(t => (t.type === 'extension' ? t : { ...t, path: remap(t.path) })))
      setActiveTab(prev => (prev && !prev.startsWith('extension:') ? remap(prev) : prev))
      closedTabsRef.current = closedTabsRef.current.map(t => (t.type === 'extension' ? t : { ...t, path: remap(t.path) }))
      await refreshTree()
      toastService.success('Élément déplacé', basename(sourcePath), { duration: 1800 })
    } catch (err) {
      toastService.error('Déplacement impossible', err.message || String(err))
    }
  }, [refreshTree])

  // ─── Comparer deux fichiers (diff en lecture seule) ───────────────
  const openCompareFiles = useCallback(async (leftPath, rightPath) => {
    if (!leftPath || !rightPath) return
    const norm = (p) => String(p).replace(/\\/g, '/').toLowerCase()
    if (norm(leftPath) === norm(rightPath)) {
      toastService.info('Comparaison', 'Choisissez deux fichiers différents.', { duration: 2200 })
      return
    }
    try {
      const [left, right] = await Promise.all([
        fileService.readFile(leftPath),
        fileService.readFile(rightPath),
      ])
      const tabPath = `compare:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`
      const tab = {
        path: tabPath,
        type: 'compare',
        isDirty: false,
        name: `Comparer : ${basename(leftPath)} ↔ ${basename(rightPath)}`,
        compare: {
          leftPath,
          rightPath,
          leftLabel: basename(leftPath),
          rightLabel: basename(rightPath),
          leftContent: left.content ?? '',
          rightContent: right.content ?? '',
        },
      }
      setTabs(prev => [...prev, tab])
      setActiveTab(tabPath)
    } catch (err) {
      toastService.error('Comparaison impossible', err.message || String(err))
    }
  }, [])

  // ─── Modèles de démarrage (Start Center) ──────────────────────────
  const handleUseTemplate = useCallback(async (templateId) => {
    try {
      const result = await applyTemplate(templateId, projectRoot)
      if (!result.ok) {
        toastService.error('Modèle', result.error || 'Impossible de créer le modèle.')
        return
      }
      await refreshTree()
      if (result.mainFile) await openFile({ path: result.mainFile, isDir: false })
      const created = result.created || []
      const skipped = result.skipped || []
      if (created.length > 0) {
        toastService.success(
          'Modèle créé',
          `${result.templateName} — ${created.join(', ')}${skipped.length ? ` (déjà présents : ${skipped.join(', ')})` : ''}`,
          { duration: 4500 }
        )
      } else {
        toastService.info('Modèle', `Aucun fichier créé : ${skipped.join(', ')} existe(nt) déjà.`)
      }
    } catch (err) {
      toastService.error('Modèle', err.message || String(err))
    }
  }, [projectRoot, openFile])

  // ─── Cloner un dépôt Git depuis le Start Center ───────────────────
  const handleCloneRepo = useCallback(async (url, parentDir) => {
    try {
      const result = await api.git.clone(url, parentDir)
      if (!result || !result.success) {
        return { ok: false, error: (result && result.error) || 'Clonage impossible.' }
      }
      await handleOpenFolder(result.path)
      toastService.success('Dépôt cloné', basename(result.path))
      return { ok: true, path: result.path }
    } catch (err) {
      return { ok: false, error: err.message || String(err) }
    }
  }, [handleOpenFolder])

  const handleNewTerminalFromStart = useCallback(() => {
    setIsTerminalOpen(true)
    setTimeout(() => window.dispatchEvent(new Event('skj:terminal:new')), 40)
  }, [])

  // ─── Espaces de travail enregistrés ────────────────────────────────
  const handleSaveWorkspace = useCallback(() => {
    const folders = workspaceFolders.length
      ? workspaceFolders.map(f => f.path)
      : projectRoot ? [projectRoot] : []
    if (folders.length === 0) {
      toastService.info('Espaces de travail', "Ouvrez d'abord un dossier.")
      return
    }
    const defaultName = projectName || basename(folders[0]) || 'Espace de travail'
    const name = window.prompt("Nom de l'espace de travail :", defaultName)
    if (!name || !name.trim()) return
    const layout = {
      sidebarWidth,
      chatWidth,
      terminalHeight,
      isSidebarOpen,
      isChatOpen,
      isTerminalOpen,
      activeActivity,
      uiDensity: settingsService.get('uiDensity') || 'comfortable',
    }
    const ws = saveWorkspace({ name: name.trim(), folders, layout })
    if (ws) {
      setWorkspaces(getWorkspaces())
      toastService.success('Espace de travail enregistré', ws.name)
    }
  }, [workspaceFolders, projectRoot, projectName, sidebarWidth, chatWidth, terminalHeight, isSidebarOpen, isChatOpen, isTerminalOpen, activeActivity])

  const handleOpenWorkspace = useCallback(async (ws) => {
    if (!ws) return
    setShowWorkspaces(false)
    const layout = ws.layout || {}
    if (typeof layout.sidebarWidth === 'number') {
      setSidebarWidth(layout.sidebarWidth)
      writeStored('skj.sidebarWidth', layout.sidebarWidth)
    }
    if (typeof layout.chatWidth === 'number') {
      setChatWidth(layout.chatWidth)
      writeStored('skj.chatWidth', layout.chatWidth)
    }
    if (typeof layout.terminalHeight === 'number') {
      setTerminalHeight(layout.terminalHeight)
      writeStored('skj.terminalHeight', layout.terminalHeight)
    }
    if (typeof layout.isSidebarOpen === 'boolean') setIsSidebarOpen(layout.isSidebarOpen)
    if (typeof layout.isChatOpen === 'boolean') setIsChatOpen(layout.isChatOpen)
    if (typeof layout.isTerminalOpen === 'boolean') setIsTerminalOpen(layout.isTerminalOpen)
    if (layout.activeActivity) setActiveActivity(layout.activeActivity)
    if (layout.uiDensity) settingsService.set('uiDensity', layout.uiDensity)

    const folders = (ws.folders || []).filter(Boolean)
    if (folders.length === 0) {
      toastService.info('Espace de travail', 'Aucun dossier dans cet espace.')
      return
    }
    await handleOpenFolder(folders[0])
    for (const folder of folders.slice(1)) {
      try {
        const tree = await fileService.readDir(folder)
        setWorkspaceFolders(prev =>
          prev.some(f => f.path.toLowerCase() === folder.toLowerCase())
            ? prev
            : [...prev, { path: folder, name: basename(folder), tree }]
        )
        await fileService.watchDir(folder)
      } catch {
        // Dossier absent : ignoré.
      }
    }
    toastService.success('Espace de travail ouvert', ws.name)
  }, [handleOpenFolder])

  const handleDeleteWorkspace = useCallback((id) => {
    setWorkspaces(deleteWorkspace(id))
  }, [])

  // ─── Glisser-déposer de fichiers depuis Windows ───────────────────
  const handleAppDragEnter = useCallback((e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return
    e.preventDefault()
    fileDragDepthRef.current += 1
    setIsFileDragOver(true)
  }, [])

  const handleAppDragOver = useCallback((e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }, [])

  const handleAppDragLeave = useCallback((e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return
    fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1)
    if (fileDragDepthRef.current === 0) setIsFileDragOver(false)
  }, [])

  const handleAppDrop = useCallback(async (e) => {
    const files = Array.from(e.dataTransfer?.files || [])
    if (files.length === 0) return
    e.preventDefault()
    fileDragDepthRef.current = 0
    setIsFileDragOver(false)
    const paths = files
      .map(f => {
        try { return window.electronAPI?.getPathForFile?.(f) || '' } catch { return '' }
      })
      .filter(Boolean)
    let folderOpened = false
    for (const p of paths) {
      try {
        const st = await fileService.stat(p)
        if (st && st.isDirectory) {
          if (!folderOpened) {
            await handleOpenFolder(p)
            folderOpened = true
          }
        } else if (!folderOpened) {
          await openFile({ path: p, isDir: false })
        }
      } catch (err) {
        toastService.error("Impossible d'ouvrir l'élément", `${basename(p)} : ${err.message}`)
      }
    }
  }, [handleOpenFolder, openFile])

  // After a project-wide replace, refresh the tree and reload clean buffers.
  const handleFilesReplaced = async () => {
    await refreshTree()
    for (const tab of tabs) {
      if (tab.isDirty || tab.type === 'extension' || tab.type === 'image' || isImageFile(tab.path)) continue
      try {
        const { content, encoding, eol } = await fileService.readFile(tab.path)
        setTabs(prev => prev.map(t =>
          t.path === tab.path
            ? { ...t, content, originalContent: content, isDirty: false, encoding: encoding || t.encoding, eol: eol || t.eol }
            : t
        ))
      } catch {
        /* file may have been removed */
      }
    }
  }

  // ─────────────────────────────────────────────────────────────────
  // Dialog system
  // ─────────────────────────────────────────────────────────────────
  const openDialog = (type, node, defaultValue = '') => {
    setDialog({ type, node })
    setDialogValue(defaultValue)
    setDialogError('')
    setTimeout(() => {
      dialogInputRef.current?.focus()
      dialogInputRef.current?.select()
    }, 50)
  }

  const closeDialog = () => {
    setDialog(null)
    setDialogValue('')
    setDialogError('')
  }

  const handleDialogConfirm = async () => {
    if (!dialog) return
    const { type, node } = dialog

    if (type === 'delete') {
      try {
        await fileService.delete(node.path, node.isDir)
        // Close tabs if file was open
        if (!node.isDir) {
          setTabs(prev => prev.filter(t => t.path !== node.path))
          if (activeTab === node.path) setActiveTab(null)
        }
        await refreshTree()
        closeDialog()
      } catch (err) {
        setDialogError(err.message)
      }
      return
    }

    const validation = validateFilename(dialogValue)
    if (!validation.valid) {
      setDialogError(validation.error)
      return
    }

    try {
      if (type === 'rename') {
        const dir = dirname(node.path)
        const newPath = dir + '/' + dialogValue
        await fileService.rename(node.path, newPath)
        // Update tab if file is open
        setTabs(prev => prev.map(t =>
          t.path === node.path ? { ...t, path: newPath } : t
        ))
        if (activeTab === node.path) setActiveTab(newPath)

      } else if (type === 'new-file') {
        const parentDir = node.isDir ? node.path : dirname(node.path)
        const newPath = parentDir + '/' + dialogValue
        await fileService.createFile(newPath)
        await openFile({ path: newPath, isDir: false })

      } else if (type === 'new-folder') {
        const parentDir = node.isDir ? node.path : dirname(node.path)
        const newPath = parentDir + '/' + dialogValue
        await fileService.createFolder(newPath)
      }

      await refreshTree()
      closeDialog()
    } catch (err) {
      setDialogError(err.message)
    }
  }

  // ─────────────────────────────────────────────────────────────────
  // Keyboard shortcuts are handled by commandService (see below).
  // ─────────────────────────────────────────────────────────────────

  // ─────────────────────────────────────────────────────────────────
  // Sidebar resize drag
  // ─────────────────────────────────────────────────────────────────
  const handleSidebarResizeStart = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    setIsDraggingSidebar(true)
    const startX = e.clientX
    const startWidth = sidebarWidth
    let latest = startWidth

    const onMove = (ev) => {
      const delta = ev.clientX - startX
      const next = Math.round(Math.max(160, Math.min(600, startWidth + delta)))
      latest = next
      setSidebarWidth(next)
    }
    const onUp = () => {
      setIsDraggingSidebar(false)
      document.body.classList.remove('is-resizing-horizontal')
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      writeStored('skj.sidebarWidth', latest)
    }
    document.body.classList.add('is-resizing-horizontal')
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  // ─────────────────────────────────────────────────────────────────
  // Chat resize drag
  // ─────────────────────────────────────────────────────────────────
  const handleChatResizeStart = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    setIsDraggingChat(true)
    const startX = e.clientX
    const startWidth = chatWidth
    let latest = startWidth

    const onMove = (ev) => {
      const delta = startX - ev.clientX
      const next = Math.round(Math.max(240, Math.min(1000, startWidth + delta)))
      latest = next
      setChatWidth(next)
    }
    const onUp = () => {
      setIsDraggingChat(false)
      document.body.classList.remove('is-resizing-horizontal')
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      writeStored('skj.chatWidth', latest)
    }
    document.body.classList.add('is-resizing-horizontal')
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  // ─────────────────────────────────────────────────────────────────
  // Terminal panel resize drag (top edge of the bottom panel)
  // ─────────────────────────────────────────────────────────────────
  const handleTerminalResizeStart = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    setIsDraggingTerminal(true)
    const startY = e.clientY
    const startHeight = terminalHeight
    const minHeight = 110
    const getMaxHeight = () =>
      Math.max(minHeight, Math.min(window.innerHeight - 150, window.innerHeight * 0.82))
    let latest = startHeight

    const onMove = (ev) => {
      const delta = startY - ev.clientY
      const next = Math.round(Math.max(minHeight, Math.min(getMaxHeight(), startHeight + delta)))
      latest = next
      setTerminalHeight(next)
    }
    const onUp = () => {
      setIsDraggingTerminal(false)
      document.body.classList.remove('is-resizing-vertical')
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      writeStored('skj.terminalHeight', latest)
    }
    document.body.classList.add('is-resizing-vertical')
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const handleTerminalResizeReset = () => {
    setTerminalHeight(240)
    writeStored('skj.terminalHeight', 240)
  }

  // ─────────────────────────────────────────────────────────────────
  // Notifications de fin de tâche (terminal de tâche) + envoi à SKJ Code
  // ─────────────────────────────────────────────────────────────────
  const pendingTasksRef = useRef(new Map())

  useEffect(() => {
    const onTaskStarted = (e) => {
      const detail = e.detail || {}
      if (detail.terminalId) pendingTasksRef.current.set(detail.terminalId, detail.title || 'Tâche')
    }
    const onTerminalClosed = (e) => {
      const detail = e.detail || {}
      if (detail.terminalId) pendingTasksRef.current.delete(detail.terminalId)
    }
    const onTaskFinished = (e) => {
      const d = e.detail || {}
      const id = d.terminalId
      if (!id) return
      const title = pendingTasksRef.current.get(id) || d.title || 'Tâche'
      pendingTasksRef.current.delete(id)
      const code = Number(d.code)
      const ok = code === 0
      const label = ok ? 'Tâche terminée' : 'Tâche échouée'
      const detail = ok ? title : `${title} (code ${code})`
      toastService[ok ? 'success' : 'error'](label, detail, { duration: 5500 })
      notifyDesktop(label, detail)
    }
    window.addEventListener('skj:task-started', onTaskStarted)
    window.addEventListener('skj:terminal-closed', onTerminalClosed)
    window.addEventListener('skj:task-finished', onTaskFinished)
    return () => {
      window.removeEventListener('skj:task-started', onTaskStarted)
      window.removeEventListener('skj:terminal-closed', onTerminalClosed)
      window.removeEventListener('skj:task-finished', onTaskFinished)
    }
  }, [])

  useEffect(() => {
    const onSendToSkjCode = (e) => {
      const text = String(e.detail?.text || '').trim()
      if (!text) return
      if (!latest.current?.projectRoot) {
        toastService.error('SKJ Code indisponible', "Ouvrez d'abord un dossier de projet.")
        return
      }
      // Historique local des demandes envoyées à SKJ Code (titre automatique).
      try {
        const raw = JSON.parse(localStorage.getItem('skj.skjcode.history') || '[]')
        const list = Array.isArray(raw) ? raw : []
        const title = text.replace(/\s+/g, ' ').trim().slice(0, 70)
        list.unshift({
          id: `skjp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          text: text.slice(0, 2500),
          title,
          customTitle: '',
          time: Date.now(),
        })
        localStorage.setItem('skj.skjcode.history', JSON.stringify(list.slice(0, 40)))
      } catch {
        // Ignore.
      }
      setIsChatOpen(true)
      setTimeout(() => {
        terminalService.input('skjcode-panel', text)
        setTimeout(() => terminalService.input('skjcode-panel', '\r'), 150)
      }, 400)
    }
    window.addEventListener('skj:send-to-skjcode', onSendToSkjCode)
    return () => window.removeEventListener('skj:send-to-skjcode', onSendToSkjCode)
  }, [])

  // ─────────────────────────────────────────────────────────────────
  // Active file info for status bar
  // ─────────────────────────────────────────────────────────────────
  const activeTabData = tabs.find(t => t.path === activeTab)
  const secondaryTabData = secondaryTab ? tabs.find(t => t.path === secondaryTab) : null
  const activeLang = activeTab ? detectLanguage(activeTab) : null

  // ─────────────────────────────────────────────────────────────────
  // Collaboration
  // ─────────────────────────────────────────────────────────────────
  const handleCollabCreate = async (username) => {
    if (collaborationService.roomId) {
      showError('Quittez la session de collaboration en cours avant d’en créer une nouvelle.');
      return;
    }
    if (!projectRoot) {
      showError('Please open a folder first to share it.');
      return;
    }
    const code = await collaborationService.createRoom(projectRoot, username);
    if (code) {
      setCollabModal({ type: 'create-success', code });
    } else {
      showError('Could not create the collaboration session. Make sure the collaboration server is running (http://localhost:3000).');
    }
  }

  const handleCollabJoin = async (code, username) => {
    if (collaborationService.roomId) {
      showError('Quittez la session de collaboration en cours avant d’en rejoindre une autre.');
      return;
    }
    // Mémorise l'état local (onglets, fichiers, dossier) pour le restaurer
    // intégralement quand la session miroir se termine.
    preCollabRef.current = {
      tabs: tabs.map((t) => ({ ...t })),
      activeTab,
      selectedPath,
      secondaryTab,
      splitEnabled,
      fileTree,
    };
    const success = await collaborationService.joinRoom(code, username);
    if (success) {
      setCollabModal(null);
      // Mode miroir : on n'affiche plus les onglets locaux de l'invité, on
      // affiche le dossier, le terminal et l'agent SKJ Code de l'hôte.
      setTabs([]);
      setActiveTab(null);
      setSelectedPath(null);
      setSecondaryTab(null);
      setSplitEnabled(false);
      setFileTree([]);
      // Demande l'arborescence du dossier de l'hôte.
      collaborationService.requestFileTree();
    } else {
      preCollabRef.current = null;
      showError('Failed to join room. Please check the code.');
    }
  }

  // ─────────────────────────────────────────────────────────────────
  // Error helper
  // ─────────────────────────────────────────────────────────────────
  function showError(msg) {
    toastService.error('Erreur', String(msg || 'Une erreur est survenue.'))
  }

  // ─────────────────────────────────────────────────────────────────
  // Commands & keybindings
  // ─────────────────────────────────────────────────────────────────
  const latest = useRef({})
  latest.current = {
    activeTab,
    activeLang,
    cursorPosition,
    projectRoot,
    tabs,
    openCompareFiles,
    handleCloneRepo,
    handleSaveWorkspace,
    openWorkspaces: () => setShowWorkspaces(true),
    openLocalHistory: () => {
      const p = latest.current.activeTab
      if (!p || p.startsWith('extension:') || p.startsWith('compare:')) {
        toastService.info('Historique local', 'Aucun fichier actif.', { duration: 1800 })
        return
      }
      setLocalHistoryPath(p)
    },
    handleSave,
    handleSaveAs,
    handleSaveAll,
    handleCloseTab,
    handleCloseAllTabs,
    reopenClosedTab,
    navigateHistory,
    activateRelativeTab,
    handleRevealInExplorer,
    handleReorderTabs,
    openDialog,
    handleOpenFolder,
    handleAddFolder,
    handleOpenFile,
    openFile,
    debugStart,
    debugStop,
    debugResume,
    debugPause,
    debugStepOver,
    debugStepInto,
    debugStepOut,
    debugToggleBreakpoint,
  }

  useEffect(() => {
    commandService.setContext({
      hasActiveTab: !!activeTab,
      hasProject: !!projectRoot,
    })
  }, [activeTab, projectRoot])

  useEffect(() => {
    const editorAction = (actionId) => () => editorService.runAction(actionId)

    const definitions = [
      // ── File ────────────────────────────────────────────────
      ['file.new', () => latest.current.openDialog('new-file', { path: latest.current.projectRoot || '', isDir: true }), { title: 'New File', category: 'Fichier', keybinding: 'ctrl+n' }],
      ['file.openFile', () => latest.current.handleOpenFile(), { title: 'Open File...', category: 'Fichier', keybinding: 'ctrl+o' }],
      ['file.openFolder', () => latest.current.handleOpenFolder(), { title: 'Open Folder...', category: 'Fichier', keybinding: 'ctrl+k ctrl+o' }],
      ['file.addFolderToWorkspace', () => latest.current.handleAddFolder(), { title: 'Add Folder to Workspace...', category: 'Fichier' }],
      ['file.save', () => latest.current.handleSave(), { title: 'Save', category: 'Fichier', keybinding: 'ctrl+s', when: 'hasActiveTab' }],
      ['file.saveAs', () => latest.current.handleSaveAs(), { title: 'Save As...', category: 'Fichier', keybinding: 'ctrl+shift+s', when: 'hasActiveTab' }],
      ['file.saveAll', () => latest.current.handleSaveAll(), { title: 'Save All', category: 'Fichier', keybinding: 'ctrl+k ctrl+s' }],
      ['file.closeTab', () => latest.current.activeTab && latest.current.handleCloseTab(latest.current.activeTab), { title: 'Close Tab', category: 'Fichier', keybinding: 'ctrl+w', when: 'hasActiveTab' }],
      ['file.closeAllTabs', () => latest.current.handleCloseAllTabs(), { title: 'Close All Tabs', category: 'Fichier', keybinding: 'ctrl+k ctrl+w', when: 'hasActiveTab' }],
      ['file.newWindow', () => api.window.new(), { title: 'New Window', category: 'Fichier', keybinding: 'ctrl+shift+n' }],

      // ── Navigation éditeur ──────────────────────────────────
      ['workbench.reopenClosedTab', () => latest.current.reopenClosedTab(), { title: 'Rouvrir le dernier onglet fermé', category: 'Affichage', keybinding: 'ctrl+shift+t' }],
      ['workbench.nextTab', () => latest.current.activateRelativeTab(1), { title: 'Onglet suivant', category: 'Affichage', keybinding: 'ctrl+tab' }],
      ['workbench.prevTab', () => latest.current.activateRelativeTab(-1), { title: 'Onglet précédent', category: 'Affichage', keybinding: 'ctrl+shift+tab' }],
      ['workbench.back', () => latest.current.navigateHistory(-1), { title: 'Fichier précédent', category: 'Affichage', keybinding: 'alt+left' }],
      ['workbench.forward', () => latest.current.navigateHistory(1), { title: 'Fichier suivant', category: 'Affichage', keybinding: 'alt+right' }],
      ['explorer.revealActiveFile', () => latest.current.handleRevealInExplorer(), { title: "Révéler dans l'Explorateur", category: 'Explorateur', when: 'hasActiveTab' }],

      // ── Editor ──────────────────────────────────────────────
      ['editor.undo', editorAction('undo'), { title: 'Undo', category: 'Éditeur', keybinding: 'ctrl+z' }],
      ['editor.redo', editorAction('redo'), { title: 'Redo', category: 'Éditeur', keybinding: 'ctrl+y' }],
      ['editor.find', editorAction('actions.find'), { title: 'Find', category: 'Éditeur', keybinding: 'ctrl+f' }],
      ['editor.replace', editorAction('editor.action.startFindReplaceAction'), { title: 'Replace', category: 'Éditeur', keybinding: 'ctrl+h' }],
      ['editor.gotoLine', () => {
        if (!editorService.runAction('editor.action.gotoLine')) {
          const value = window.prompt('Aller à la ligne...')
          if (value) editorService.revealLine(parseInt(value, 10))
        }
      }, { title: 'Go to Line...', category: 'Éditeur', keybinding: 'ctrl+g' }],
      ['editor.gotoSymbol', editorAction('editor.action.quickOutline'), { title: 'Go to Symbol in File...', category: 'Éditeur', keybinding: 'ctrl+shift+o' }],
      ['editor.definition', editorAction('editor.action.revealDefinition'), { title: 'Go to Definition', category: 'Éditeur', keybinding: 'f12' }],
      ['editor.references', editorAction('editor.action.goToReferences'), { title: 'Go to References', category: 'Éditeur', keybinding: 'shift+f12' }],
      ['editor.rename', editorAction('editor.action.rename'), { title: 'Rename Symbol', category: 'Éditeur', keybinding: 'f2' }],
      ['editor.format', async () => {
        const res = await editorService.formatDocument(latest.current.activeLang)
        if (!res.success) showError(res.error || 'Formatting failed.')
      }, { title: 'Format Document', category: 'Éditeur', keybinding: 'shift+alt+f' }],
      ['editor.formatOnSave', () => settingsService.set('formatOnSave', !settingsService.get('formatOnSave')), { title: 'Toggle Format On Save', category: 'Éditeur' }],
      ['editor.quickFix', editorAction('editor.action.quickFix'), { title: 'Quick Fix', category: 'Éditeur', keybinding: 'ctrl+.' }],
      ['editor.toggleWordWrap', editorAction('editor.action.toggleWordWrap'), { title: 'Toggle Word Wrap', category: 'Éditeur', keybinding: 'alt+z' }],
      ['editor.toggleMinimap', () => settingsService.set('minimap', !settingsService.get('minimap')), { title: 'Toggle Minimap', category: 'Éditeur' }],
      ['editor.zoomIn', () => settingsService.set('fontSize', Math.min(40, (settingsService.get('fontSize') || 14) + 1)), { title: 'Zoom In', category: 'Éditeur', keybinding: 'ctrl+=' }],
      ['editor.zoomOut', () => settingsService.set('fontSize', Math.max(8, (settingsService.get('fontSize') || 14) - 1)), { title: 'Zoom Out', category: 'Éditeur', keybinding: 'ctrl+-' }],
      ['editor.zoomReset', () => settingsService.set('fontSize', 14), { title: 'Reset Zoom', category: 'Éditeur', keybinding: 'ctrl+0' }],
      ['editor.togglePreview', () => window.dispatchEvent(new Event('skj:toggle-preview')), { title: 'Aperçu côte à côte (Markdown / HTML)', category: 'Éditeur', keybinding: 'ctrl+k v', when: 'hasActiveTab' }],
      ['editor.toggleOutline', () => window.dispatchEvent(new Event('skj:toggle-outline')), { title: 'Plan du fichier (symboles)', category: 'Éditeur', when: 'hasActiveTab' }],
      ['file.localHistory', () => latest.current.openLocalHistory(), { title: 'Historique local du fichier', category: 'Fichier', when: 'hasActiveTab' }],
      ['workspace.save', () => latest.current.handleSaveWorkspace(), { title: "Enregistrer l'espace de travail actuel", category: 'Espaces de travail' }],
      ['workspace.open', () => latest.current.openWorkspaces(), { title: 'Gérer les espaces de travail...', category: 'Espaces de travail' }],
      ['github.show', () => window.dispatchEvent(new Event('skj:show-github')), { title: 'GitHub : Issues et Pull Requests', category: 'Git' }],
      ['skjcode.history', () => setShowSkjHistory(true), { title: 'SKJ Code : historique des demandes', category: 'SKJ Code' }],
      ['file.compare', async () => {
        const current = latest.current.activeTab
        const left = current && !current.startsWith('extension:') && !current.startsWith('compare:')
          ? current
          : await api.dialog.openFile()
        if (!left) return
        const right = await api.dialog.openFile()
        if (!right) return
        await latest.current.openCompareFiles(left, right)
      }, { title: 'Comparer deux fichiers...', category: 'Fichier' }],
      ['skjcode.sendActiveFile', () => {
        const p = latest.current.activeTab
        if (!p || p.startsWith('extension:') || p.startsWith('compare:')) {
          toastService.info('SKJ Code', "Aucun fichier actif à envoyer.", { duration: 1800 })
          return
        }
        const c = latest.current.cursorPosition
        window.dispatchEvent(new CustomEvent('skj:send-to-skjcode', {
          detail: { text: `Contexte : fichier ${p}${c ? `, ligne ${c.lineNumber}, colonne ${c.column}` : ''}. Tiens-en compte pour la suite.` },
        }))
      }, { title: 'Envoyer le fichier actif à SKJ Code', category: 'SKJ Code' }],

      // ── View ────────────────────────────────────────────────
      ['view.commandPalette', () => setIsCommandPaletteVisible(true), { title: 'Command Palette', category: 'Affichage', keybinding: 'ctrl+shift+p' }],
      ['view.quickOpen', () => setIsQuickOpenVisible(true), { title: 'Quick Open File', category: 'Affichage', keybinding: 'ctrl+p' }],
      ['view.explorer', () => { setActiveActivity('explorer'); setIsSidebarOpen(true) }, { title: 'Show Explorer', category: 'Affichage', keybinding: 'ctrl+shift+e' }],
      ['view.search', () => { setActiveActivity('search'); setIsSidebarOpen(true) }, { title: 'Search in Files', category: 'Affichage', keybinding: 'ctrl+shift+f' }],
      ['view.sourceControl', () => { setActiveActivity('sourcecontrol'); setIsSidebarOpen(true) }, { title: 'Show Source Control', category: 'Affichage', keybinding: 'ctrl+shift+g' }],
      ['view.extensions', () => { setActiveActivity('extensions'); setIsSidebarOpen(true) }, { title: 'Show Extensions', category: 'Affichage', keybinding: 'ctrl+shift+x' }],
      ['view.toggleSidebar', () => setIsSidebarOpen(open => !open), { title: 'Toggle Side Bar', category: 'Affichage', keybinding: 'ctrl+b' }],
      ['view.togglePanel', () => setIsTerminalOpen(open => !open), { title: 'Toggle Panel', category: 'Affichage', keybinding: 'ctrl+j' }],
      ['view.problems', () => {
        setIsTerminalOpen(true)
        setTimeout(() => window.dispatchEvent(new Event('skj:show-problems')), 0)
      }, { title: 'Show Problems', category: 'Affichage', keybinding: 'ctrl+shift+m' }],
      ['view.errorExplainer', () => {
        setIsTerminalOpen(true)
        setTimeout(() => window.dispatchEvent(new Event('skj:show-error-explainer')), 50)
      }, { title: 'Expliquer les erreurs du terminal (IA Groq)', category: 'Affichage' }],
      ['view.toggleChat', () => setIsChatOpen(open => !open), { title: 'Toggle SKJ Code Panel', category: 'Affichage', keybinding: 'ctrl+alt+b' }],
      ['view.zenMode', () => setIsZenMode(v => !v), { title: 'Toggle Zen Mode', category: 'Affichage', keybinding: 'ctrl+k z' }],
      ['view.splitEditor', () => {
        setSplitEnabled(v => {
          const next = !v
          if (next) setSecondaryTab(latest.current.activeTab)
          return next
        })
      }, { title: 'Split Editor', category: 'Affichage', keybinding: 'ctrl+\\' }],
      ['view.openToSide', () => {
        if (!latest.current.activeTab) return
        setSecondaryTab(latest.current.activeTab)
        setSplitEnabled(true)
      }, { title: 'Open Active File to the Side', category: 'Affichage', when: 'hasActiveTab' }],
      ['theme.dark', () => settingsService.set('theme', 'dark'), { title: 'Theme: Dark', category: 'Affichage' }],
      ['theme.light', () => settingsService.set('theme', 'light'), { title: 'Theme: Light', category: 'Affichage' }],
      ['theme.synthwave', () => settingsService.set('theme', 'synthwave'), { title: 'Theme: Synthwave', category: 'Affichage' }],
      ['file.toggleAutoSave', () => settingsService.set('autoSave', !settingsService.get('autoSave')), { title: 'Toggle Auto Save', category: 'Fichier' }],
      ['tasks.runTask', () => setShowTasks(true), { title: 'Run Task...', category: 'Terminal', keybinding: 'ctrl+shift+b' }],

      // ── Terminal ────────────────────────────────────────────
      ['terminal.new', () => window.dispatchEvent(new CustomEvent('skj:terminal:new')), { title: 'New Terminal', category: 'Terminal', keybinding: 'ctrl+shift+`' }],
      ['terminal.toggle', () => setIsTerminalOpen(open => !open), { title: 'Toggle Terminal', category: 'Terminal', keybinding: 'ctrl+`' }],

      // ── Preferences ─────────────────────────────────────────
      ['preferences.open', () => setShowSettings(true), { title: 'Open Settings', category: 'Préférences', keybinding: 'ctrl+,' }],

      // ── Collaboration ───────────────────────────────────────
      ['collab.create', () => setCollabModal({ type: 'create-prompt' }), { title: 'Create Collaboration Session...', category: 'Collaboration' }],
      ['collab.join', () => setCollabModal({ type: 'join' }), { title: 'Join Collaboration Session...', category: 'Collaboration' }],
      ['collab.permissions', () => setShowPermissions(true), { title: 'Manage Collaboration Permissions...', category: 'Collaboration' }],

      // ── Debug ───────────────────────────────────────────────
      ['debug.start', () => latest.current.debugStart(), { title: 'Start Debugging', category: 'Débogage', keybinding: 'f5' }],
      ['debug.stop', () => latest.current.debugStop(), { title: 'Stop Debugging', category: 'Débogage', keybinding: 'shift+f5' }],
      ['debug.pause', () => latest.current.debugPause(), { title: 'Pause Debugging', category: 'Débogage' }],
      ['debug.resume', () => latest.current.debugResume(), { title: 'Continue', category: 'Débogage' }],
      ['debug.stepOver', () => latest.current.debugStepOver(), { title: 'Step Over', category: 'Débogage', keybinding: 'f10' }],
      ['debug.stepInto', () => latest.current.debugStepInto(), { title: 'Step Into', category: 'Débogage', keybinding: 'f11' }],
      ['debug.stepOut', () => latest.current.debugStepOut(), { title: 'Step Out', category: 'Débogage', keybinding: 'shift+f11' }],
      ['debug.toggleBreakpoint', () => {
        const editor = editorService.getEditor()
        const position = editor?.getPosition()
        const filePath = latest.current.activeTab
        if (position && filePath) latest.current.debugToggleBreakpoint(filePath, position.lineNumber)
      }, { title: 'Toggle Breakpoint', category: 'Débogage', keybinding: 'f9' }],
      ['view.debug', () => setActiveActivity('debug'), { title: 'Show Run and Debug', category: 'Affichage', keybinding: 'ctrl+shift+d' }],
    ]

    for (const [id, handler, meta] of definitions) {
      commandService.register(id, handler, meta)
    }

    const handleKeyDown = (e) => commandService.handleKeyDown(e)
    // Monaco and xterm call preventDefault/stopPropagation on many combos, so
    // the bubble listener never sees them. Intercept in the capture phase when
    // the event originates from the editor or a terminal, while leaving inputs
    // and modals to their normal bubble handling.
    const handleCapture = (e) => {
      const target = e.target
      if (target && typeof target.closest === 'function' && target.closest('.monaco-editor, .xterm')) {
        // Ctrl+F dans un terminal = recherche dans la sortie du terminal
        // (gérée localement par TerminalPane), pas la recherche Monaco.
        if (
          target.closest('.terminal-pane') &&
          e.ctrlKey && !e.shiftKey && !e.altKey &&
          (e.key === 'f' || e.key === 'F')
        ) {
          return
        }
        commandService.handleKeyDown(e)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keydown', handleCapture, true)

    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keydown', handleCapture, true)
      for (const [id] of definitions) commandService.unregister(id)
    }
  }, [])

  // ─────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────
  return (
    <div
      className={`app ${isFileDragOver ? 'file-drag-over' : ''} density-${settings.uiDensity === 'compact' ? 'compact' : 'comfortable'}`}
      onDragEnter={handleAppDragEnter}
      onDragOver={handleAppDragOver}
      onDragLeave={handleAppDragLeave}
      onDrop={handleAppDrop}
    >
      {isFileDragOver && (
        <div className="file-drop-overlay" aria-hidden="true">
          <Icon name="download" size={30} strokeWidth={1.4} />
          <span>Déposez pour ouvrir dans SKJ IDE</span>
        </div>
      )}
      {/* Title Bar */}
      <TitleBar 
        projectName={isCollabGuest ? `${mirrorState?.projectName || 'Session hôte'} · miroir` : projectName}
        onNewFile={() => openDialog('new-file', { path: projectRoot || '', isDir: true })}
        onOpenFile={handleOpenFile}
        onOpenFolder={handleOpenFolder}
        onSave={() => handleSave()}
        onSaveAs={handleSaveAs}
        onSaveAll={handleSaveAll}
        recentProjects={recentProjects}
        autoSave={autoSave}
        onToggleAutoSave={() => settingsService.set('autoSave', !autoSave)}
        onOpenSettings={() => setShowSettings(true)}
        onOpenCommandPalette={() => setIsCommandPaletteVisible(true)}
        onRunTask={() => setShowTasks(true)}
        onShowWhatsNew={() => setShowWhatsNew(true)}
        theme={theme}
        onThemeChange={(nextTheme) => settingsService.set('theme', nextTheme)}
        onCollabCreate={() => setCollabModal({ type: 'create-prompt' })}
        onCollabJoin={() => setCollabModal({ type: 'join' })}
        isHost={isCollabHost}
        onCollabPermissions={() => setShowPermissions(true)}
        leftSidebarOpen={isSidebarOpen}
        onToggleLeftSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
        bottomPanelOpen={isTerminalOpen}
        onToggleBottomPanel={() => setIsTerminalOpen(!isTerminalOpen)}
        rightSidebarOpen={isChatOpen}
        onToggleRightSidebar={() => setIsChatOpen(!isChatOpen)}
      />

      {/* Main area */}
      <div className="app-body">
        {/* Activity Bar */}
        {!isZenMode && (
        <ActivityBar 
          activeActivity={activeActivity}
          chatOpen={isChatOpen}
          onSelectActivity={(id) => {
            if (id === 'agent') {
              setIsChatOpen(!isChatOpen)
            } else {
              setActiveActivity(id)
            }
          }}
          onOpenSettings={() => setShowSettings(true)}
        />
        )}

        {/* Sidebar */}
        {isSidebarOpen && !isZenMode && (
          <div className="sidebar" style={{ width: sidebarWidth }}>
            {activeActivity === 'explorer' && (
              <>
                {/* Sidebar header */}
                <div className="sidebar-header">
                  <span className="sidebar-title">EXPLORER</span>
                  <div className="sidebar-actions">
                    <button
                      className="sidebar-action-btn"
                      onClick={() => openDialog('new-file', { path: projectRoot || '', isDir: true })}
                      title="New File"
                      disabled={!projectRoot || isCollabGuest}
                      aria-label="New file"
                    ><Icon name="filePlus" size={15} strokeWidth={1.4} /></button>
                    <button
                      className="sidebar-action-btn"
                      onClick={() => openDialog('new-folder', { path: projectRoot || '', isDir: true })}
                      title="New Folder"
                      disabled={!projectRoot || isCollabGuest}
                      aria-label="New folder"
                    ><Icon name="folderPlus" size={15} strokeWidth={1.4} /></button>
                    <button
                      className="sidebar-action-btn"
                      onClick={handleAddFolder}
                      title="Add Folder to Workspace"
                      disabled={!projectRoot || isCollabGuest}
                      aria-label="Add folder to workspace"
                    ><Icon name="folderOpen" size={15} strokeWidth={1.4} /></button>
                    <button
                      className="sidebar-action-btn"
                      onClick={refreshTree}
                      title="Refresh"
                      disabled={!projectRoot || isCollabGuest}
                      aria-label="Refresh explorer"
                    ><Icon name="refresh" size={14} strokeWidth={1.5} /></button>
                  </div>
                </div>

                {/* Project name */}
                {(projectName || isCollabGuest) && (
                  <div className="sidebar-project-name">
                    <Icon name="folder" size={13} strokeWidth={1.4} />
                    <span className="truncate">
                      {isCollabGuest
                        ? `MIROIR · ${(mirrorState?.projectName || 'SESSION HÔTE').toUpperCase()} (${collabRoom.roomId})`
                        : projectName.toUpperCase()}
                    </span>
                  </div>
                )}

                {/* Open Folder button */}
                {(!projectRoot && !isCollabGuest) ? (
                  <div className="sidebar-open-folder">
                    <button
                      className="btn-open-folder"
                      onClick={handleOpenFolder}
                      id="btn-open-folder"
                    >
                      Open Folder
                    </button>
                    <p className="sidebar-hint">Open a folder to start editing</p>
                  </div>
                ) : (
                  !isCollabGuest && workspaceFolders.length > 1 ? (
                    <div className="workspace-roots">
                      {workspaceFolders.map((folder) => (
                        <div className="workspace-root" key={folder.path}>
                          <div className="workspace-root-header" title={folder.path}>
                            <Icon name="folder" size={13} strokeWidth={1.4} />
                            <span className="truncate">{folder.name.toUpperCase()}</span>
                          </div>
                          <FileTree
                            tree={folder.tree}
                            selectedPath={selectedPath}
                            onSelect={setSelectedPath}
                            onOpen={openFile}
                            onContextMenu={handleContextMenu}
                            onRefresh={refreshTree}
                            onMoveNode={handleMoveNode}
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <FileTree
                      tree={fileTree}
                      selectedPath={selectedPath}
                      onSelect={setSelectedPath}
                      onOpen={openFile}
                      onContextMenu={handleContextMenu}
                      onRefresh={refreshTree}
                      onMoveNode={handleMoveNode}
                    />
                  )
                )}
              </>
            )}

            {activeActivity === 'search' && (
              <SearchPane 
                projectRoot={projectRoot}
                roots={workspaceFolders.map(f => f.path)}
                onOpenFile={handleSearchOpenFile}
                onFilesChanged={handleFilesReplaced}
              />
            )}

            {activeActivity === 'sourcecontrol' && (
              <SourceControlPane
                projectRoot={projectRoot}
                onOpenFile={(path) => openFile({ path, isDir: false })}
              />
            )}

            {activeActivity === 'extensions' && (
              <ExtensionsPane onOpenExtension={openExtensionDetails} />
            )}

            {activeActivity === 'debug' && (
              <React.Suspense fallback={<EditorLoading />}>
              <DebugPane
                projectRoot={projectRoot}
                status={debugStatus}
                pausedReason={debugPausedReason}
                callFrames={debugCallFrames}
                output={debugOutput}
                configs={debugConfigs}
                configName={debugConfigName}
                onConfigChange={setDebugConfigName}
                onStart={debugStart}
                onStop={debugStop}
                onResume={debugResume}
                onPause={debugPause}
                onStepOver={debugStepOver}
                onStepInto={debugStepInto}
                onStepOut={debugStepOut}
                onOpenFrame={debugOpenFrame}
                breakpoints={breakpoints}
                onRemoveBreakpoint={debugRemoveBreakpoint}
                onEvaluate={debugEvaluate}
                onClearOutput={() => setDebugOutput([])}
                configError={debugConfigError}
              />
              </React.Suspense>
            )}
          </div>
        )}

        {/* Sidebar resize handle */}
        {isSidebarOpen && !isZenMode && (
          <div
            className={`sidebar-resize ${isDraggingSidebar ? 'dragging' : ''}`}
            onMouseDown={handleSidebarResizeStart}
            aria-label="Resize sidebar"
            role="separator"
          />
        )}

        {/* Editor area */}
        <div className="editor-area">
          {/* Debug toolbar */}
          {debugStatus !== 'idle' && (
            <div className="debug-toolbar">
              <span className={`debug-toolbar-status ${debugStatus}`}>
                <Icon name={debugStatus === 'paused' ? 'pause' : 'play'} size={11} />
                {debugStatus === 'paused' ? 'Paused' : 'Running'}
              </span>
              {debugStatus === 'paused' ? (
                <button onClick={debugResume} title="Continue (F5)"><Icon name="play" size={12} /></button>
              ) : (
                <button onClick={debugPause} title="Pause"><Icon name="pause" size={12} /></button>
              )}
              <button onClick={debugStepOver} disabled={debugStatus !== 'paused'} title="Step Over (F10)"><Icon name="stepOver" size={13} /></button>
              <button onClick={debugStepInto} disabled={debugStatus !== 'paused'} title="Step Into (F11)"><Icon name="stepInto" size={13} /></button>
              <button onClick={debugStepOut} disabled={debugStatus !== 'paused'} title="Step Out (Shift+F11)"><Icon name="stepOut" size={13} /></button>
              <button onClick={debugStop} title="Stop (Shift+F5)"><Icon name="stop" size={11} /></button>
            </div>
          )}

          {/* Tab bar */}
          {tabs.length > 0 && (
            <TabBar
              tabs={tabs}
              activeTab={activeTab}
              onSelect={setActiveTab}
              onClose={handleCloseTab}
              onReorder={handleReorderTabs}
            />
          )}

          {/* Main Pane (Editor or Extension) */}
          <div className="editor-groups">
            <div className="editor-group">
              {activeTabData?.type === 'extension' ? (
                <React.Suspense fallback={<EditorLoading />}>
                  <ExtensionDetailsPane 
                    extension={activeTabData.extensionData} 
                    onClose={() => handleCloseTab(activeTabData.path)}
                  />
                </React.Suspense>
              ) : activeTabData?.type === 'compare' ? (
                <React.Suspense fallback={<EditorLoading />}>
                  <CompareView
                    compare={activeTabData.compare}
                    theme={theme}
                    onClose={() => handleCloseTab(activeTabData.path)}
                  />
                </React.Suspense>
              ) : activeTabData?.type === 'image' ? (
                <React.Suspense fallback={<EditorLoading />}>
                  <ImagePreview tab={activeTabData} remote={isCollabGuest} />
                </React.Suspense>
              ) : activeTabData ? (
                <React.Suspense fallback={<EditorLoading />}>
                  <EditorPane
                    activeTab={activeTab}
                    tabs={tabs}
                    onChange={handleEditorChange}
                    onCursorChange={setCursorPosition}
                    onSave={handleSave}
                    theme={theme}
                    settings={settings}
                    projectRoot={projectRoot}
                    breakpoints={breakpoints}
                    onToggleBreakpoint={debugToggleBreakpoint}
                    debugFrame={debugCallFrames[0]}
                  />
                </React.Suspense>
              ) : isCollabGuest ? (
                <div className="collab-guest-home">
                  <div className="collab-guest-home-icon">
                    <Icon name="folder" size={26} strokeWidth={1.4} />
                  </div>
                  <div className="collab-guest-home-title">Session de l’hôte</div>
                  <div className="collab-guest-home-sub">Ouvrez un fichier dans l’explorateur.</div>
                  {mirrorState?.projectName && (
                    <div className="collab-guest-home-project">
                      <Icon name="folder" size={13} strokeWidth={1.4} />
                      <span>{mirrorState.projectName}</span>
                      <span className="collab-shared-badge">
                        <span className="collab-dot-live" /> Miroir
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <StartCenter
                  projectRoot={projectRoot}
                  recentProjects={recentProjects}
                  onNewFile={() => openDialog('new-file', { path: projectRoot || '', isDir: true })}
                  onOpenFile={handleOpenFile}
                  onOpenFolder={handleOpenFolder}
                  onOpenRecent={(project) => handleOpenFolder(project.path)}
                  onUseTemplate={handleUseTemplate}
                  onCloneRepo={handleCloneRepo}
                  onNewTerminal={handleNewTerminalFromStart}
                  onOpenWorkspaces={() => setShowWorkspaces(true)}
                />
              )}
            </div>

            {splitEnabled && activeTabData?.type !== 'extension' && activeTabData?.type !== 'compare' && (
              <div className="editor-group secondary">
                <div className="split-header">
                  <select
                    className="split-select"
                    value={secondaryTab || ''}
                    onChange={(e) => setSecondaryTab(e.target.value || null)}
                    title="Choose a file for the secondary group"
                  >
                    <option value="">— Select a file —</option>
                    {tabs.filter(t => t.type !== 'extension' && t.type !== 'compare').map(t => (
                      <option key={t.path} value={t.path}>{basename(t.path)}</option>
                    ))}
                  </select>
                  <button
                    className="split-close"
                    onClick={() => setSplitEnabled(false)}
                    title="Close split"
                    aria-label="Close split"
                  >×</button>
                </div>
                {secondaryTab && secondaryTabData?.type === 'image' ? (
                  <React.Suspense fallback={<EditorLoading />}>
                    <ImagePreview tab={secondaryTabData} remote={isCollabGuest} />
                  </React.Suspense>
                ) : secondaryTab ? (
                  <React.Suspense fallback={<EditorLoading />}>
                    <EditorPane
                      activeTab={secondaryTab}
                      tabs={tabs}
                      onChange={handleEditorChange}
                      onCursorChange={() => {}}
                      onSave={handleSave}
                      theme={theme}
                      settings={settings}
                      registerGlobal={false}
                      projectRoot={projectRoot}
                      breakpoints={breakpoints}
                      onToggleBreakpoint={debugToggleBreakpoint}
                      debugFrame={debugCallFrames[0]}
                    />
                  </React.Suspense>
                ) : (
                  <div className="split-placeholder">Select a file to open in this group</div>
                )}
              </div>
            )}
          </div>

          {/* Terminal local (conservé monté, masqué pendant une session miroir invité) */}
          <div style={{ display: isCollabGuest ? 'none' : 'contents' }}>
            <TerminalTabs
              cwd={projectRoot}
              isOpen={isTerminalOpen && !isZenMode}
              height={terminalHeight}
              isResizing={isDraggingTerminal}
              onResizeStart={handleTerminalResizeStart}
              onResizeReset={handleTerminalResizeReset}
              problems={problems}
              onOpenProblem={handleSearchOpenFile}
              isSharing={isCollabHost}
            />
          </div>

          {/* Terminal de l'hôte (miroir invité, affiché en permanence pendant la session) */}
          {isCollabGuest && !isZenMode && (
            <CollabTerminalMirror
              height={terminalHeight}
              isResizing={isDraggingTerminal}
              onResizeStart={handleTerminalResizeStart}
              onResizeReset={handleTerminalResizeReset}
            />
          )}
        </div>

        {/* SKJ Code panel (kept mounted while hidden so the agent session stays alive) */}
        {(isChatOpen || isCollabGuest) && !isZenMode && (
          <div
            className={`chat-resize ${isDraggingChat ? 'dragging' : ''}`}
            onMouseDown={handleChatResizeStart}
            aria-label="Resize SKJ Code panel"
            role="separator"
          />
        )}
        {/* Panneau local (conservé monté, masqué pendant une session miroir invité) */}
        <div
          className="chat-area"
          style={{
            width: chatWidth,
            display: !isCollabGuest && isChatOpen && !isZenMode ? 'flex' : 'none',
          }}
        >
          <SkjCodePanel projectRoot={projectRoot} isSharing={isCollabHost} />
        </div>
        {/* Agent SKJ Code de l'hôte (miroir invité) */}
        {isCollabGuest && !isZenMode && (
          <div className="chat-area collab-agent-area" style={{ width: chatWidth, display: 'flex' }}>
            <CollabAgentMirror />
          </div>
        )}
      </div>

      {/* Status Bar */}
      {!isZenMode && (
      <StatusBar
        activeFile={activeTab}
        cursorPosition={cursorPosition}
        language={activeTabData?.type === 'image' ? null : activeLang}
        encoding={activeTabData?.type === 'image' ? 'Image' : (activeTabData?.encoding || 'UTF-8')}
        eol={activeTabData?.type === 'image' ? null : (activeTabData?.eol || 'LF')}
        onSetEncoding={activeTabData?.type === 'image' ? null : handleSetEncoding}
        onSetEol={activeTabData?.type === 'image' ? null : handleSetEol}
        indentation={activeTabData?.type === 'image' ? '' : `Spaces: ${settings.tabSize ?? 2}`}
        problems={problems}
        onShowProblems={() => {
          setIsTerminalOpen(true)
          setTimeout(() => window.dispatchEvent(new Event('skj:show-problems')), 0)
        }}
        isOnline={isOnline}
      />
      )}

      {/* Pointeurs distants des participants (par-dessus toute l'application) */}
      <CollabCursorsOverlay />

      {/* Notifications internes (toasts) */}
      <ToastContainer />

      {/* Context Menu */}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          node={contextMenu.node}
          onAction={handleContextAction}
          onClose={() => setContextMenu(null)}
        />
      )}

      {/* Quick Open */}
      <React.Suspense fallback={null}>
        <QuickOpen
          isOpen={isQuickOpenVisible}
          projectRoot={projectRoot}
          fileTree={fileTree}
          onOpen={openFile}
          onClose={() => setIsQuickOpenVisible(false)}
        />
      </React.Suspense>

      {/* Dialog (rename / new file / new folder / delete) */}
      {dialog && (
        <div className="dialog-overlay" onClick={closeDialog}>
          <div
            className="dialog-modal fade-in"
            onClick={e => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={getDialogTitle(dialog.type)}
          >
            <h2 className="dialog-title">{getDialogTitle(dialog.type)}</h2>

            {dialog.type === 'delete' ? (
              <p className="dialog-message">
                Are you sure you want to delete:<br />
                <strong>{basename(dialog.node.path)}</strong>
                {dialog.node.isDir && <><br /><span className="dialog-warning">This will delete all contents.</span></>}
              </p>
            ) : (
              <div className="dialog-input-group">
                <input
                  ref={dialogInputRef}
                  className="dialog-input selectable"
                  type="text"
                  value={dialogValue}
                  onChange={e => { setDialogValue(e.target.value); setDialogError('') }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') handleDialogConfirm()
                    if (e.key === 'Escape') closeDialog()
                  }}
                  placeholder={dialog.type === 'rename' ? 'New name...' : 'Name...'}
                  aria-label="Input name"
                />
                {dialogError && <p className="dialog-error">{dialogError}</p>}
              </div>
            )}

            <div className="dialog-actions">
              <button className="dialog-btn btn-cancel" onClick={closeDialog}>Cancel</button>
              <button
                className={`dialog-btn ${dialog.type === 'delete' ? 'btn-delete' : 'btn-confirm'}`}
                onClick={handleDialogConfirm}
              >
                {dialog.type === 'delete' ? 'Delete' : dialog.type === 'rename' ? 'Rename' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Notifications and Modals */}
      <UpdateNotification />

      {showMigrationModal && (
        <MigrationModal 
          projectRoot={projectRoot} 
          onClose={() => setShowMigrationModal(false)} 
        />
      )}

      {showGitHub && (
        <GitHubModal projectRoot={projectRoot} onClose={() => setShowGitHub(false)} />
      )}
      {showWorkspaces && (
        <WorkspacesModal
          workspaces={workspaces}
          projectRoot={projectRoot}
          onOpen={handleOpenWorkspace}
          onDelete={handleDeleteWorkspace}
          onSaveCurrent={handleSaveWorkspace}
          onClose={() => setShowWorkspaces(false)}
        />
      )}
      {localHistoryPath && (
        <LocalHistoryModal
          projectRoot={projectRoot}
          filePath={localHistoryPath}
          onClose={() => setLocalHistoryPath(null)}
        />
      )}
      {showSkjHistory && (
        <SkjCodeHistoryModal onClose={() => setShowSkjHistory(false)} />
      )}

      <WhatsNewModal
        isOpen={showWhatsNew}
        onClose={() => {
          setShowWhatsNew(false)
          try {
            localStorage.setItem('skj.whatsNewSeen', APP_VERSION)
          } catch {
            // Ignore.
          }
        }}
      />

      {/* Settings Modal */}
      {showSettings && (
        <React.Suspense fallback={null}>
          <SettingsModal
            projectRoot={projectRoot}
            onClose={() => setShowSettings(false)}
          />
        </React.Suspense>
      )}

      {/* Run Task */}
      {showTasks && (
        <React.Suspense fallback={null}>
          <TasksModal
            projectRoot={projectRoot}
            onClose={() => setShowTasks(false)}
          />
        </React.Suspense>
      )}

      {/* Command Palette */}
      <React.Suspense fallback={null}>
        <CommandPalette
          isOpen={isCommandPaletteVisible}
          onClose={() => setIsCommandPaletteVisible(false)}
        />
      </React.Suspense>

      {collabModal && (
        <CollaborationModal 
          type={collabModal.type}
          code={collabModal.code}
          initialCode={collabModal.code}
          onClose={() => setCollabModal(null)}
          onJoin={handleCollabJoin}
          onCreate={handleCollabCreate}
        />
      )}

      {/* Permissions Modal */}
      {showPermissions && (
        <PermissionsModal onClose={() => setShowPermissions(false)} />
      )}
    </div>
  )
}

function getDialogTitle(type) {
  const titles = {
    'rename': 'Rename',
    'delete': 'Delete',
    'new-file': 'New File',
    'new-folder': 'New Folder',
  }
  return titles[type] || ''
}
