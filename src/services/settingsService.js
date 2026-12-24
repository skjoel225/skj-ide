const STORAGE_KEY = 'skj.settings'

export const DEFAULT_SETTINGS = {
  theme: 'dark',
  autoSave: false,
  autoSaveDelay: 1500,
  fontSize: 14,
  tabSize: 2,
  wordWrap: 'off',
  minimap: true,
  renderWhitespace: 'selection',
  formatOnPaste: true,
  formatOnSave: false,
  confirmDelete: true,
  desktopNotifications: true,
  defaultShell: '',
  uiDensity: 'comfortable',
  uiFontSize: 13,
  interfaceLanguage: 'fr',
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
    }
    // Migrate the old standalone theme key.
    const oldTheme = localStorage.getItem('skj.theme')
    if (oldTheme) {
      return { ...DEFAULT_SETTINGS, theme: oldTheme }
    }
  } catch {
    // Corrupted settings: fall back to defaults.
  }
  return { ...DEFAULT_SETTINGS }
}

class SettingsService {
  constructor() {
    this.settings = loadSettings()
    this.listeners = new Set()
  }

  getAll() {
    return { ...this.settings }
  }

  get(key) {
    return this.settings[key]
  }

  set(key, value) {
    if (this.settings[key] === value) return
    this.settings = { ...this.settings, [key]: value }
    this._persist()
    this._emit()
  }

  setMany(partial) {
    let changed = false
    const next = { ...this.settings }
    for (const [key, value] of Object.entries(partial)) {
      if (next[key] !== value) {
        next[key] = value
        changed = true
      }
    }
    if (!changed) return
    this.settings = next
    this._persist()
    this._emit()
  }

  reset() {
    this.settings = { ...DEFAULT_SETTINGS }
    this._persist()
    this._emit()
  }

  onChange(callback) {
    this.listeners.add(callback)
    return () => this.listeners.delete(callback)
  }

  _persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings))
    } catch {
      // Ignore quota/storage errors.
    }
  }

  _emit() {
    const snapshot = this.getAll()
    for (const callback of this.listeners) {
      try {
        callback(snapshot)
      } catch (err) {
        console.error('Settings listener failed:', err)
      }
    }
  }
}

export const settingsService = new SettingsService()
