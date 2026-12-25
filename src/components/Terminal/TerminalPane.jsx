import React, { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { SearchAddon } from '@xterm/addon-search'
import '@xterm/xterm/css/xterm.css'
import { terminalService } from '../../services/terminalService'
import { collaborationService } from '../../services/collaborationService'
import { commandService } from '../../services/commandService'
import Icon from '../common/Icon'
import './TerminalPane.css'

export const TERMINAL_THEME = {
  background: '#0a0c10',
  foreground: '#dfe4ec',
  cursor: '#4d8df0',
  cursorAccent: '#0a0c10',
  selectionBackground: 'rgba(77, 141, 240, 0.32)',
  black: '#1b2029',
  red: '#e06c75',
  green: '#58b98a',
  yellow: '#d9a441',
  blue: '#6ea8ff',
  magenta: '#c586c0',
  cyan: '#56b6c2',
  white: '#dfe4ec',
  brightBlack: '#687282',
  brightRed: '#e88b93',
  brightGreen: '#6fce9f',
  brightYellow: '#e0b25a',
  brightBlue: '#8fbaff',
  brightMagenta: '#d7a0d1',
  brightCyan: '#76c6d2',
  brightWhite: '#ffffff',
}

const SEARCH_OPTIONS = {
  caseSensitive: false,
  incremental: true,
  decorations: {
    matchBackground: '#27406b',
    matchBorder: '#4d8df0',
    matchOverviewRuler: '#4d8df0',
    activeMatchBackground: '#4d8df0',
    activeMatchBorder: '#ffffff',
    activeMatchColorOverviewRuler: '#4d8df0',
  },
}

export default function TerminalPane({ id, cwd, profileId, isActive, fontSize = 13, onCommand }) {
  const containerRef = useRef(null)
  const termRef = useRef(null)
  const fitAddonRef = useRef(null)
  const searchAddonRef = useRef(null)
  const searchInputRef = useRef(null)
  const isActiveRef = useRef(isActive)
  const onCommandRef = useRef(onCommand)
  const typedRef = useRef('')
  const taintedRef = useRef(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  // Keep the latest active flag / callback available to event handlers.
  useEffect(() => {
    isActiveRef.current = isActive
  }, [isActive])
  useEffect(() => {
    onCommandRef.current = onCommand
  }, [onCommand])

  // ─── Create the xterm instance once per terminal id ───────────────
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const term = new Terminal({
      theme: TERMINAL_THEME,
      fontFamily: "'JetBrains Mono', 'Cascadia Code', 'Fira Code', monospace",
      fontSize,
      fontWeight: '400',
      lineHeight: 1.4,
      cursorBlink: true,
      cursorStyle: 'bar',
      scrollback: 5000,
      bellStyle: 'none',
      allowProposedApi: true,
    })

    const fitAddon = new FitAddon()
    const searchAddon = new SearchAddon()
    term.loadAddon(fitAddon)
    term.loadAddon(searchAddon)
    term.loadAddon(new WebLinksAddon())
    term.open(container)

    termRef.current = term
    fitAddonRef.current = fitAddon
    searchAddonRef.current = searchAddon

    const doFit = () => {
      try {
        fitAddon.fit()
        terminalService.resize(id, term.cols, term.rows)
        collaborationService.publishHostDims(id, term.cols, term.rows)
      } catch {
        // Ignore fit errors while the pane is hidden / zero-sized.
      }
    }
    const fitTimer = setTimeout(doFit, 50)

    // Toute variation de la grille (fit, redimensionnement, relance) est
    // publiée pour que les invités calent leur terminal miroir dessus.
    const dimsDisposable = term.onResize(({ cols, rows }) => {
      collaborationService.publishHostDims(id, cols, rows)
    })

    // Saisie clavier → PTY + capture de la commande tapée (historique).
    const commitTypedLine = () => {
      const line = typedRef.current.trim()
      const tainted = taintedRef.current
      typedRef.current = ''
      taintedRef.current = false
      if (line && !tainted) {
        try {
          onCommandRef.current?.(line)
        } catch {
          // Ignore.
        }
      }
    }
    const consumeText = (text) => {
      for (const ch of text) {
        if (ch === '\r' || ch === '\n') commitTypedLine()
        else if (ch === '\x7f' || ch === '\b') typedRef.current = typedRef.current.slice(0, -1)
        else if (ch >= ' ') typedRef.current += ch
      }
    }
    const inputDisposable = term.onData((data) => {
      terminalService.input(id, data)

      if (data === '\x03' || data === '\x15') {
        typedRef.current = ''
        taintedRef.current = false
        return
      }
      if (data === '\t') {
        taintedRef.current = true
        return
      }
      if (data === '\x7f' || data === '\b') {
        typedRef.current = typedRef.current.slice(0, -1)
        return
      }
      if (data === '\r' || data === '\n') {
        commitTypedLine()
        return
      }
      if (data.includes('\x1b')) {
        if (data.includes('\x1b[200~')) {
          // Collage entre crochets : on récupère le texte collé.
          const payload = data
            .replace(/\x1b\[200~|\x1b\[201~/g, '')
            .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
          consumeText(payload)
        } else {
          // Flèches / raccourcis d'édition : la ligne n'est plus fiable.
          taintedRef.current = true
        }
        return
      }
      consumeText(data)
    })

    // Clipboard paste (Ctrl+Shift+V, Shift+Insert and right-click).
    const readClipboardText = async () => {
      try {
        if (window.electronAPI?.clipboard?.readText) {
          return await window.electronAPI.clipboard.readText()
        }
        if (navigator.clipboard?.readText) {
          return await navigator.clipboard.readText()
        }
      } catch {
        // Ignore clipboard errors
      }
      return ''
    }
    const pasteFromClipboard = async () => {
      const text = await readClipboardText()
      if (!text) return
      term.paste(text)
      term.focus()
    }
    const handlePasteKey = (e) => {
      const isPaste =
        (e.ctrlKey && e.shiftKey && !e.altKey && (e.key === 'V' || e.key === 'v')) ||
        (e.shiftKey && !e.ctrlKey && !e.altKey && e.key === 'Insert')
      if (!isPaste) return
      e.preventDefault()
      e.stopPropagation()
      void pasteFromClipboard()
    }
    const handleContextMenu = (e) => {
      e.preventDefault()
      const selection = term.getSelection()
      if (selection) {
        try {
          if (window.electronAPI?.clipboard?.writeText) {
            window.electronAPI.clipboard.writeText(selection)
          } else {
            navigator.clipboard?.writeText(selection).catch(() => {})
          }
        } catch {
          // Ignore clipboard errors
        }
        return
      }
      void pasteFromClipboard()
    }
    container.addEventListener('keydown', handlePasteKey, true)
    container.addEventListener('contextmenu', handleContextMenu)

    // PTY output → this terminal (la sentinelle de fin de tâche est masquée)
    const offData = terminalService.onData((termId, data) => {
      if (termId !== id) return
      const clean = String(data).replace(/__SKJ_TASK_DONE__[\w-]+?__-?\d+\s*/g, '')
      if (clean) term.write(clean)
    })
    const offExit = terminalService.onExit((termId, code) => {
      if (termId === id) {
        term.writeln(`\r\n\x1b[33m[Process exited with code ${code}]\x1b[0m`)
      }
    })

    return () => {
      clearTimeout(fitTimer)
      container.removeEventListener('keydown', handlePasteKey, true)
      container.removeEventListener('contextmenu', handleContextMenu)
      inputDisposable.dispose()
      dimsDisposable.dispose()
      offData()
      offExit()
      term.dispose()
      termRef.current = null
      fitAddonRef.current = null
      searchAddonRef.current = null
    }
  }, [id])

  // ─── Start / restart the PTY when the working dir changes ─────────
  useEffect(() => {
    let cancelled = false

    // Prévient la collaboration que ce PTY repart de zéro (le tampon de
    // miroir précédent n'est plus valable).
    window.dispatchEvent(new CustomEvent('skj:terminal-starting', { detail: { id } }))

    terminalService
      .create(id, cwd, profileId)
      .then(() => {
        if (cancelled) return
        // Prévient les autres composants que le PTY accepte les commandes.
        window.dispatchEvent(new CustomEvent('skj:terminal-ready', { detail: { id } }))
        // Re-fit once the shell has produced its first output.
        setTimeout(() => {
          if (cancelled || !termRef.current || !fitAddonRef.current) return
          try {
            fitAddonRef.current.fit()
            terminalService.resize(id, termRef.current.cols, termRef.current.rows)
          } catch {
            // Ignore
          }
        }, 100)
      })
      .catch((err) => {
        if (cancelled || !termRef.current) return
        termRef.current.writeln(
          `\r\n\x1b[31mFailed to start terminal: ${err.message}\x1b[0m\r\n`
        )
      })

    return () => {
      cancelled = true
      terminalService.kill(id)
    }
  }, [id, cwd, profileId])

  // ─── Recherche dans la sortie du terminal ─────────────────────────
  const closeSearch = () => {
    setSearchOpen(false)
    setSearchQuery('')
    try {
      searchAddonRef.current?.clearDecorations?.()
    } catch {
      // Ignore.
    }
    termRef.current?.focus()
  }

  const runSearch = (direction = 1) => {
    const addon = searchAddonRef.current
    if (!addon) return
    if (!searchQuery) {
      try { addon.clearDecorations?.() } catch { /* ignore */ }
      return
    }
    try {
      if (direction < 0) addon.findPrevious(searchQuery, SEARCH_OPTIONS)
      else addon.findNext(searchQuery, SEARCH_OPTIONS)
    } catch {
      // Ignore search errors.
    }
  }

  useEffect(() => {
    if (!searchOpen) return
    const addon = searchAddonRef.current
    if (!addon) return
    if (!searchQuery) {
      try { addon.clearDecorations?.() } catch { /* ignore */ }
      return
    }
    try {
      addon.findNext(searchQuery, SEARCH_OPTIONS)
    } catch {
      // Ignore.
    }
  }, [searchQuery, searchOpen])

  // ─── Re-fit when this tab becomes active ──────────────────────────
  useEffect(() => {
    if (!isActive || !fitAddonRef.current || !termRef.current) return
    const timer = setTimeout(() => {
      try {
        fitAddonRef.current.fit()
        terminalService.resize(id, termRef.current.cols, termRef.current.rows)
      } catch {
        // Ignore
      }
    }, 50)
    return () => clearTimeout(timer)
  }, [isActive, id])

  // ─── Re-fit when the window is resized ────────────────────────────
  useEffect(() => {
    const handleResize = () => {
      if (!isActiveRef.current || !fitAddonRef.current || !termRef.current) return
      try {
        fitAddonRef.current.fit()
        terminalService.resize(id, termRef.current.cols, termRef.current.rows)
      } catch {
        // Ignore
      }
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [id])

  // ─── Re-fit when the container is resized (sidebar drag, split, ...) ──
  useEffect(() => {
    const container = containerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (!termRef.current || !fitAddonRef.current) return
      if (container.clientWidth === 0 || container.clientHeight === 0) return
      try {
        fitAddonRef.current.fit()
        terminalService.resize(id, termRef.current.cols, termRef.current.rows)
      } catch {
        // Ignore fit errors while the pane is hidden / zero-sized.
      }
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [id])

  // ─── Raccourcis : Ctrl+F (recherche) puis raccourcis globaux ───────
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const handler = (e) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault()
        e.stopPropagation()
        setSearchOpen(true)
        setTimeout(() => {
          searchInputRef.current?.focus()
          searchInputRef.current?.select()
        }, 0)
        return
      }
      commandService.handleKeyDown(e)
    }
    el.addEventListener('keydown', handler, true)
    return () => el.removeEventListener('keydown', handler, true)
  }, [id])

  return (
    <div
      className={`terminal-pane ${isActive ? 'active' : ''}`}
      data-terminal-id={id}
      onClick={(e) => {
        if (e.target.closest && e.target.closest('.terminal-search')) return
        termRef.current?.focus()
      }}
    >
      {searchOpen && (
        <div className="terminal-search" role="search">
          <input
            ref={searchInputRef}
            className="terminal-search-input"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.stopPropagation()
                runSearch(e.shiftKey ? -1 : 1)
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                closeSearch()
              } else {
                e.stopPropagation()
              }
            }}
            placeholder="Rechercher dans le terminal…"
            aria-label="Rechercher dans le terminal"
            spellCheck={false}
            autoComplete="off"
          />
          <button type="button" onClick={() => runSearch(-1)} title="Occurrence précédente (Shift+Entrée)" aria-label="Précédent">
            <Icon name="chevronUp" size={13} strokeWidth={1.7} />
          </button>
          <button type="button" onClick={() => runSearch(1)} title="Occurrence suivante (Entrée)" aria-label="Suivant">
            <Icon name="chevronDown" size={13} strokeWidth={1.7} />
          </button>
          <button type="button" onClick={closeSearch} title="Fermer (Échap)" aria-label="Fermer la recherche">
            <Icon name="close" size={12} strokeWidth={1.6} />
          </button>
        </div>
      )}
      <div
        ref={containerRef}
        className="terminal-container selectable"
        style={{ width: '100%', height: '100%' }}
      />
    </div>
  )
}
