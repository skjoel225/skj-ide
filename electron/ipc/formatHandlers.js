const { ipcMain } = require('electron')
const { formatDocument, resolveParser, getSupportedExtensions } = require('../format/formatterService')

function registerFormatHandlers() {
  ipcMain.handle('format:document', async (_, payload) => {
    try {
      return await formatDocument(payload || {})
    } catch (err) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('format:canFormat', async (_, filePath, language) => {
    return !!resolveParser(filePath, language)
  })

  ipcMain.handle('format:supportedExtensions', async () => {
    return getSupportedExtensions()
  })
}

module.exports = { registerFormatHandlers }
