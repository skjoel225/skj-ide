/**
 * Holds a reference to the currently mounted Monaco editor so global commands
 * (command palette, keybindings) can drive editor actions.
 */
class EditorService {
  constructor() {
    this.editor = null
    this.monaco = null
  }

  setEditor(editor, monaco) {
    this.editor = editor
    this.monaco = monaco
  }

  clear(editor) {
    // Only clear if the disposed editor is still the active one.
    if (!editor || this.editor === editor) {
      this.editor = null
      this.monaco = null
    }
  }

  getEditor() {
    return this.editor
  }

  getMonaco() {
    return this.monaco
  }

  runAction(actionId) {
    if (!this.editor) return false
    const action = this.editor.getAction(actionId)
    if (!action) return false
    try {
      action.run()
      return true
    } catch (err) {
      console.warn(`Editor action "${actionId}" failed:`, err)
      return false
    }
  }

  revealLine(lineNumber, column = 1) {
    if (!this.editor) return false
    const line = Math.max(1, Number(lineNumber) || 1)
    this.editor.revealLineInCenter(line)
    this.editor.setPosition({ lineNumber: line, column: Math.max(1, column) })
    this.editor.focus()
    return true
  }

  getSelectionText() {
    if (!this.editor) return ''
    const selection = this.editor.getSelection()
    if (!selection) return ''
    return this.editor.getModel()?.getValueInRange(selection) || ''
  }

  getActiveFilePath() {
    const model = this.editor?.getModel()
    if (!model) return ''
    return model.uri?.fsPath || model.uri?.path || ''
  }

  /**
   * Replace the active model content as a single undoable edit.
   */
  setContent(text) {
    const editor = this.editor
    const model = editor?.getModel()
    if (!model || typeof text !== 'string') return false
    if (model.getValue() === text) return true
    editor.pushUndoStop()
    editor.executeEdits('format', [
      { range: model.getFullModelRange(), text, forceMoveMarkers: true },
    ])
    editor.pushUndoStop()
    return true
  }

  /**
   * Format the active document with Prettier (main process).
   * Falls back to Monaco's built-in formatter when Prettier has no parser.
   */
  async formatDocument(language) {
    const editor = this.editor
    if (!editor) return { success: false, error: 'No active editor.' }
    const model = editor.getModel()
    if (!model) return { success: false, error: 'No active document.' }

    const filePath = this.getActiveFilePath()
    const content = model.getValue()

    if (window.electronAPI?.format?.document) {
      const result = await window.electronAPI.format.document({ content, filePath, language })
      if (result?.success) {
        if (result.content === content) return { success: true, unchanged: true }
        editor.pushUndoStop()
        editor.executeEdits('prettier', [
          {
            range: model.getFullModelRange(),
            text: result.content,
            forceMoveMarkers: true,
          },
        ])
        editor.pushUndoStop()
        return { success: true }
      }
      // No parser: let Monaco try its own language service.
      if (this.runAction('editor.action.formatDocument')) {
        return { success: true, fallback: true }
      }
      return { success: false, error: result?.error || 'Formatting failed.' }
    }

    if (this.runAction('editor.action.formatDocument')) return { success: true, fallback: true }
    return { success: false, error: 'No formatter available.' }
  }
}

export const editorService = new EditorService()
