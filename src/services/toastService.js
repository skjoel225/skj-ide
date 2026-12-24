/**
 * toastService — notifications internes (toasts) non bloquantes.
 * Remplace les alert() du navigateur : chaque toast peut avoir un titre,
 * un message, une action optionnelle et disparaît automatiquement.
 */
let toasts = []
let nextId = 1
const listeners = new Set()
const timers = new Map()

function emit() {
  const snapshot = toasts.slice()
  for (const cb of listeners) {
    try {
      cb(snapshot)
    } catch (err) {
      console.error('[toastService] listener failed:', err)
    }
  }
}

function scheduleDismiss(id, duration) {
  if (!duration || duration <= 0) return
  if (timers.has(id)) clearTimeout(timers.get(id))
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id)
      toastService.dismiss(id)
    }, duration)
  )
}

export const toastService = {
  subscribe(callback) {
    listeners.add(callback)
    try {
      callback(toasts.slice())
    } catch {
      // Ignore listener errors.
    }
    return () => listeners.delete(callback)
  },

  show({ type = 'info', title = '', message = '', duration = 4500, action = null, icon = null }) {
    const id = nextId++
    const toast = { id, type, title, message, action, icon }
    toasts = [...toasts.slice(-4), toast]
    emit()
    scheduleDismiss(id, duration)
    return id
  },

  success(title, message = '', options = {}) {
    return this.show({ type: 'success', title, message, ...options })
  },
  error(title, message = '', options = {}) {
    return this.show({ type: 'error', title, message, duration: options.duration ?? 7000, ...options })
  },
  warning(title, message = '', options = {}) {
    return this.show({ type: 'warning', title, message, ...options })
  },
  info(title, message = '', options = {}) {
    return this.show({ type: 'info', title, message, ...options })
  },

  dismiss(id) {
    if (timers.has(id)) {
      clearTimeout(timers.get(id))
      timers.delete(id)
    }
    const next = toasts.filter((t) => t.id !== id)
    if (next.length === toasts.length) return
    toasts = next
    emit()
  },

  clear() {
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
    toasts = []
    emit()
  },
}

export default toastService
