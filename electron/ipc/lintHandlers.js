const { ipcMain } = require('electron')
const { lintDocument } = require('../lint/eslintService')

function registerLintHandlers() {
  ipcMain.handle('lint:document', async (_, payload) => {
    try {
      return await lintDocument(payload || {})
    } catch (err) {
      return { available: false, messages: [], error: err.message }
    }
  })
}

module.exports = { registerLintHandlers }
