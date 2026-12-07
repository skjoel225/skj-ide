const { ipcMain } = require('electron')
const path = require('path')
const fs = require('fs')
const { NodeDebugger } = require('../debug/nodeDebugger')

// Strip // and /* */ comments plus trailing commas from JSONC without
// touching string literals.
function stripJsonc(text) {
  let out = ''
  let inString = false
  let inLineComment = false
  let inBlockComment = false
  let escaped = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const next = text[i + 1]
    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false
        out += ch
      }
      continue
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false
        i++
      }
      continue
    }
    if (inString) {
      out += ch
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      out += ch
      continue
    }
    if (ch === '/' && next === '/') {
      inLineComment = true
      i++
      continue
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true
      i++
      continue
    }
    out += ch
  }
  // Remove trailing commas before } or ].
  return out.replace(/,\s*([}\]])/g, '$1')
}

function expand(value, workspaceFolder) {
  if (typeof value === 'string') {
    return value
      .replace(/\$\{workspaceFolder\}/g, workspaceFolder)
      .replace(/\$\{workspaceRoot\}/g, workspaceFolder)
  }
  if (Array.isArray(value)) return value.map((v) => expand(v, workspaceFolder))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) out[k] = expand(v, workspaceFolder)
    return out
  }
  return value
}

function readLaunchConfigs(cwd) {
  const file = path.join(cwd || process.cwd(), '.vscode', 'launch.json')
  if (!fs.existsSync(file)) {
    return { configurations: [], launchJsonPath: file, exists: false }
  }
  try {
    const raw = fs.readFileSync(file, 'utf8')
    const json = JSON.parse(stripJsonc(raw))
    const workspaceFolder = cwd || process.cwd()
    const configurations = (json.configurations || [])
      .filter((c) => c && typeof c === 'object')
      .map((config, index) => {
        const expanded = expand(config, workspaceFolder)
        // Resolve a relative program against the workspace folder.
        if (expanded.program && !path.isAbsolute(expanded.program)) {
          expanded.program = path.resolve(workspaceFolder, expanded.program)
        }
        if (expanded.cwd && !path.isAbsolute(expanded.cwd)) {
          expanded.cwd = path.resolve(workspaceFolder, expanded.cwd)
        }
        return { ...expanded, name: expanded.name || `Configuration ${index + 1}` }
      })
    return { configurations, launchJsonPath: file, exists: true }
  } catch (err) {
    return { configurations: [], launchJsonPath: file, exists: true, error: err.message }
  }
}

function registerDebugHandlers(win) {
  const emit = (event) => {
    if (win && !win.isDestroyed()) win.webContents.send('debug:event', event)
  }
  const debuggerSession = new NodeDebugger(emit)

  ipcMain.handle('debug:getConfigs', async (_, cwd) => {
    try {
      return { success: true, ...readLaunchConfigs(cwd) }
    } catch (err) {
      return { success: false, error: err.message, configurations: [] }
    }
  })

  ipcMain.handle('debug:start', async (_, payload = {}) => {
    try {
      let config = payload.config
      if (!config && payload.name) {
        const { configurations } = readLaunchConfigs(payload.cwd)
        config = configurations.find((c) => c.name === payload.name)
      }
      if (!config) throw new Error('Launch configuration not found.')
      const result = await debuggerSession.launch({
        ...config,
        cwd: config.cwd || payload.cwd,
      })
      return { success: true, ...result }
    } catch (err) {
      emit({ type: 'terminated', error: err.message })
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('debug:attach', async (_, payload = {}) => {
    try {
      const result = await debuggerSession.attach(payload)
      return { success: true, ...result }
    } catch (err) {
      emit({ type: 'terminated', error: err.message })
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('debug:setBreakpoints', async (_, filePath, lines) => {
    try {
      return await debuggerSession.setBreakpoints(filePath, lines)
    } catch (err) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('debug:resume', () => debuggerSession.resume())
  ipcMain.handle('debug:pause', () => debuggerSession.pause())
  ipcMain.handle('debug:stepOver', () => debuggerSession.stepOver())
  ipcMain.handle('debug:stepInto', () => debuggerSession.stepInto())
  ipcMain.handle('debug:stepOut', () => debuggerSession.stepOut())
  ipcMain.handle('debug:properties', (_, objectId) => debuggerSession.getProperties(objectId))
  ipcMain.handle('debug:evaluate', (_, expression, callFrameId) =>
    debuggerSession.evaluate(expression, callFrameId)
  )
  ipcMain.handle('debug:stop', () => debuggerSession.disconnect(true))
}

module.exports = { registerDebugHandlers }
