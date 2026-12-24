import React, { useRef, useEffect, useCallback, useState, useMemo } from 'react'
import Editor from '@monaco-editor/react'
import ReactMarkdown from 'react-markdown'
import { emmetHTML, emmetCSS, emmetJSX } from 'emmet-monaco-es'
import { detectLanguage } from '../../utils/languageDetector'
import { collaborationService } from '../../services/collaborationService'
import { editorService } from '../../services/editorService'
import { commandService } from '../../services/commandService'
import { snippetService } from '../../services/snippetService'
import { DEFAULT_SETTINGS } from '../../services/settingsService'
import BrandMark from '../common/BrandMark'
import Icon from '../common/Icon'
import { extractSymbols } from '../../utils/symbolParser'
import { toastService } from '../../services/toastService'
import './EditorPane.css'

function formatBlameDate(ms) {
  if (!ms) return ''
  const diff = Date.now() - ms
  const day = 86400000
  if (diff < 3600000) return `il y a ${Math.max(1, Math.round(diff / 60000))} min`
  if (diff < day) return `il y a ${Math.round(diff / 3600000)} h`
  if (diff < day * 30) return `il y a ${Math.round(diff / day)} j`
  try {
    return new Date(ms).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })
  } catch {
    return ''
  }
}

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
    'editor.background': '#13161d',
    'editor.foreground': '#dfe4ec',
    'editorLineNumber.foreground': '#3c4654',
    'editorLineNumber.activeForeground': '#6ea8ff',
    'editor.lineHighlightBackground': '#1b202a',
    'editor.selectionBackground': '#2b4a7a',
    'editor.inactiveSelectionBackground': '#22344f',
    'editorCursor.foreground': '#4d8df0',
    'editorIndentGuide.background': '#1e2530',
    'editorIndentGuide.activeBackground': '#3a4658',
    'editor.findMatchBackground': '#4d8df066',
    'editor.findMatchHighlightBackground': '#4d8df033',
    'editorBracketMatch.background': '#2b3442',
    'editorBracketMatch.border': '#4d8df0',
    'scrollbarSlider.background': '#ffffff14',
    'scrollbarSlider.hoverBackground': '#ffffff22',
    'scrollbarSlider.activeBackground': '#ffffff30',
    'minimap.background': '#101319',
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

// Thème Synthwave pour l'éditeur (aligné sur le thème d'interface)
const SKJ_SYNTHWAVE_THEME = {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6c7ab0', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'ff2a6d' },
    { token: 'string', foreground: '05d9e8' },
    { token: 'number', foreground: 'f9c74f' },
    { token: 'type', foreground: 'f9e79f' },
    { token: 'class', foreground: 'f9e79f' },
    { token: 'function', foreground: '8be9fd' },
    { token: 'variable', foreground: 'd1f7ff' },
    { token: 'operator', foreground: 'ff7eb6' },
  ],
  colors: {
    'editor.background': '#0a0a3a',
    'editor.foreground': '#d1f7ff',
    'editorLineNumber.foreground': '#3b4a8a',
    'editorLineNumber.activeForeground': '#05d9e8',
    'editor.lineHighlightBackground': '#10104a',
    'editor.selectionBackground': '#ff2a6d55',
    'editor.inactiveSelectionBackground': '#ff2a6d33',
    'editorCursor.foreground': '#ff2a6d',
    'editorIndentGuide.background': '#1a1a5a',
    'editorIndentGuide.activeBackground': '#ff2a6d66',
    'editor.findMatchBackground': '#05d9e855',
    'editor.findMatchHighlightBackground': '#05d9e833',
    'editorBracketMatch.background': '#1c1c6a',
    'editorBracketMatch.border': '#05d9e8',
    'scrollbarSlider.background': '#ff2a6d33',
    'scrollbarSlider.hoverBackground': '#ff2a6d55',
    'scrollbarSlider.activeBackground': '#05d9e855',
    'minimap.background': '#050a30',
  },
}

function monacoThemeFor(theme) {
  if (theme === 'light') return 'skj-light'
  if (theme === 'synthwave') return 'skj-synthwave'
  return 'skj-dark'
}

