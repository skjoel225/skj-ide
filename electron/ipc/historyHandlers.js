const { ipcMain, app } = require('electron')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const MAX_SNAPSHOTS = 15
const MAX_CONTENT_SIZE = 300000

function historyDir() {
  return path.join(app.getPath('userData'), 'local-history')
}

function historyFile(filePath) {
  const key = crypto.createHash('sha1').update(String(filePath)).digest('hex')
  return path.join(historyDir(), `${key}.json`)
}

function loadSnapshots(filePath) {
  try {
    const data = JSON.parse(fs.readFileSync(historyFile(filePath), 'utf8'))
    return {
      filePath,
      snapshots: Array.isArray(data.snapshots) ? data.snapshots : [],
    }
  } catch {
    return { filePath, snapshots: [] }
  }
}

function saveSnapshots(filePath, snapshots) {
  try {
    fs.mkdirSync(historyDir(), { recursive: true })
    fs.writeFileSync(
      historyFile(filePath),
      JSON.stringify({ filePath, snapshots }, null, 2),
      'utf8'
    )
    return true
  } catch {
    return false
  }
}

function registerHistoryHandlers() {
  ipcMain.handle('history:record', (_, filePath, content) => {
    try {
      if (!filePath || typeof content !== 'string') return { success: false }
      if (content.length > MAX_CONTENT_SIZE) return { success: true, skipped: true }
      const data = loadSnapshots(filePath)
      const last = data.snapshots[data.snapshots.length - 1]
      if (last && last.content === content) return { success: true, skipped: true }
      data.snapshots.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        time: Date.now(),
        size: content.length,
        content,
      })
      while (data.snapshots.length > MAX_SNAPSHOTS) data.snapshots.shift()
      saveSnapshots(filePath, data.snapshots)
      return { success: true }
    } catch (err) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('history:list', (_, filePath) => {
    try {
      if (!filePath) return { success: true, snapshots: [] }
      const data = loadSnapshots(filePath)
      const snapshots = data.snapshots
        .slice()
        .reverse()
        .map(({ id, time, size }) => ({ id, time, size }))
      return { success: true, snapshots }
    } catch (err) {
      return { success: false, error: err.message, snapshots: [] }
    }
  })

  ipcMain.handle('history:read', (_, filePath, id) => {
    try {
      const data = loadSnapshots(filePath)
      const snap = data.snapshots.find((s) => s.id === id)
      if (!snap) return { success: false, error: 'Instantané introuvable.' }
      return { success: true, content: snap.content, time: snap.time, size: snap.size }
    } catch (err) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('history:clear', (_, filePath) => {
    try {
      if (filePath) {
        try { fs.unlinkSync(historyFile(filePath)) } catch { /* ignore */ }
      }
      return { success: true }
    } catch (err) {
      return { success: false, error: err.message }
    }
  })
}

module.exports = { registerHistoryHandlers }
