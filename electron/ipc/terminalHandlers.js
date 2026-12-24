const { ipcMain } = require('electron')
const pty = require('node-pty')
const os = require('os')
const fs = require('fs')
const path = require('path')

// Location of the SKJ Code project during development. Can be overridden with
// SKJCODE_ROOT (source checkout) or SKJCODE_BIN (compiled executable).
const SKJCODE_DEFAULT_ROOT = 'E:\\projet app\\SKJcode'

// Resolve how to launch SKJ Code:
//   1. SKJCODE_BIN env var (explicit executable)
//   2. binary bundled with the packaged app (resources/skjcode/skjcode.exe)
//   3. dev fallback: run from source with Bun
function resolveSkjCodeCommand() {
  const envBin = process.env.SKJCODE_BIN
  if (envBin && fs.existsSync(envBin)) {
    return { shell: envBin, args: [] }
  }

  const exeName = process.platform === 'win32' ? 'skjcode.exe' : 'skjcode'
  const resources = process.resourcesPath || ''
  const bundled = [
    resources && path.join(resources, 'skjcode', exeName),
    path.join(__dirname, '..', '..', 'resources', 'skjcode', exeName),
  ].filter(Boolean)
  for (const candidate of bundled) {
    if (fs.existsSync(candidate)) return { shell: candidate, args: [] }
  }

  const root = process.env.SKJCODE_ROOT || SKJCODE_DEFAULT_ROOT
  const cliDir = path.join(root, 'packages', 'cli')
  const entry = path.join(cliDir, 'src', 'index.ts')
  if (fs.existsSync(entry)) {
    const bunName = process.platform === 'win32' ? 'bun.exe' : 'bun'
    const bun =
      process.env.SKJCODE_BUN ||
      which(bunName) ||
      path.join(os.homedir(), '.bun', 'bin', bunName)
    if (fs.existsSync(bun)) {
      return {
        shell: bun,
        args: ['run', '--cwd', cliDir, 'src/index.ts'],
        cwd: root,
      }
    }
  }
  return null
}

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
  const profiles = [
    {
      id: 'skjcode',
      label: 'SKJ Code',
      shell: 'skjcode',
      args: [],
      check: () => !!resolveSkjCodeCommand(),
    },
    ...platformProfiles,
  ]
  return profiles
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
  if (profileId === 'skjcode') {
    const command = resolveSkjCodeCommand()
    if (!command) {
      throw new Error(
        'SKJ Code est introuvable. Installez le binaire SKJ Code ou définissez SKJCODE_ROOT / SKJCODE_BIN.'
      )
    }
    return command
  }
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

      const resolved = resolveShell(profileId)
      const { shell, args } = resolved
      const workDir = cwd && require('fs').existsSync(cwd) ? cwd : os.homedir()
      // SKJ Code takes the project directory as its positional argument.
      // --standalone gives the panel its own private server (no shared
      // background service to race with other windows).
      const spawnArgs =
        profileId === 'skjcode'
          ? [...args, '--standalone', workDir]
          : args
      const spawnCwd = resolved.cwd || workDir

      const ptyProcess = pty.spawn(shell, spawnArgs, {
        name: 'xterm-color',
        cols: 120,
        rows: 30,
        cwd: spawnCwd,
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

      sessions.set(id, { ptyProcess, cols: 120, rows: 30 })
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
      const nextCols = Math.max(cols, 10)
      const nextRows = Math.max(rows, 3)
      // Skip no-op resizes: shells like PowerShell repaint their whole buffer
      // when resized, which would re-emit old output (e.g. already explained errors).
      if (session.cols === nextCols && session.rows === nextRows) {
        return { success: true }
      }
      try {
        session.ptyProcess.resize(nextCols, nextRows)
        session.cols = nextCols
        session.rows = nextRows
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
