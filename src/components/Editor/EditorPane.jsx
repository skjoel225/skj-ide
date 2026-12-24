import React, { useRef, useEffect, useCallback, useState } from 'react'
import Editor from '@monaco-editor/react'
import { emmetHTML, emmetCSS, emmetJSX } from 'emmet-monaco-es'
import { detectLanguage } from '../../utils/languageDetector'
import { collaborationService } from '../../services/collaborationService'
import { editorService } from '../../services/editorService'
import { commandService } from '../../services/commandService'
import { snippetService } from '../../services/snippetService'
import { DEFAULT_SETTINGS } from '../../services/settingsService'
import BrandMark from '../common/BrandMark'
import './EditorPane.css'

// Monaco's TypeScript worker decides between JS and TS from the model URI
// extension, not from the language id. Models created without a `path` get an
// `inmemory://model/N` URI, so .ts/.tsx files were parsed as JavaScript and
// reported "Type annotations can only be used in TypeScript files".
// Build a real file:// URI so the worker sees the actual extension.
function toMonacoPath(filePath) {
  if (!filePath) return undefined
  const forward = String(filePath).replace(/\\/g, '/')
  return forward.startsWith('/') ? `file://${forward}` : `file:///${forward}`
}

function normalizePath(filePath) {
  return String(filePath || '').replace(/\\/g, '/').toLowerCase()
}

// SKJ IDE Monaco theme
const SKJ_THEME = {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '5c6370', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'c678dd' },
    { token: 'string', foreground: '98c379' },
    { token: 'number', foreground: 'd19a66' },
    { token: 'type', foreground: 'e5c07b' },
    { token: 'class', foreground: 'e5c07b' },
    { token: 'function', foreground: '61afef' },
    { token: 'variable', foreground: 'e06c75' },
    { token: 'operator', foreground: '56b6c2' },
  ],
  colors: {
    'editor.background': '#141420',
    'editor.foreground': '#e8e8f4',
    'editorLineNumber.foreground': '#3c3c5a',
    'editorLineNumber.activeForeground': '#7c6af7',
    'editor.lineHighlightBackground': '#1a1a2e',
    'editor.selectionBackground': '#3d3a6a',
    'editor.inactiveSelectionBackground': '#2d2a5a',
    'editorCursor.foreground': '#7c6af7',
    'editorIndentGuide.background': '#1e1e32',
    'editorIndentGuide.activeBackground': '#3c3c5a',
    'editor.findMatchBackground': '#7c6af750',
    'editor.findMatchHighlightBackground': '#5b8af030',
    'editorBracketMatch.background': '#3d3a6a',
    'editorBracketMatch.border': '#7c6af7',
    'scrollbarSlider.background': '#2a2a4840',
    'scrollbarSlider.hoverBackground': '#3a3a6040',
    'scrollbarSlider.activeBackground': '#4a4a7040',
    'minimap.background': '#111118',
  },
}

// Light counterpart so the editor follows the application theme
const SKJ_LIGHT_THEME = {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '8a8a9a', fontStyle: 'italic' },
    { token: 'keyword', foreground: '8b3fc4' },
    { token: 'string', foreground: '2e7d32' },
    { token: 'number', foreground: 'b35c00' },
    { token: 'type', foreground: '8a6d00' },
    { token: 'class', foreground: '8a6d00' },
    { token: 'function', foreground: '1f5fc4' },
    { token: 'variable', foreground: 'c62828' },
    { token: 'operator', foreground: '00796b' },
  ],
  colors: {
    'editor.background': '#ffffff',
    'editor.foreground': '#1a1a2e',
    'editorLineNumber.foreground': '#9a9ab0',
    'editorLineNumber.activeForeground': '#5c4ad3',
    'editor.lineHighlightBackground': '#f0f0f8',
    'editor.selectionBackground': '#c7c2f0',
    'editor.inactiveSelectionBackground': '#dcd9f5',
    'editorCursor.foreground': '#5c4ad3',
    'editorIndentGuide.background': '#e4e4ec',
    'editorIndentGuide.activeBackground': '#b8b8cc',
    'editor.findMatchBackground': '#5c4ad350',
    'editor.findMatchHighlightBackground': '#3b6bd630',
    'editorBracketMatch.background': '#c7c2f0',
    'editorBracketMatch.border': '#5c4ad3',
    'scrollbarSlider.background': '#00000020',
    'scrollbarSlider.hoverBackground': '#00000030',
    'scrollbarSlider.activeBackground': '#00000040',
    'minimap.background': '#f8f8ff',
  },
}

