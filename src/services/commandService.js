const USER_KEYBINDINGS_KEY = 'skj.keybindings'
const CHORD_TIMEOUT_MS = 1500

const KEY_ALIASES = {
  esc: 'escape',
  escape: 'escape',
  return: 'enter',
  enter: 'enter',
  space: 'space',
  spacebar: 'space',
  del: 'delete',
  delete: 'delete',
  ins: 'insert',
  insert: 'insert',
  pgup: 'pageup',
  pgdn: 'pagedown',
  pageup: 'pageup',
  pagedown: 'pagedown',
  up: 'up',
  down: 'down',
  left: 'left',
  right: 'right',
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  backtick: '`',
  plus: '+',
}

function normalizeKey(key) {
  if (!key) return ''
  const lower = key.toLowerCase()
  return KEY_ALIASES[lower] || lower
}

/** Parse "ctrl+shift+p" into { ctrl, alt, shift, meta, key }. */
export function parseCombo(combo) {
  const parts = String(combo || '')
    .trim()
    .toLowerCase()
    .split('+')
    .map(part => part.trim())
    .filter(Boolean)

  const mods = { ctrl: false, alt: false, shift: false, meta: false }
  let key = ''

  for (const part of parts) {
    if (part === 'ctrl' || part === 'control') mods.ctrl = true
    else if (part === 'alt' || part === 'option') mods.alt = true
    else if (part === 'shift') mods.shift = true
    else if (part === 'cmd' || part === 'meta' || part === 'super' || part === 'win') mods.meta = true
    else key = normalizeKey(part)
  }

  return { ...mods, key }
}

/** Convert a keyboard event into a canonical combo string. */
export function comboFromEvent(e) {
  const parts = []
  if (e.ctrlKey || e.metaKey) parts.push('ctrl')
  if (e.altKey) parts.push('alt')
  if (e.shiftKey) parts.push('shift')

  let key = e.key
  if (key === ' ') key = 'space'
  else if (key === 'Escape') key = 'escape'
  else if (key === 'Enter') key = 'enter'
  else if (key === 'Tab') key = 'tab'
  else if (key === 'Backspace') key = 'backspace'
  else if (key === 'Delete') key = 'delete'
  else if (key === 'ArrowUp') key = 'up'
  else if (key === 'ArrowDown') key = 'down'
  else if (key === 'ArrowLeft') key = 'left'
  else if (key === 'ArrowRight') key = 'right'
  else key = key.toLowerCase()

  // Shifted symbol keys: bind to the physical key, not the shifted glyph.
  const shiftedSymbols = {
    '+': '=', '_': '-', '{': '[', '}': ']', '|': '\\',
    ':': ';', '"': "'", '<': ',', '>': '.', '?': '/', '~': '`',
  }
  if (shiftedSymbols[key]) key = shiftedSymbols[key]

  parts.push(normalizeKey(key))
  return parts.join('+')
}

/** Pretty-print a combo for the UI. */
export function formatKeybinding(combo) {
  if (!combo) return ''
  return String(combo)
    .trim()
    .split(/\s+/)
    .map(chord =>
      chord
        .split('+')
        .map(part => {
          const lower = part.toLowerCase()
          if (lower === 'ctrl' || lower === 'control') return 'Ctrl'
          if (lower === 'alt' || lower === 'option') return 'Alt'
          if (lower === 'shift') return 'Shift'
          if (lower === 'cmd' || lower === 'meta' || lower === 'super' || lower === 'win') return 'Meta'
          if (lower === 'escape' || lower === 'esc') return 'Esc'
          if (lower === 'space') return 'Space'
          if (lower.length === 1) return lower.toUpperCase()
          return lower.charAt(0).toUpperCase() + lower.slice(1)
        })
        .join('+')
    )
    .join(' ')
}

