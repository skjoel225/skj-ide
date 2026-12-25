const { app, BrowserWindow, ipcMain, session, dialog, shell, clipboard, Notification } = require('electron')
const path = require('path')

// Import IPC handlers
const { registerFileHandlers } = require('./ipc/fileHandlers')
const { registerTerminalHandlers } = require('./ipc/terminalHandlers')
const { registerDialogHandlers } = require('./ipc/dialogHandlers')
const { registerMigrationHandlers } = require('./ipc/migrationHandlers')
const { registerExtensionHandlers } = require('./ipc/extensionHandlers')
const { registerGitHandlers } = require('./ipc/gitHandlers')
const { registerFormatHandlers } = require('./ipc/formatHandlers')
const { registerLintHandlers } = require('./ipc/lintHandlers')
const { registerDebugHandlers } = require('./ipc/debugHandlers')
const { registerGroqHandlers } = require('./ipc/groqHandlers')
const { registerHistoryHandlers } = require('./ipc/historyHandlers')
const updateManager = require('./services/updateManager')

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

// ─── Lien d'invitation skj-ide://join/CODE ─────────────────────────────
const COLLAB_PROTOCOL = 'skj-ide'
let pendingCollabLink = null

try {
  if (process.defaultApp) {
    if (process.argv.length >= 2) {
      app.setAsDefaultProtocolClient(COLLAB_PROTOCOL, process.execPath, [path.resolve(process.argv[1])])
    }
  } else {
    app.setAsDefaultProtocolClient(COLLAB_PROTOCOL)
  }
} catch {
  // Enregistrement du protocole best-effort.
}

const startupLink = process.argv.find(
  (arg) => typeof arg === 'string' && arg.startsWith(`${COLLAB_PROTOCOL}://`)
)
if (startupLink) pendingCollabLink = startupLink

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    const link = argv.find(
      (arg) => typeof arg === 'string' && arg.startsWith(`${COLLAB_PROTOCOL}://`)
    )
    const win = BrowserWindow.getAllWindows()[0]
    if (win) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
      if (link) {
        try {
          win.webContents.send('collab:join-link', link)
        } catch {
          // Ignore.
        }
      }
    } else if (link) {
      pendingCollabLink = link
      createWindow()
    }
  })
  app.on('open-url', (event, url) => {
    event.preventDefault()
    const win = BrowserWindow.getAllWindows()[0]
    if (win) {
      try {
        win.webContents.send('collab:join-link', url)
      } catch {
        // Ignore.
      }
      win.show()
      win.focus()
    } else {
      pendingCollabLink = url
    }
  })
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    frame: false,           // Custom title bar
    titleBarStyle: 'hidden',
    backgroundColor: '#0f1215',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,        // Required for node-pty in renderer-adjacent processes
      backgroundThrottling: false, // Collaboration en direct : le miroir (terminal, agent, pointeurs) doit continuer à s'émettre même si la fenêtre de l'hôte est en arrière-plan
    },
    icon: path.join(__dirname, '../assets/icon.png'),
    show: true,            // Force show window immediately
  })

  // Load Vite dev server or production build
  if (isDev) {
    win.loadURL('http://localhost:5173')
    win.webContents.openDevTools({ mode: 'detach' })
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  // Window is shown immediately now
  win.once('ready-to-show', () => {
    // nothing needed
  })

  win.webContents.once('did-finish-load', () => {
    if (!pendingCollabLink) return
    const link = pendingCollabLink
    pendingCollabLink = null
    setTimeout(() => {
      try {
        win.webContents.send('collab:join-link', link)
      } catch {
        // Ignore.
      }
    }, 1500)
  })

  // Handle window control IPC (custom title bar)
  ipcMain.on('window:minimize', () => win.minimize())
  ipcMain.on('window:maximize', () => {
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.on('window:close', () => win.close())
  ipcMain.on('window:new', () => createWindow())
  ipcMain.on('window:setZoom', (_, factor) => {
    try {
      const value = Math.min(1.5, Math.max(0.75, Number(factor) || 1))
      win.webContents.setZoomFactor(value)
    } catch {
      // Ignore invalid zoom values.
    }
  })

  // Send maximize state changes
  win.on('maximize', () => win.webContents.send('window:maximized', true))
  win.on('unmaximize', () => win.webContents.send('window:maximized', false))

  return win
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return
  // Auto-allow permissions (like Microphone for WebRTC and Speech Recognition)
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(true)
  })
  session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
    return true
  })

  // --- Shell ---
  ipcMain.handle('shell:openPath', async (_, targetPath) => {
    return await shell.openPath(targetPath)
  })
  ipcMain.handle('shell:openExternal', async (_, url) => {
    try {
      const parsed = new URL(String(url))
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
      await shell.openExternal(parsed.toString())
      return true
    } catch {
      return false
    }
  })

  ipcMain.handle('shell:openCredentialManager', async () => {
    try {
      const { spawn } = require('child_process')
      if (process.platform === 'win32') {
        spawn('control.exe', ['keymgr.dll'], { detached: true, stdio: 'ignore' }).unref()
        return true
      }
      return false
    } catch {
      return false
    }
  })

  ipcMain.handle('shell:showItemInFolder', async (_, targetPath) => {
    try {
      if (!targetPath) return false
      shell.showItemInFolder(String(targetPath))
      return true
    } catch {
      return false
    }
  })

  // --- Notifications système (Windows / macOS / Linux) ---
  ipcMain.handle('notifications:show', async (_, payload) => {
    try {
      if (!Notification.isSupported()) return false
      const title = String((payload && payload.title) || 'SKJ IDE').slice(0, 120)
      const body = String((payload && payload.body) || '').slice(0, 500)
      const notification = new Notification({
        title,
        body,
        silent: !!(payload && payload.silent),
      })
      notification.on('click', () => {
        const wins = BrowserWindow.getAllWindows()
        const target = wins[0]
        if (target) {
          if (target.isMinimized()) target.restore()
          target.show()
          target.focus()
        }
      })
      notification.show()
      return true
    } catch {
      return false
    }
  })

  // --- Clipboard (used by terminal paste shortcuts / context menu) ---
  ipcMain.handle('clipboard:readText', () => clipboard.readText())
  ipcMain.handle('clipboard:writeText', (_, text) => {
    clipboard.writeText(String(text ?? ''))
  })

  const win = createWindow()

  // Register all IPC handlers
  registerFileHandlers()
  registerTerminalHandlers(win)
  registerDialogHandlers(win)
  registerMigrationHandlers(win)
  registerExtensionHandlers()
  registerGitHandlers()
  registerFormatHandlers()
  registerLintHandlers()
  registerDebugHandlers(win)
  registerGroqHandlers()
  registerHistoryHandlers()

  updateManager.setMainWindow(win)
  updateManager.start()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// Security: prevent new window creation
app.on('web-contents-created', (_, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
})