export default function EditorPane({ activeTab, tabs, onChange, onCursorChange, onSave, theme = 'dark', settings = DEFAULT_SETTINGS, registerGlobal = true, projectRoot = '', breakpoints = {}, onToggleBreakpoint, debugFrame = null }) {
  const editorRef = useRef(null)
  const monacoRef = useRef(null)
  const themeRef = useRef(theme)
  const settingsRef = useRef(settings)

  const activeFile = tabs.find(t => t.path === activeTab)
  const language = activeFile ? detectLanguage(activeFile.path) : 'plaintext'
  const oldDecorationsRef = useRef([])
  const breakpointDecorationsRef = useRef([])
  const remoteCursorsRef = useRef(new Map())
  const activeTabRef = useRef(activeTab)
  const tabsRef = useRef(tabs)
  const toggleBreakpointRef = useRef(onToggleBreakpoint)
  const [monacoReady, setMonacoReady] = useState(false)

  useEffect(() => {
    activeTabRef.current = activeTab
  }, [activeTab])

  useEffect(() => {
    toggleBreakpointRef.current = onToggleBreakpoint
  }, [onToggleBreakpoint])

  useEffect(() => {
    tabsRef.current = tabs
  }, [tabs])

  useEffect(() => {
    settingsRef.current = settings
  }, [settings])

  // Keep Monaco in sync with the active application theme
  useEffect(() => {
    themeRef.current = theme
    if (monacoRef.current) {
      monacoRef.current.editor.setTheme(theme === 'light' ? 'skj-light' : 'skj-dark')
    }
  }, [theme])

  const handleEditorDidMount = useCallback((editor, monaco) => {
    editorRef.current = editor
    monacoRef.current = monaco
    if (registerGlobal) {
      editorService.setEditor(editor, monaco)
      editor.onDidFocusEditorText(() => commandService.setContext({ editorFocus: true }))
      editor.onDidBlurEditorText(() => commandService.setContext({ editorFocus: false }))
    }

    // Define custom themes and apply the active one
    monaco.editor.defineTheme('skj-dark', SKJ_THEME)
    monaco.editor.defineTheme('skj-light', SKJ_LIGHT_THEME)
    monaco.editor.setTheme(themeRef.current === 'light' ? 'skj-light' : 'skj-dark')

    // Initialize Emmet for HTML, CSS, and JSX
    try {
      emmetHTML(monaco, ['html', 'php'])
      emmetCSS(monaco, ['css', 'scss', 'less'])
      emmetJSX(monaco, ['javascript', 'javascriptreact', 'typescript', 'typescriptreact'])
    } catch (err) {
      console.warn("Emmet already initialized or failed:", err)
    }

    // Configure the in-browser TypeScript/JavaScript language service.
    // Monaco has no access to node_modules, so module-resolution diagnostics
    // would otherwise flood the Problems panel with false positives.
    try {
      const ts = monaco.languages.typescript
      if (ts) {
        ts.typescriptDefaults.setCompilerOptions({
          target: ts.ScriptTarget.ESNext,
          module: ts.ModuleKind.ESNext,
          moduleResolution: ts.ModuleResolutionKind.NodeJs,
          jsx: ts.JsxEmit.React,
          allowNonTsExtensions: true,
          allowJs: true,
          esModuleInterop: true,
          skipLibCheck: true,
          noEmit: true,
        })
        const diagnosticOptions = {
          noSemanticValidation: false,
          noSyntaxValidation: false,
          // 2307/2792: cannot find module, 7016: no declaration file,
          // 2688: cannot find type definition file.
          diagnosticCodesToIgnore: [2307, 2792, 7016, 2688],
        }
        ts.typescriptDefaults.setDiagnosticsOptions(diagnosticOptions)
        ts.javascriptDefaults.setDiagnosticsOptions(diagnosticOptions)
      }
    } catch (err) {
      console.warn('TypeScript defaults configuration failed:', err)
    }

    // Register built-in + user snippets as completion providers.
    try {
      snippetService.registerSnippetProviders(monaco)
    } catch (err) {
      console.warn('Snippet provider registration failed:', err)
    }

    // Cursor position listener
    editor.onDidChangeCursorPosition((e) => {
      if (onCursorChange) {
        onCursorChange({
          lineNumber: e.position.lineNumber,
          column: e.position.column,
        })
      }
      if (activeTabRef.current) {
        collaborationService.sendCursorMove(activeTabRef.current, {
          lineNumber: e.position.lineNumber,
          column: e.position.column,
        });
      }
    })

    // Ctrl+S save handler
    editor.addCommand(
      monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS,
      () => { if (onSave) onSave() }
    )

    // Clicking the glyph margin toggles a breakpoint for the current file.
    editor.onMouseDown((event) => {
      if (
        event.target?.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN &&
        event.target.position &&
        activeTabRef.current
      ) {
        toggleBreakpointRef.current?.(activeTabRef.current, event.target.position.lineNumber)
      }
    })

    // Focus editor
    editor.focus()
    setMonacoReady(true)
  }, [onCursorChange, onSave])

  // Collect Monaco diagnostics for the Problems panel (all models).
  useEffect(() => {
    if (!monacoReady || !monacoRef.current) return
    const monaco = monacoRef.current

    const updateMarkers = () => {
      const problems = []
      // Map the model's file URI back to the tab's original casing so the
      // Problems panel can reopen the already-open tab instead of a duplicate.
      const tabPaths = new Map(
        (tabsRef.current || []).map((t) => [normalizePath(t.path), t.path])
      )
      for (const model of monaco.editor.getModels()) {
        const uri = model.uri
        const rawPath = uri.fsPath || uri.path || uri.toString()
        const filePath = tabPaths.get(normalizePath(rawPath)) || rawPath
        const markers = monaco.editor.getModelMarkers({ resource: uri })
        for (const m of markers) {
          if (!m.message) continue
          problems.push({
            path: filePath,
            severity: m.severity,
            message: m.message,
            line: m.startLineNumber,
            column: m.startColumn,
            source: m.source || '',
            code: m.code != null ? String(m.code) : '',
          })
        }
      }
      window.dispatchEvent(new CustomEvent('skj:markers', { detail: problems }))
    }

    const disposable = monaco.editor.onDidChangeMarkers(updateMarkers)
    const timer = setTimeout(updateMarkers, 600)
    return () => {
      clearTimeout(timer)
      disposable.dispose()
    }
  }, [monacoReady])

  // Models are kept alive across editor mounts (keepCurrentModel) so the main
  // and split panes can share one model. Dispose the ones whose tab was closed.
  useEffect(() => {
    const monaco = monacoRef.current
    if (!monaco || !monacoReady) return
    const openPaths = new Set((tabs || []).map((t) => normalizePath(t.path)))
    for (const model of monaco.editor.getModels()) {
      const filePath = model.uri?.fsPath
      if (!filePath) continue
      if (!openPaths.has(normalizePath(filePath))) {
        try {
          model.dispose()
        } catch {
          /* already disposed */
        }
      }
    }
  }, [tabs, monacoReady])

  // Reset decoration ids when the editor is re-created for another file.
  useEffect(() => {
    breakpointDecorationsRef.current = []
  }, [activeFile?.path])

  // Breakpoint dots in the glyph margin + current debug line highlight.
  useEffect(() => {
    const editor = editorRef.current
    const monaco = monacoRef.current
    if (!editor || !monaco || !activeFile || !monacoReady) return

    const filePath = activeFile.path
    let lines = breakpoints[filePath]
    if (!lines) {
      const key = Object.keys(breakpoints).find(
        (candidate) => normalizePath(candidate) === normalizePath(filePath)
      )
      if (key) lines = breakpoints[key]
    }

    const decorations = (lines || []).map((line) => ({
      range: new monaco.Range(line, 1, line, 1),
      options: {
        glyphMarginClassName: 'skj-breakpoint-glyph',
        stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
      },
    }))

    if (
      debugFrame?.line &&
      debugFrame?.filePath &&
      normalizePath(debugFrame.filePath) === normalizePath(filePath)
    ) {
      decorations.push({
        range: new monaco.Range(debugFrame.line, 1, debugFrame.line, 1),
        options: {
          isWholeLine: true,
          className: 'skj-debug-line',
          glyphMarginClassName: 'skj-debug-arrow',
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        },
      })
    }

    breakpointDecorationsRef.current = editor.deltaDecorations(
      breakpointDecorationsRef.current,
      decorations
    )
  }, [breakpoints, activeFile?.path, debugFrame?.line, debugFrame?.filePath, monacoReady])

  // ESLint diagnostics for the active document. ESLint is resolved from the
  // opened project, so this is a no-op when the project has none installed.
  useEffect(() => {
    if (!monacoReady || !activeFile || !window.electronAPI?.lint?.document) return
    const editor = editorRef.current
    const monaco = monacoRef.current
    const model = editor?.getModel()
    if (!model) return

    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const result = await window.electronAPI.lint.document({
          filePath: activeFile.path,
          content: activeFile.content ?? model.getValue(),
          cwd: projectRoot,
        })
        if (cancelled) return
        const markers = (result?.available ? result.messages : []).map((m) => ({
          severity: m.severity,
          message: m.ruleId ? `${m.message} (${m.ruleId})` : m.message,
          startLineNumber: m.line || 1,
          startColumn: m.column || 1,
          endLineNumber: m.endLine || m.line || 1,
          endColumn: m.endColumn || (m.column || 1) + 1,
          source: 'eslint',
        }))
        monaco.editor.setModelMarkers(model, 'eslint', markers)
      } catch {
        // Linting is best-effort; never break editing.
      }
    }, 900)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [activeFile?.path, activeFile?.content, projectRoot, monacoReady])

  // Release the global editor reference when the mounted editor goes away.
  useEffect(() => {
    return () => {
      editorService.clear(editorRef.current)
      commandService.setContext({ editorFocus: false })
    }
  }, [activeFile?.path])

  // Re-focus editor when switching tabs
  useEffect(() => {
    if (editorRef.current) {
      setTimeout(() => editorRef.current?.focus(), 50)
    }
  }, [activeTab])

  // Remote cursors listener
  useEffect(() => {
    const unsub = collaborationService.onChange('cursor-update', (data) => {
      if (!activeTab || data.path !== activeTab) {
        // Cursor is in another file, ignore or remove from this editor
        remoteCursorsRef.current.delete(data.userId);
      } else {
        remoteCursorsRef.current.set(data.userId, data);
      }
      
      // Update decorations
      if (editorRef.current && monacoRef.current) {
        const monaco = monacoRef.current;
        const newDecorations = [];
        const colors = ['#f56565', '#ed8936', '#ecc94b', '#48bb78', '#38b2ac', '#4299e1', '#667eea', '#9f7aea', '#ed64a6'];
        
        let i = 0;
        for (const [userId, cursor] of remoteCursorsRef.current.entries()) {
          const color = colors[i % colors.length];
          const className = `remote-cursor-${userId}`;
          
          // Inject dynamic CSS class if not exists
          if (!document.getElementById(className)) {
            const style = document.createElement('style');
            style.id = className;
            style.innerHTML = `
              .${className} {
                position: absolute;
                height: 1.5em;
                border-left: 2px solid ${color};
                z-index: 10;
                pointer-events: none;
              }
              .${className}::after {
                content: '${cursor.username || 'User'}';
                position: absolute;
                top: -16px;
                left: 0px;
                background-color: ${color};
                color: white;
                font-size: 10px;
                padding: 2px 6px;
                border-radius: 4px 4px 4px 0;
                white-space: nowrap;
                opacity: 0.9;
                pointer-events: none;
              }
            `;
            document.head.appendChild(style);
          }
          
          newDecorations.push({
            range: new monaco.Range(
              cursor.position.lineNumber,
              cursor.position.column,
              cursor.position.lineNumber,
              cursor.position.column
            ),
            options: {
              beforeContentClassName: className,
              stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges
            }
          });
          i++;
        }
        
        oldDecorationsRef.current = editorRef.current.deltaDecorations(
          oldDecorationsRef.current,
          newDecorations
        );
      }
    });

    return () => {
      unsub();
    };
  }, [activeTab]);

  if (!activeFile) {
    return (
      <div className="editor-welcome">
        <div className="editor-welcome-content">
          <div className="editor-welcome-logo">
            <BrandMark size={52} />
          </div>
          <h1 className="editor-welcome-title">SKJ IDE</h1>
          <p className="editor-welcome-sub">
            {projectRoot ? 'Select a file in the Explorer to start editing' : 'Open a folder to get started'}
          </p>
          <div className="editor-welcome-hints">
            <div className="hint-item"><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>P</kbd> Command Palette</div>
            <div className="hint-item"><kbd>Ctrl</kbd><kbd>P</kbd> Quick Open</div>
            <div className="hint-item"><kbd>Ctrl</kbd><kbd>S</kbd> Save</div>
            <div className="hint-item"><kbd>Ctrl</kbd><kbd>`</kbd> Terminal</div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="editor-pane">
      <Editor
        key={activeFile.path}
        value={activeFile.content ?? ''}
        language={language}
        path={toMonacoPath(activeFile.path)}
        keepCurrentModel
        theme={theme === 'light' ? 'skj-light' : 'skj-dark'}
        onChange={(val) => onChange(activeFile.path, val ?? '')}
        onMount={handleEditorDidMount}
        options={{
          fontSize: settings.fontSize ?? DEFAULT_SETTINGS.fontSize,
          fontFamily: "'JetBrains Mono', 'Cascadia Code', 'Fira Code', monospace",
          fontLigatures: true,
          lineNumbers: 'on',
          glyphMargin: true,
          minimap: { enabled: settings.minimap !== false, scale: 1 },
          scrollBeyondLastLine: false,
          wordWrap: settings.wordWrap ?? 'off',
          automaticLayout: true,
          bracketPairColorization: { enabled: true },
          guides: { bracketPairs: true, indentation: true },
          suggest: { enabled: true },
          quickSuggestions: true,
          tabSize: settings.tabSize ?? 2,
          insertSpaces: true,
          formatOnPaste: settings.formatOnPaste !== false,
          renderWhitespace: settings.renderWhitespace ?? 'selection',
          cursorBlinking: 'smooth',
          cursorSmoothCaretAnimation: 'on',
          smoothScrolling: true,
          padding: { top: 12, bottom: 12 },
          renderLineHighlight: 'all',
          matchBrackets: 'always',
          folding: true,
          foldingHighlight: true,
          breadcrumbs: { enabled: true, showIcons: true },
          links: true,
          mouseWheelZoom: true,
        }}
        loading={
          <div className="editor-loading">
            <div className="editor-loading-spinner" />
            Loading...
          </div>
        }
      />
    </div>
  )
}
