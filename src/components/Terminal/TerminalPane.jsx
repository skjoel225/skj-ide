import React, { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import '@xterm/xterm/css/xterm.css'
import { terminalService } from '../../services/terminalService'
import { commandService } from '../../services/commandService'
import './TerminalPane.css'

const TERMINAL_THEME = {
  background: '#0d0d14',
  foreground: '#e8e8f4',
  cursor: '#7c6af7',
  cursorAccent: '#0d0d14',
  black: '#1a1a2e',
  red: '#f05060',
  green: '#4ecdc4',
  yellow: '#f0a040',
  blue: '#5b8af0',
  magenta: '#c678dd',
  cyan: '#56b6c2',
  white: '#e8e8f4',
  brightBlack: '#5c5c7a',
  brightRed: '#f07080',
  brightGreen: '#6eddcc',
  brightYellow: '#f0b060',
  brightBlue: '#7b9af0',
  brightMagenta: '#d678dd',
  brightCyan: '#76c6d2',
  brightWhite: '#ffffff',
}

export default function TerminalPane({ id, cwd, profileId, isActive, fontSize = 13 }) {
  const containerRef = useRef(null)
  const termRef = useRef(null)
  const fitAddonRef = useRef(null)
  const isActiveRef = useRef(isActive)

  // Keep the latest active flag available to the window-resize handler.
  useEffect(() => {
    isActiveRef.current = isActive
  }, [isActive])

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
    term.loadAddon(fitAddon)
    term.loadAddon(new WebLinksAddon())
    term.open(container)

    termRef.current = term
    fitAddonRef.current = fitAddon

    const doFit = () => {
      try {
        fitAddon.fit()
        terminalService.resize(id, term.cols, term.rows)
      } catch {
        // Ignore fit errors while the pane is hidden / zero-sized.
      }
    }
    const fitTimer = setTimeout(doFit, 50)

    // Keystrokes → PTY
    const inputDisposable = term.onData((data) => {
      terminalService.input(id, data)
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

    // PTY output → this terminal
    const offData = terminalService.onData((termId, data) => {
      if (termId === id) term.write(data)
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
      offData()
      offExit()
      term.dispose()
      termRef.current = null
      fitAddonRef.current = null
    }
  }, [id])

  // ─── Start / restart the PTY when the working dir changes ─────────
  useEffect(() => {
    let cancelled = false

    terminalService
      .create(id, cwd, profileId)
      .then(() => {
        if (cancelled) return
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

  // ─── Let global shortcuts through even when xterm has focus ────────
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const handler = (e) => commandService.handleKeyDown(e)
    // Capture phase: run before xterm's own key handling.
    el.addEventListener('keydown', handler, true)
    return () => el.removeEventListener('keydown', handler, true)
  }, [id])

  return (
    <div
      className={`terminal-pane ${isActive ? 'active' : ''}`}
      onClick={() => termRef.current?.focus()}
    >
      <div
        ref={containerRef}
        className="terminal-container selectable"
        style={{ width: '100%', height: '100%' }}
      />
    </div>
  )
}
