const { ipcMain } = require('electron')
const pty = require('node-pty')
const os = require('os')
const fs = require('fs')

// Active terminal sessions: id → { pty, win }
const sessions = new Map()

// Known shell profiles. `available` is resolved lazily so a missing shell
// simply does not show up in the terminal profile picker.
const PROFILES = [
  {
    id: 'powershell',
    label: 'PowerShell',
    shell: 'powershell.exe',
    args: [],
    check: () => true,
  },
  {
    id: 'cmd',
    label: 'Command Prompt',
    shell: 'cmd.exe',
    args: [],
    check: () => true,
  },
  {
    id: 'pwsh',
    label: 'PowerShell 7',
    shell: 'pwsh.exe',
    args: [],
    check: () => which('pwsh.exe'),
  },
  {
    id: 'gitbash',
    label: 'Git Bash',
    shell: 'bash.exe',
    args: ['-i'],
    check: () =>
      which('bash.exe') ||
      fs.existsSync('C:\\Program Files\\Git\\bin\\bash.exe'),
    resolve: () =>
      which('bash.exe') || 'C:\\Program Files\\Git\\bin\\bash.exe',
  },
  {
    id: 'wsl',
    label: 'WSL',
    shell: 'wsl.exe',
    args: [],
    check: () => which('wsl.exe'),
  },
]

function which(exe) {
  try {
    const out = require('child_process').execSync(`where ${exe}`, {
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
    })
    return out.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || null
  } catch {
    return null
  }
}

function listProfiles() {
  const platformProfiles =
    process.platform === 'win32'
      ? PROFILES
      : [
          {
            id: 'default',
            label: process.env.SHELL || 'Shell',
            shell: process.env.SHELL || '/bin/bash',
            args: [],
            check: () => true,
          },
        ]
  return platformProfiles
    .filter((p) => {
      try {
        return p.check()
      } catch {
        return false
      }
    })
    .map((p) => ({ id: p.id, label: p.label, shell: p.shell, args: p.args }))
}

function resolveShell(profileId) {
  if (process.platform !== 'win32') {
    return { shell: process.env.SHELL || '/bin/bash', args: [] }
  }
  const profile = PROFILES.find((p) => p.id === profileId)
  if (profile) {
    try {
      if (profile.check()) {
        return {
          shell: profile.resolve ? profile.resolve() : profile.shell,
          args: profile.args || [],
        }
      }
    } catch {
      // Fall through to the default shell.
    }
  }
  // Default: PowerShell, fallback to cmd.
  return { shell: 'powershell.exe', args: [] }
}

function registerTerminalHandlers(win) {

  // ─── List available shell profiles ────────────────────────────
  ipcMain.handle('terminal:profiles', async () => listProfiles())

  // ─── Create terminal session ──────────────────────────────────
  ipcMain.handle('terminal:create', async (_, id, cwd, profileId) => {
    try {
      if (sessions.has(id)) {
        sessions.get(id).ptyProcess.kill()
        sessions.delete(id)
      }

      const { shell, args } = resolveShell(profileId)
      const workDir = cwd && require('fs').existsSync(cwd) ? cwd : os.homedir()

      const ptyProcess = pty.spawn(shell, args, {
        name: 'xterm-color',
        cols: 120,
        rows: 30,
        cwd: workDir,
        env: {
          ...process.env,
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor',
        },
        useConpty: true
      })

      ptyProcess.onData((data) => {
        if (!win.isDestroyed()) {
          win.webContents.send('terminal:data', id, data)
        }
      })

      ptyProcess.onExit(({ exitCode }) => {
        // A previous PTY may still exit after a new session was created with
        // the same id (React StrictMode remount, cwd change, restart...).
        // Only clean up / notify if this PTY is still the active one.
        const current = sessions.get(id)
        if (!current || current.ptyProcess !== ptyProcess) return

        sessions.delete(id)
        if (!win.isDestroyed()) {
          win.webContents.send('terminal:exit', id, exitCode)
        }
      })

      sessions.set(id, { ptyProcess })
      return { success: true, shell }
    } catch (err) {
      throw new Error(`Cannot create terminal: ${err.message}`)
    }
  })

  // ─── Send input to terminal ───────────────────────────────────
  ipcMain.on('terminal:input', (_, id, data) => {
    const session = sessions.get(id)
    if (session) {
      session.ptyProcess.write(data)
    }
  })

  // ─── Resize terminal ──────────────────────────────────────────
  ipcMain.handle('terminal:resize', async (_, id, cols, rows) => {
    const session = sessions.get(id)
    if (session) {
      try {
        session.ptyProcess.resize(Math.max(cols, 10), Math.max(rows, 3))
      } catch (err) {
        // Ignore resize errors (can happen during startup)
      }
    }
    return { success: true }
  })

  // ─── Kill terminal session ────────────────────────────────────
  ipcMain.handle('terminal:kill', async (_, id) => {
    const session = sessions.get(id)
    if (session) {
      try {
        session.ptyProcess.kill()
      } catch {
        // Already dead
      }
      sessions.delete(id)
    }
    return { success: true }
  })
}

// Clean up all terminals on app exit
process.on('exit', () => {
  sessions.forEach(({ ptyProcess }) => {
    try { ptyProcess.kill() } catch {}
  })
})

module.exports = { registerTerminalHandlers }
