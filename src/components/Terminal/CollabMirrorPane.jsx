import React, { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import '@xterm/xterm/css/xterm.css'
import { TERMINAL_THEME } from './TerminalPane'
import { collaborationService } from '../../services/collaborationService'
import './TerminalPane.css'
import '../Collaboration/CollabMirror.css'

async function readClipboardText() {
  try {
    if (window.electronAPI?.clipboard?.readText) {
      return await window.electronAPI.clipboard.readText()
    }
    if (navigator.clipboard?.readText) {
      return await navigator.clipboard.readText()
    }
  } catch {
    // Ignore clipboard errors.
  }
  return ''
}

function writeClipboardText(text) {
  try {
    if (window.electronAPI?.clipboard?.writeText) {
      window.electronAPI.clipboard.writeText(text)
    } else {
      navigator.clipboard?.writeText(text).catch(() => {})
    }
  } catch {
    // Ignore clipboard errors.
  }
}

/**
 * Terminal xterm « miroir » : il n'ouvre aucun PTY local. Il rejoue le tampon
 * de la session de l'hôte (terminal ou SKJ Code) et affiche les morceaux de
 * sortie en direct. La saisie clavier est renvoyée à l'hôte via la
 * collaboration, qui l'injecte dans son propre PTY.
 *
 * La grille (colonnes × lignes) est calée sur celle du xterm de l'hôte, puis
 * mise à l'échelle pour tenir dans le panneau de l'invité : une interface
 * plein écran (SKJ Code, htop, vim...) s'affiche donc exactement comme chez
 * l'hôte, sans décalage de curseur ni retours à la ligne parasites.
 */
export default function CollabMirrorPane({ channel, terminalId, fontSize = 13, readOnly = false }) {
  const containerRef = useRef(null)
  const hostRef = useRef(null)
  const termRef = useRef(null)

  useEffect(() => {
    const container = containerRef.current
    const host = hostRef.current
    if (!container || !host) return undefined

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
    term.open(host)
    termRef.current = term

    let hostDims = null
    let disposed = false
    let fitTimer = null

    const matches = (detail) => {
      if (!detail || detail.channel !== channel) return false
      if (channel === 'agent') return true
      return String(detail.terminalId) === String(terminalId)
    }

    // Ajuste la grille sur celle de l'hôte et met le bloc xterm à l'échelle
    // pour qu'il tienne entièrement dans le panneau de l'invité.
    const layoutScaled = () => {
      if (disposed || !host || !container || !hostDims) return
      const cw = container.clientWidth
      const ch = container.clientHeight
      if (cw < 8 || ch < 8) return
      const xtermEl = host.querySelector('.xterm')
      const screen = host.querySelector('.xterm-screen')
      const sw = screen ? screen.offsetWidth : 0
      const sh = screen ? screen.offsetHeight : 0
      if (!xtermEl || !sw || !sh) return
      // Le xterm local a un padding (4px 8px) autour de sa grille : on
      // l'inclut dans les dimensions du conteneur mis à l'échelle.
      const cs = window.getComputedStyle(xtermEl)
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0)
      const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
      const w = sw + padX
      const h = sh + padY
      host.style.width = `${w}px`
      host.style.height = `${h}px`
      // Légère mise à l'échelle vers le haut autorisée (lisibilité) ; vers le
      // bas elle est stricte pour que rien ne soit tronqué.
      const scale = Math.max(0.2, Math.min(1.2, Math.min(cw / w, ch / h)))
      const tx = Math.max(0, Math.round((cw - w * scale) / 2))
      host.style.transform = `translate(${tx}px, 0px) scale(${scale})`
    }

    const fitFallback = () => {
      fitTimer = null
      if (disposed || hostDims) return
      // Pas encore de dimensions de l'hôte : grille locale classique.
      host.style.width = '100%'
      host.style.height = '100%'
      host.style.transform = ''
      try {
        fitAddon.fit()
      } catch {
        // Le panneau est peut-être masqué (taille nulle).
      }
    }

    const applyHostDims = (dims) => {
      if (disposed || !dims) return
      const cols = Math.max(2, Math.min(500, Math.round(Number(dims.cols))))
      const rows = Math.max(1, Math.min(400, Math.round(Number(dims.rows))))
      if (!Number.isFinite(cols) || !Number.isFinite(rows)) return
      // Les dimensions de l'hôte sont arrivées : annule le fit local différé
      // pour qu'il n'écrase pas la grille miroir juste après.
      if (fitTimer) {
        clearTimeout(fitTimer)
        fitTimer = null
      }
      hostDims = { cols, rows }
      try {
        if (term.cols !== cols || term.rows !== rows) term.resize(cols, rows)
      } catch {
        // Ignore.
      }
      // Après resize, xterm a recalculé la taille de .xterm-screen.
      requestAnimationFrame(() => layoutScaled())
    }

    // ─── Rejeu du tampon déjà reçu (arrivée tardive ou remontage) ────
    const initialDims = collaborationService.getMirrorDims(channel, terminalId)
    if (initialDims) {
      applyHostDims(initialDims)
    } else {
      fitTimer = setTimeout(fitFallback, 40)
    }

    const initial = collaborationService.getMirrorBuffer(channel, terminalId)
    if (initial) term.write(initial)

    const offReset = collaborationService.onChange('mirror-reset', (detail) => {
      if (!matches(detail)) return
      const buffered = collaborationService.getMirrorBuffer(channel, terminalId)
      term.reset()
      if (buffered) term.write(buffered)
    })

    const offData = collaborationService.onChange('mirror-data', (detail) => {
      if (!matches(detail)) return
      if (detail.data) term.write(detail.data)
    })

    const offDims = collaborationService.onChange('mirror-dims', (detail) => {
      if (!matches(detail)) return
      applyHostDims(detail)
    })

    const inputDisposable = term.onData((data) => {
      if (!readOnly) collaborationService.sendMirrorInput(channel, terminalId, data)
    })

    // Collage : Ctrl+V / Ctrl+Shift+V / Shift+Insert / clic droit.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true
      const isPaste =
        (e.ctrlKey && !e.altKey && (e.key === 'v' || e.key === 'V')) ||
        (e.shiftKey && !e.ctrlKey && !e.altKey && e.key === 'Insert')
      if (!isPaste) return true
      e.preventDefault()
      e.stopPropagation()
      void readClipboardText().then((text) => {
        if (text) term.paste(text)
      })
      return false
    })

    const handleContextMenu = (e) => {
      e.preventDefault()
      const selection = term.getSelection()
      if (selection) {
        writeClipboardText(selection)
        return
      }
      void readClipboardText().then((text) => {
        if (text) term.paste(text)
      })
    }
    host.addEventListener('contextmenu', handleContextMenu)

    const handleResize = () => {
      if (hostDims) layoutScaled()
      else fitFallback()
    }
    window.addEventListener('resize', handleResize)

    let observer = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        if (container.clientWidth === 0 || container.clientHeight === 0) return
        handleResize()
      })
      observer.observe(container)
    }

    // Un léger focus différé permet de taper immédiatement après l'ouverture.
    const focusTimer = setTimeout(() => {
      try {
        term.focus()
      } catch {
        // Ignore.
      }
    }, 80)

    return () => {
      disposed = true
      if (fitTimer) clearTimeout(fitTimer)
      clearTimeout(focusTimer)
      window.removeEventListener('resize', handleResize)
      host.removeEventListener('contextmenu', handleContextMenu)
      if (observer) observer.disconnect()
      offReset()
      offData()
      offDims()
      inputDisposable.dispose()
      term.dispose()
      termRef.current = null
    }
  }, [channel, terminalId, fontSize, readOnly])

  return (
    <div
      className="terminal-pane active collab-mirror-pane"
      data-mirror-channel={channel}
      data-mirror-terminal={terminalId}
      onClick={(e) => {
        if (e.target.closest && e.target.closest('.terminal-search')) return
        termRef.current?.focus()
      }}
    >
      <div
        ref={containerRef}
        className="terminal-container selectable collab-mirror-container"
        style={{ width: '100%', height: '100%' }}
      >
        <div ref={hostRef} className="collab-mirror-termhost" />
      </div>
    </div>
  )
}