const MD_COMPONENTS = {
  a: ({ node, href, children, ...props }) => (
    <a
      {...props}
      href={href}
      onClick={(e) => {
        e.preventDefault()
        if (href) {
          try {
            window.electronAPI?.shell?.openExternal?.(href)
          } catch {
            // Ignore.
          }
        }
      }}
    >
      {children}
    </a>
  ),
}

const KIND_LABELS = {
  function: 'ƒ',
  method: 'ƒ',
  class: 'C',
  type: 'T',
  style: '#',
  tag: '<>',
  key: '{',
  heading: 'H',
}

function buildBreadcrumbs(filePath, projectRoot) {
  if (!filePath) return []
  const norm = (s) => String(s || '').replace(/\\/g, '/').replace(/\/+$/, '')
  const fp = norm(filePath)
  const root = norm(projectRoot)
  let rel = fp
  if (root && fp.toLowerCase().startsWith(root.toLowerCase() + '/')) {
    rel = fp.slice(root.length + 1)
  }
  return rel.split('/').filter(Boolean)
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
  const remoteWidgetsRef = useRef(new Map())
  const pushCursorRef = useRef(null)
  const activeTabRef = useRef(activeTab)
  const tabsRef = useRef(tabs)
  const toggleBreakpointRef = useRef(onToggleBreakpoint)
  const [monacoReady, setMonacoReady] = useState(false)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [blameEnabled, setBlameEnabled] = useState(false)
  const blameDecorationsRef = useRef([])

  const fileExt = activeFile ? String(activeFile.path).split('.').pop().toLowerCase() : ''
  const isMarkdownFile = ['md', 'markdown', 'mdx'].includes(fileExt)
  const isHtmlFile = ['html', 'htm'].includes(fileExt)
  const canPreview = isMarkdownFile || isHtmlFile

  // Ferme les panneaux annexes quand on change de fichier.
  useEffect(() => {
    setOutlineOpen(false)
    setPreviewOpen(false)
  }, [activeTab])

  // Commandes / événements pour basculer le plan ou l'aperçu.
  useEffect(() => {
    const onToggleOutline = () => setOutlineOpen((v) => !v)
    const onTogglePreview = () => setPreviewOpen((v) => !v)
    window.addEventListener('skj:toggle-outline', onToggleOutline)
    window.addEventListener('skj:toggle-preview', onTogglePreview)
    return () => {
      window.removeEventListener('skj:toggle-outline', onToggleOutline)
      window.removeEventListener('skj:toggle-preview', onTogglePreview)
    }
  }, [])

  const symbols = useMemo(
    () => (activeFile ? extractSymbols(activeFile.content || '', activeFile.path) : []),
    [activeFile?.path, activeFile?.content]
  )
  const breadcrumbs = useMemo(
    () => buildBreadcrumbs(activeFile?.path, projectRoot),
    [activeFile?.path, projectRoot]
  )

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
      monacoRef.current.editor.setTheme(monacoThemeFor(theme))
    }
  }, [theme])

  const handleEditorDidMount = useCallback((editor, monaco) => {
    editorRef.current = editor
    monacoRef.current = monaco
    remoteWidgetsRef.current.clear()
    oldDecorationsRef.current = []
    if (registerGlobal) {
      editorService.setEditor(editor, monaco)
      editor.onDidFocusEditorText(() => commandService.setContext({ editorFocus: true }))
      editor.onDidBlurEditorText(() => commandService.setContext({ editorFocus: false }))
    }

    // Define custom themes and apply the active one
    monaco.editor.defineTheme('skj-dark', SKJ_THEME)
    monaco.editor.defineTheme('skj-light', SKJ_LIGHT_THEME)
    monaco.editor.defineTheme('skj-synthwave', SKJ_SYNTHWAVE_THEME)
    monaco.editor.setTheme(monacoThemeFor(themeRef.current))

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

    // Envoi (throttlé) de la position + sélection aux collaborateurs.
    let cursorSendTimer = null
    const pushCursor = () => {
      if (!activeTabRef.current) return
      try {
        const position = editor.getPosition()
        const selection = editor.getSelection()
        if (!position) return
        collaborationService.sendCursorMove(
          activeTabRef.current,
          { lineNumber: position.lineNumber, column: position.column },
          selection
            ? {
                startLineNumber: selection.startLineNumber,
                startColumn: selection.startColumn,
                endLineNumber: selection.endLineNumber,
                endColumn: selection.endColumn,
              }
            : null
        )
      } catch {
        // Ignore.
      }
    }
    const scheduleCursorPush = (delay = 70) => {
      if (cursorSendTimer) clearTimeout(cursorSendTimer)
      cursorSendTimer = setTimeout(pushCursor, delay)
    }
    pushCursorRef.current = pushCursor
    // Envoie immédiatement la position à l'ouverture du fichier / l'arrivée
    // dans une session pour que les autres voient le curseur sans attendre
    // un mouvement de souris.
    setTimeout(pushCursor, 450)

    // Cursor position listener
    editor.onDidChangeCursorPosition((e) => {
      if (onCursorChange) {
        onCursorChange({
          lineNumber: e.position.lineNumber,
          column: e.position.column,
        })
      }
      scheduleCursorPush(50)
    })
    editor.onDidChangeCursorSelection(() => {
      scheduleCursorPush(90)
    })
    // Affiche immédiatement les curseurs déjà connus des collaborateurs.
    setTimeout(() => applyRemoteCursorsRef.current?.(), 80)

    // Ctrl+S save handler
    editor.addCommand(
      monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS,
      () => { if (onSave) onSave() }
    )

    // Actions IA sur une sélection (menu contextuel de l'éditeur).
    const runSelectionAction = (mode, ed) => {
      const model = ed.getModel()
      const selection = ed.getSelection()
      if (!model || !selection) return
      const text = model.getValueInRange(selection)
      if (!text.trim()) return
      const filePath = activeTabRef.current || 'fichier actif'
      const startLine = selection.startLineNumber
      const endLine = selection.endLineNumber
      const snippet = text
        .replace(/```/g, "'''")
        .replace(/\s*\n\s*/g, ' ⏎ ')
        .trim()
        .slice(0, 1800)
      const prompts = {
        explain: `Explique ce code (${filePath}, lignes ${startLine} à ${endLine}) : ${snippet}`,
        refactor: `Refactorise ce code (${filePath}, lignes ${startLine} à ${endLine}) sans changer son comportement, puis montre le résultat : ${snippet}`,
        tests: `Génère des tests unitaires pour ce code (${filePath}, lignes ${startLine} à ${endLine}) : ${snippet}`,
        send: `Contexte du fichier ${filePath} (lignes ${startLine} à ${endLine}) : ${snippet}`,
      }
      window.dispatchEvent(new CustomEvent('skj:send-to-skjcode', { detail: { text: prompts[mode] } }))
    }
    const aiGroup = '1_skj_ai'
    editor.addAction({
      id: 'skj.ai.explainSelection',
      label: 'Expliquer avec SKJ Code',
      contextMenuGroupId: aiGroup,
      contextMenuOrder: 1,
      precondition: 'editorHasSelection',
      run: (ed) => runSelectionAction('explain', ed),
    })
    editor.addAction({
      id: 'skj.ai.refactorSelection',
      label: 'Refactorer avec SKJ Code',
      contextMenuGroupId: aiGroup,
      contextMenuOrder: 2,
      precondition: 'editorHasSelection',
      run: (ed) => runSelectionAction('refactor', ed),
    })
    editor.addAction({
      id: 'skj.ai.testsSelection',
      label: 'Générer des tests avec SKJ Code',
      contextMenuGroupId: aiGroup,
      contextMenuOrder: 3,
      precondition: 'editorHasSelection',
      run: (ed) => runSelectionAction('tests', ed),
    })
    editor.addAction({
      id: 'skj.ai.sendSelection',
      label: 'Envoyer à SKJ Code',
      contextMenuGroupId: aiGroup,
      contextMenuOrder: 4,
      precondition: 'editorHasSelection',
      run: (ed) => runSelectionAction('send', ed),
    })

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

  // ─── Blame Git inline (auteur · date · hash en fin de ligne) ────────
  useEffect(() => {
    const clearBlame = () => {
      const editor = editorRef.current
      if (editor) {
        try {
          blameDecorationsRef.current = editor.deltaDecorations(blameDecorationsRef.current, [])
        } catch {
          // Ignore.
        }
      }
      const styleEl = document.getElementById('skj-blame-styles')
      if (styleEl) styleEl.textContent = ''
    }
    if (!blameEnabled || !activeFile || !projectRoot || !monacoReady) {
      clearBlame()
      return undefined
    }
    if (String(activeFile.path).startsWith('compare:') || String(activeFile.path).startsWith('extension:')) {
      clearBlame()
      return undefined
    }
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const res = await window.electronAPI?.git?.blame?.(projectRoot, activeFile.path)
        if (cancelled) return
        if (!res || !res.success) {
          toastService.info('Blame Git', (res && res.error) || 'Blame indisponible pour ce fichier.')
          clearBlame()
          return
        }
        const editor = editorRef.current
        const monaco = monacoRef.current
        if (!editor || !monaco) return
        let styleEl = document.getElementById('skj-blame-styles')
        if (!styleEl) {
          styleEl = document.createElement('style')
          styleEl.id = 'skj-blame-styles'
          document.head.appendChild(styleEl)
        }
        const cssRules = []
        const decorations = (res.lines || []).map((entry) => {
          const safeId = String(`${entry.line}-${entry.author}-${entry.hash}`)
            .replace(/[^a-zA-Z0-9]/g, '')
            .slice(0, 40)
          const cls = `skj-blame-line-${safeId}`
          const text = `  ${entry.author} · ${formatBlameDate(entry.time)} · ${entry.hash}`.replace(/["\\\n\r]/g, '')
          cssRules.push(
            `.${cls}::before { content: "${text}"; color: var(--text-muted); font-style: italic; font-size: 11px; opacity: 0.8; margin-left: 18px; white-space: nowrap; pointer-events: none; }`
          )
          return {
            range: new monaco.Range(entry.line, 1, entry.line, 1),
            options: {
              afterContentClassName: cls,
              stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
            },
          }
        })
        styleEl.textContent = cssRules.join('\n')
        try {
          blameDecorationsRef.current = editor.deltaDecorations(blameDecorationsRef.current, decorations)
        } catch {
          // Ignore.
        }
      } catch (err) {
        if (!cancelled) {
          toastService.info('Blame Git', err.message || 'Blame indisponible.')
        }
      }
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [blameEnabled, activeFile?.path, activeFile?.content, projectRoot, monacoReady])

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

  // ─── Curseurs et sélections des collaborateurs (temps réel) ─────────
  const applyRemoteCursorsRef = useRef(() => {})
  const ensureRemoteCursorStyle = (cursor) => {
    const safeId = String(cursor.userId || '').replace(/[^a-zA-Z0-9_-]/g, '')
    if (!safeId) return
    const styleId = `skj-remote-style-${safeId}`
    const color = cursor.color || '#4d8df0'
    let style = document.getElementById(styleId)
    if (!style) {
      style = document.createElement('style')
      style.id = styleId
      document.head.appendChild(style)
    }
    const css = `
      .remote-line-${safeId} {
        background: ${color}14 !important;
      }
      .remote-sel-${safeId} {
        background: ${color}48 !important;
        border-radius: 2px;
      }
    `
    if (style.textContent !== css) style.textContent = css
  }

  applyRemoteCursorsRef.current = () => {
    const editor = editorRef.current
    const monaco = monacoRef.current
    if (!editor || !monaco) return
    const currentPath = String(activeTabRef.current || '').replace(/\\/g, '/')
    let cursors = []
    try {
      cursors = collaborationService.getRemoteCursors()
    } catch {
      cursors = []
    }
    const activeIds = new Set()
    const decorations = []
    for (const cursor of cursors) {
      const cursorPath = String(cursor.path || '').replace(/\\/g, '/')
      if (!currentPath || cursorPath !== currentPath) continue
      const pos = cursor.position || {}
      const line = Math.max(1, Number(pos.lineNumber) || 1)
      const col = Math.max(1, Number(pos.column) || 1)
      const safeId = String(cursor.userId || '').replace(/[^a-zA-Z0-9_-]/g, '')
      if (!safeId) continue
      activeIds.add(cursor.userId)
      try {
        ensureRemoteCursorStyle(cursor)
      } catch {
        // Ignore.
      }
      // Sélection distante : surlignage des caractères sélectionnés.
      const sel = cursor.selection
      if (
        sel &&
        (sel.startLineNumber !== sel.endLineNumber || sel.startColumn !== sel.endColumn)
      ) {
        try {
          decorations.push({
            range: new monaco.Range(
              Math.max(1, sel.startLineNumber || 1),
              Math.max(1, sel.startColumn || 1),
              Math.max(1, sel.endLineNumber || 1),
              Math.max(1, sel.endColumn || 1)
            ),
            options: {
              inlineClassName: `remote-sel-${safeId}`,
              stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
            },
          })
        } catch {
          // Ignore.
        }
      }
      // Ligne active distante (fond discret).
      try {
        decorations.push({
          range: new monaco.Range(line, 1, line, 1),
          options: {
            isWholeLine: true,
            className: `remote-line-${safeId}`,
            stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          },
        })
      } catch {
        // Ignore.
      }

      // Curseur visible : widget Monaco positionné exactement à la colonne,
      // avec barre colorée et étiquette au nom du collaborateur.
      const color = cursor.color || '#4d8df0'
      const username = cursor.username || 'Collaborateur'
      let entry = remoteWidgetsRef.current.get(cursor.userId)
      if (!entry || entry.editor !== editor) {
        try {
          const node = document.createElement('div')
          node.className = 'skj-remote-cursor'
          node.style.setProperty('--remote-color', color)
          const caret = document.createElement('span')
          caret.className = 'skj-remote-caret'
          const label = document.createElement('span')
          label.className = 'skj-remote-label'
          label.textContent = username
          node.appendChild(label)
          node.appendChild(caret)
          const state = {
            editor,
            node,
            label,
            pos: { lineNumber: line, column: col },
          }
          const widget = {
            getId: () => `skj-remote-cursor-${safeId}`,
            getDomNode: () => node,
            getPosition: () => ({
              position: state.pos,
              preference: [
                monaco.editor.ContentWidgetPositionPreference.EXACT,
                monaco.editor.ContentWidgetPositionPreference.BELOW,
              ],
            }),
          }
          state.widget = widget
          editor.addContentWidget(widget)
          remoteWidgetsRef.current.set(cursor.userId, state)
        } catch {
          // Ignore.
        }
      } else {
        try {
          entry.label.textContent = username
          entry.node.style.setProperty('--remote-color', color)
          if (entry.pos.lineNumber !== line || entry.pos.column !== col) {
            entry.pos = { lineNumber: line, column: col }
            editor.removeContentWidget(entry.widget)
            editor.addContentWidget(entry.widget)
          }
        } catch {
          // Ignore.
        }
      }
    }
    // Retire les widgets des collaborateurs partis ou sur un autre fichier.
    for (const [userId, entry] of Array.from(remoteWidgetsRef.current.entries())) {
      if (activeIds.has(userId)) continue
      try {
        if (entry.editor === editor) editor.removeContentWidget(entry.widget)
      } catch {
        // Ignore.
      }
      remoteWidgetsRef.current.delete(userId)
    }
    try {
      oldDecorationsRef.current = editor.deltaDecorations(oldDecorationsRef.current, decorations)
    } catch {
      // Ignore.
    }
  }

  useEffect(() => {
    const apply = () => applyRemoteCursorsRef.current?.()
    const pushSoon = () => setTimeout(() => pushCursorRef.current?.(), 250)
    const unsubCursors = collaborationService.onChange('remote-cursors', apply)
    const unsubRoom = collaborationService.onChange('room', () => {
      apply()
      pushSoon()
    })
    const unsubParticipants = collaborationService.onChange('participants', pushSoon)
    applyRemoteCursorsRef.current?.()
    return () => {
      unsubCursors()
      unsubRoom()
      unsubParticipants()
    }
  }, [activeTab, monacoReady])

  // Battement de cœur : renvoie régulièrement la position pour que les
  // curseurs restent visibles même sans mouvement de souris.
  useEffect(() => {
    const timer = setInterval(() => {
      if (collaborationService.roomId) pushCursorRef.current?.()
    }, 2000)
    return () => clearInterval(timer)
  }, [])

  // Envoie la position dès qu'un fichier est ouvert / que l'éditeur est prêt.
  useEffect(() => {
    if (!monacoReady || !collaborationService.roomId) return undefined
    const timer = setTimeout(() => pushCursorRef.current?.(), 300)
    return () => clearTimeout(timer)
  }, [activeTab, monacoReady])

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
      <div className="editor-breadcrumbs">
        <div className="editor-crumbs" title={activeFile.path}>
          {breadcrumbs.map((segment, index) => (
            <React.Fragment key={`${segment}-${index}`}>
              {index > 0 && <Icon name="chevronRight" size={10} strokeWidth={1.8} />}
              <span className={`editor-crumb ${index === breadcrumbs.length - 1 ? 'current' : ''}`}>
                {segment}
              </span>
            </React.Fragment>
          ))}
        </div>
        <div className="editor-bar-actions">
          <button
            type="button"
            className={`editor-bar-btn ${outlineOpen ? 'active' : ''}`}
            onClick={() => setOutlineOpen((v) => !v)}
            title="Plan du fichier (symboles)"
          >
            <Icon name="list" size={13} strokeWidth={1.5} /> Symboles
          </button>
          {canPreview && (
            <button
              type="button"
              className={`editor-bar-btn ${previewOpen ? 'active' : ''}`}
              onClick={() => setPreviewOpen((v) => !v)}
              title={isMarkdownFile ? 'Aperçu Markdown côte à côte' : 'Aperçu HTML intégré'}
            >
              <Icon name="eye" size={13} strokeWidth={1.5} /> Aperçu
            </button>
          )}
          {projectRoot && (
            <button
              type="button"
              className={`editor-bar-btn ${blameEnabled ? 'active' : ''}`}
              onClick={() => setBlameEnabled((v) => !v)}
              title="Afficher / masquer le blame Git inline (auteur, date, commit)"
            >
              <Icon name="history" size={13} strokeWidth={1.5} /> Blame
            </button>
          )}
        </div>
      </div>
      <div className="editor-workbench">
        <div className="editor-main">
      <Editor
        key={activeFile.path}
        value={activeFile.content ?? ''}
        language={language}
        path={toMonacoPath(activeFile.path)}
        keepCurrentModel
        theme={monacoThemeFor(theme)}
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

          {outlineOpen && (
            <div className="editor-outline" role="region" aria-label="Plan du fichier">
              <div className="editor-outline-head">
                <span>Plan du fichier</span>
                <button
                  type="button"
                  onClick={() => setOutlineOpen(false)}
                  aria-label="Fermer le plan"
                  title="Fermer"
                >
                  <Icon name="close" size={11} strokeWidth={1.6} />
                </button>
              </div>
              {symbols.length === 0 ? (
                <div className="editor-outline-empty">Aucun symbole détecté dans ce fichier.</div>
              ) : (
                <div className="editor-outline-list">
                  {symbols.map((symbol, index) => (
                    <button
                      key={`${symbol.line}-${symbol.name}-${index}`}
                      type="button"
                      className="editor-outline-item"
                      onClick={() => {
                        try {
                          editorService.revealLine(symbol.line)
                        } catch {
                          // Ignore.
                        }
                        setOutlineOpen(false)
                      }}
                      title={`Ligne ${symbol.line}`}
                    >
                      <span className={`editor-outline-kind kind-${symbol.kind}`}>
                        {KIND_LABELS[symbol.kind] || '•'}
                      </span>
                      <span className="editor-outline-name truncate">{symbol.name}</span>
                      <span className="editor-outline-line">{symbol.line}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {canPreview && previewOpen && (
          <div className="editor-preview-pane">
            {isMarkdownFile ? (
              <div className="md-preview">
                <ReactMarkdown components={MD_COMPONENTS}>{activeFile.content || ''}</ReactMarkdown>
              </div>
            ) : (
              <iframe
                className="html-preview-frame"
                title="Aperçu HTML"
                sandbox="allow-scripts allow-forms allow-modals"
                srcDoc={activeFile.content || ''}
              />
            )}
          </div>
        )}
      </div>
    </div>
  )
}
