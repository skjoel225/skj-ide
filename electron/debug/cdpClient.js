/**
 * Minimal Chrome DevTools Protocol client built on Node's global WebSocket
 * (available in the Electron main process). Only what the Node.js debugger
 * needs: request/response correlation and event subscription.
 */
class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Map()
    this.closed = false
    this.ws = new WebSocket(wsUrl)
    this.ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Debugger connection timeout')), 10000)
      this.ws.addEventListener('open', () => {
        clearTimeout(timer)
        resolve()
      })
      this.ws.addEventListener('error', (event) => {
        clearTimeout(timer)
        reject(new Error(event?.message || 'Debugger connection error'))
      })
    })
    this.ws.addEventListener('message', (event) => {
      let message
      try {
        message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data))
      } catch {
        return
      }
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id)
        this.pending.delete(message.id)
        if (message.error) reject(new Error(message.error.message || 'CDP error'))
        else resolve(message.result)
        return
      }
      if (message.method) this.emit(message.method, message.params || {})
    })
    this.ws.addEventListener('close', () => {
      this.closed = true
      this.emit('close', {})
      for (const { reject } of this.pending.values()) {
        reject(new Error('Debugger connection closed'))
      }
      this.pending.clear()
    })
  }

  async send(method, params = {}) {
    if (this.closed) throw new Error('Debugger connection is closed')
    await this.ready
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      try {
        this.ws.send(JSON.stringify({ id, method, params }))
      } catch (err) {
        this.pending.delete(id)
        reject(err)
      }
    })
  }

  on(event, callback) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event).add(callback)
    return () => {
      const set = this.listeners.get(event)
      if (set) set.delete(callback)
    }
  }

  emit(event, payload) {
    const set = this.listeners.get(event)
    if (!set) return
    for (const callback of set) {
      try {
        callback(payload)
      } catch (err) {
        console.warn(`CDP listener for ${event} failed:`, err)
      }
    }
  }

  close() {
    if (this.closed) return
    try {
      this.ws.close()
    } catch {
      // Ignore
    }
    this.closed = true
  }
}

module.exports = { CdpClient }