function loadUserKeybindings() {
  try {
    const raw = localStorage.getItem(USER_KEYBINDINGS_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

/** Canonical modifier order so "shift+alt+f" matches "alt+shift+f". */
function canonicalCombo(combo) {
  const parsed = parseCombo(combo)
  const parts = []
  if (parsed.ctrl) parts.push('ctrl')
  if (parsed.alt) parts.push('alt')
  if (parsed.shift) parts.push('shift')
  if (parsed.meta) parts.push('meta')
  if (parsed.key) parts.push(parsed.key)
  return parts.join('+')
}

function canonicalBinding(binding) {
  return String(binding || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(canonicalCombo)
    .join(' ')
}

function evaluateWhen(when, context) {
  if (!when) return true
  if (typeof when === 'function') return !!when(context)
  return String(when)
    .split('&&')
    .map(part => part.trim())
    .filter(Boolean)
    .every(part => {
      let negated = false
      let key = part
      if (key.startsWith('!')) {
        negated = true
        key = key.slice(1).trim()
      }
      const value = !!context[key]
      return negated ? !value : value
    })
}

class CommandService {
  constructor() {
    this.commands = new Map()
    this.userKeybindings = loadUserKeybindings()
    this.context = {}
    this.pendingChord = null
    this.pendingTimer = null
  }

  register(id, handler, meta = {}) {
    this.commands.set(id, {
      id,
      handler,
      title: meta.title || id,
      category: meta.category || 'General',
      keybinding: meta.keybinding || '',
      when: meta.when || '',
    })
  }

  unregister(id) {
    this.commands.delete(id)
  }

  execute(id, ...args) {
    const command = this.commands.get(id)
    if (!command) return false
    if (!evaluateWhen(command.when, this.context)) return false
    try {
      return command.handler(...args)
    } catch (err) {
      console.error(`Command "${id}" failed:`, err)
      return false
    }
  }

  setContext(partial) {
    this.context = { ...this.context, ...partial }
  }

  getContext() {
    return { ...this.context }
  }

  /** Commands visible in the current context. */
  getCommands() {
    return Array.from(this.commands.values())
      .filter(command => evaluateWhen(command.when, this.context))
      .map(command => ({
        id: command.id,
        title: command.title,
        category: command.category,
        keybinding: this.getKeybinding(command.id),
      }))
  }

  /** Every registered command, regardless of context (settings UI). */
  getAllCommands() {
    return Array.from(this.commands.values()).map(command => ({
      id: command.id,
      title: command.title,
      category: command.category,
      keybinding: this.getKeybinding(command.id),
      defaultKeybinding: command.keybinding,
    }))
  }

  getKeybinding(id) {
    if (Object.prototype.hasOwnProperty.call(this.userKeybindings, id)) {
      return this.userKeybindings[id]
    }
    const command = this.commands.get(id)
    return command ? command.keybinding : ''
  }

  setUserKeybinding(id, combo) {
    if (!combo) {
      delete this.userKeybindings[id]
    } else {
      this.userKeybindings[id] = String(combo).trim().toLowerCase()
    }
    this._persistKeybindings()
  }

  resetUserKeybindings() {
    this.userKeybindings = {}
    this._persistKeybindings()
  }

  _persistKeybindings() {
    try {
      localStorage.setItem(USER_KEYBINDINGS_KEY, JSON.stringify(this.userKeybindings))
    } catch {
      // Ignore storage errors.
    }
  }

  _findBySequence(sequence) {
    const normalized = canonicalBinding(sequence)
    for (const command of this.commands.values()) {
      const binding = this.getKeybinding(command.id)
      if (!binding) continue
      if (canonicalBinding(binding) === normalized) {
        return command
      }
    }
    return null
  }

  _isPrefix(sequence) {
    const prefix = canonicalBinding(sequence) + ' '
    for (const command of this.commands.values()) {
      const binding = this.getKeybinding(command.id)
      if (binding && canonicalBinding(binding).startsWith(prefix)) {
        return true
      }
    }
    return false
  }

  _clearPending() {
    this.pendingChord = null
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer)
      this.pendingTimer = null
    }
  }

  _startPending(sequence) {
    this.pendingChord = sequence
    if (this.pendingTimer) clearTimeout(this.pendingTimer)
    this.pendingTimer = setTimeout(() => this._clearPending(), CHORD_TIMEOUT_MS)
  }

  handleKeyDown(e) {
    if (e.defaultPrevented || e.isComposing) return

    const target = e.target
    const isEditable =
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)

    const combo = comboFromEvent(e)
    const hasModifier = e.ctrlKey || e.metaKey || e.altKey

    // Plain typing inside inputs must not trigger shortcuts.
    if (isEditable && !hasModifier && !this.pendingChord) return

    if (this.pendingChord) {
      const sequence = `${this.pendingChord} ${combo}`
      const command = this._findBySequence(sequence)
      if (command) {
        this._clearPending()
        e.preventDefault()
        e.stopPropagation()
        this.execute(command.id)
        return
      }
      if (this._isPrefix(sequence)) {
        this._startPending(sequence)
        e.preventDefault()
        return
      }
      this._clearPending()
    }

    const command = this._findBySequence(combo)
    if (command) {
      e.preventDefault()
      e.stopPropagation()
      this.execute(command.id)
      return
    }

    if (this._isPrefix(combo)) {
      e.preventDefault()
      this._startPending(combo)
    }
  }
}

export const commandService = new CommandService()
