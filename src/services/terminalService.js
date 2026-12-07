/**
 * terminalService.js
 * Manages terminal sessions (PTY instances).
 * Communicates with Electron main via window.electronAPI.terminal
 *
 * Data/exit events are broadcast to every registered listener (one per
 * TerminalPane). Listeners receive (id, payload) and can filter by id, so
 * multiple terminals can be alive at the same time.
 */

const api = window.electronAPI

// A Set (not a single slot) so every terminal pane receives its own data.
const dataListeners = new Set()
const exitListeners = new Set()

// Register global listeners once, then fan out to all subscribers.
api.terminal.onData((id, data) => {
  for (const cb of dataListeners) cb(id, data)
})
api.terminal.onExit((id, code) => {
  for (const cb of exitListeners) cb(id, code)
})

export const terminalService = {
  /**
   * Create a new terminal session
   * @param {string} id - unique session ID
   * @param {string} cwd - working directory
   * @returns {Promise<{success: boolean, shell: string}>}
   */
  async create(id, cwd, profileId) {
    return await api.terminal.create(id, cwd, profileId)
  },

  /**
   * List shell profiles available on this machine
   * @returns {Promise<Array<{id, label, shell, args}>>}
   */
  async profiles() {
    try {
      return (await api.terminal.profiles()) || []
    } catch {
      return []
    }
  },

  /**
   * Send keyboard input to a terminal session
   * @param {string} id
   * @param {string} data
   */
  input(id, data) {
    api.terminal.input(id, data)
  },

  /**
   * Resize a terminal
   * @param {string} id
   * @param {number} cols
   * @param {number} rows
   */
  async resize(id, cols, rows) {
    return await api.terminal.resize(id, cols, rows)
  },

  /**
   * Kill a terminal session
   * @param {string} id
   */
  async kill(id) {
    return await api.terminal.kill(id)
  },

  /**
   * Subscribe to output from every terminal.
   * @param {Function} cb - (id, data) => void
   * @returns {Function} unsubscribe
   */
  onData(cb) {
    dataListeners.add(cb)
    return () => dataListeners.delete(cb)
  },

  /**
   * Subscribe to process-exit events from every terminal.
   * @param {Function} cb - (id, exitCode) => void
   * @returns {Function} unsubscribe
   */
  onExit(cb) {
    exitListeners.add(cb)
    return () => exitListeners.delete(cb)
  },
}
