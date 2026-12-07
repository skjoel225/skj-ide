/**
 * Pragmatic Node.js debugger built on the V8 inspector protocol.
 *
 * Supports launching a Node program with --inspect-brk or attaching to an
 * existing inspector URL. Breakpoints are set by URL, so they also apply to
 * scripts that are loaded after the session started.
 */
const { spawn } = require('child_process')
const net = require('net')
const { pathToFileURL, fileURLToPath } = require('url')
const { CdpClient } = require('./cdpClient')

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

function filePathToUrl(filePath) {
  try {
    return pathToFileURL(filePath).href
  } catch {
    return String(filePath).replace(/\\/g, '/')
  }
}

function urlToFilePath(url) {
  if (!url) return ''
  try {
    if (url.startsWith('file://')) return fileURLToPath(url)
  } catch {
    // Fall through
  }
  return url
}

function formatRemoteObject(obj) {
  if (!obj) return 'undefined'
  if (obj.type === 'undefined') return 'undefined'
  if (obj.type === 'string') return obj.value
  if ('value' in obj) {
    try {
      return typeof obj.value === 'object' ? JSON.stringify(obj.value) : String(obj.value)
    } catch {
      return String(obj.value)
    }
  }
  if (obj.unserializableValue) return obj.unserializableValue
  if (obj.description) return obj.description
  return obj.type
}

class NodeDebugger {
  constructor(emit) {
    this.emit = emit
    this.cdp = null
    this.child = null
    this.running = false
    this.paused = false
    this.breakpoints = new Map() // filePath -> [lines]
    this.breakpointIds = new Map() // url -> [breakpointId]
    this.lastPaused = null
  }

  async launch(options = {}) {
    await this.disconnect(true)

    if (!options.program) throw new Error('No program specified in the launch configuration.')
    const port = await getFreePort()
    const runtime = options.runtimeExecutable || 'node'
    const runtimeArgs = Array.isArray(options.runtimeArgs) ? options.runtimeArgs : []
    const programArgs = Array.isArray(options.args) ? options.args : []
    const inspectFlag = `--inspect-brk=127.0.0.1:${port}`

    const child = spawn(runtime, [inspectFlag, ...runtimeArgs, options.program, ...programArgs], {
      cwd: options.cwd || process.cwd(),
      env: { ...process.env, ...(options.env || {}) },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    this.child = child

    child.stdout.on('data', (data) => {
      this.emit({ type: 'output', level: 'stdout', text: String(data) })
    })
    child.stderr.on('data', (data) => {
      const text = String(data)
      // Hide the inspector banner from the debug console.
      if (/Debugger listening on|For help, see:|Debugger attached/.test(text)) return
      this.emit({ type: 'output', level: 'stderr', text })
    })
    child.on('exit', (code, signal) => {
      const wasRunning = this.running
      this.running = false
      this.paused = false
      this.emit({ type: 'output', level: 'system', text: `Process exited with code ${code}${signal ? ` (${signal})` : ''}.` })
      if (wasRunning) this.emit({ type: 'terminated', exitCode: code })
      this.cdp?.close()
      this.cdp = null
    })

    const wsUrl = await this.waitForInspector(child)
    this.cdp = new CdpClient(wsUrl)
    await this.cdp.ready
    this.wireEvents()
    await this.cdp.send('Debugger.enable')
    await this.cdp.send('Runtime.enable')
    await this.applyAllBreakpoints()

    this.running = true
    this.emit({ type: 'started', pid: child.pid, port })

    if (options.stopOnEntry) {
      // Break on the first line of the entry program.
      try {
        await this.cdp.send('Debugger.setBreakpointByUrl', {
          url: filePathToUrl(options.program),
          lineNumber: 0,
          columnNumber: 0,
        })
      } catch {
        // Non-fatal: execution will still start.
      }
    }
    // --inspect-brk waits for this call before running user code.
    await this.cdp.send('Runtime.runIfWaitingForDebugger')
    return { success: true, port, pid: child.pid }
  }

  async attach(options = {}) {
    await this.disconnect(true)
    let wsUrl = options.url
    if (!wsUrl) {
      const port = options.port || 9229
      const res = await fetch(`http://127.0.0.1:${port}/json/list`).catch(() => null)
      if (!res || !res.ok) throw new Error(`No inspector listening on port ${port}.`)
      const targets = await res.json()
      wsUrl = targets?.[0]?.webSocketDebuggerUrl
      if (!wsUrl) throw new Error('No debuggable target found.')
    }
    this.cdp = new CdpClient(wsUrl)
    await this.cdp.ready
    this.wireEvents()
    await this.cdp.send('Debugger.enable')
    await this.cdp.send('Runtime.enable')
    await this.applyAllBreakpoints()
    this.running = true
    this.emit({ type: 'started', attached: true })
    return { success: true, url: wsUrl }
  }

  waitForInspector(child) {
    return new Promise((resolve, reject) => {
      let buffer = ''
      const timer = setTimeout(() => {
        cleanup()
        reject(new Error('Timed out waiting for the Node inspector. Is Node installed?'))
      }, 12000)
      const onData = (data) => {
        buffer += String(data)
        const match = buffer.match(/Debugger listening on (ws:\/\/\S+)/)
        if (match) {
          cleanup()
          resolve(match[1])
        }
      }
      const onExit = (code) => {
        cleanup()
        reject(new Error(`Process exited before the debugger attached (code ${code}).`))
      }
      const cleanup = () => {
        clearTimeout(timer)
        child.stderr.off('data', onData)
        child.off('exit', onExit)
      }
      child.stderr.on('data', onData)
      child.on('exit', onExit)
    })
  }

  wireEvents() {
    const cdp = this.cdp
    if (!cdp) return

    cdp.on('Debugger.paused', (params) => {
      this.paused = true
      this.lastPaused = params
      const callFrames = (params.callFrames || []).map((frame) => ({
        id: frame.callFrameId,
        functionName: frame.functionName || '(anonymous)',
        url: frame.url,
        filePath: urlToFilePath(frame.url),
        line: frame.location.lineNumber + 1,
        column: frame.location.columnNumber + 1,
        scopes: (frame.scopeChain || []).map((scope) => ({
          type: scope.type,
          name: scope.name || scope.type,
          objectId: scope.object?.objectId,
        })),
      }))
      this.emit({
        type: 'paused',
        reason: params.reason,
        hitBreakpoints: params.hitBreakpoints || [],
        callFrames,
      })
    })

    cdp.on('Debugger.resumed', () => {
      this.paused = false
      this.emit({ type: 'resumed' })
    })

    cdp.on('Runtime.consoleAPICalled', (params) => {
      const text = (params.args || []).map(formatRemoteObject).join(' ')
      this.emit({ type: 'output', level: params.type || 'log', text })
    })

    cdp.on('Runtime.exceptionThrown', (params) => {
      const details = params.exceptionDetails || {}
      const text = details.exception?.description || details.text || 'Uncaught exception'
      this.emit({ type: 'output', level: 'error', text })
    })

    cdp.on('close', () => {
      if (this.running && !this.child) {
        this.running = false
        this.emit({ type: 'terminated' })
      }
    })
  }

  async applyAllBreakpoints() {
    if (!this.cdp) return
    for (const [filePath, lines] of this.breakpoints.entries()) {
      await this.applyBreakpoints(filePath, lines)
    }
  }

  async applyBreakpoints(filePath, lines) {
    const url = filePathToUrl(filePath)
    const previous = this.breakpointIds.get(url) || []
    if (this.cdp) {
      for (const breakpointId of previous) {
        await this.cdp.send('Debugger.removeBreakpoint', { breakpointId }).catch(() => {})
      }
    }
    const ids = []
    if (this.cdp) {
      for (const line of lines) {
        try {
          const result = await this.cdp.send('Debugger.setBreakpointByUrl', {
            url,
            lineNumber: Math.max(0, Number(line) - 1),
            columnNumber: 0,
          })
          if (result?.breakpointId) ids.push(result.breakpointId)
        } catch (err) {
          this.emit({ type: 'output', level: 'error', text: `Breakpoint failed at ${filePath}:${line}: ${err.message}` })
        }
      }
    }
    this.breakpointIds.set(url, ids)
  }

  async setBreakpoints(filePath, lines) {
    if (!filePath) return { success: false }
    const clean = Array.from(new Set((lines || []).map((n) => Number(n)).filter((n) => n > 0))).sort((a, b) => a - b)
    this.breakpoints.set(filePath, clean)
    await this.applyBreakpoints(filePath, clean)
    return { success: true, lines: clean }
  }

  async resume() {
    if (!this.cdp) return { success: false }
    await this.cdp.send('Debugger.resume')
    return { success: true }
  }

  async pause() {
    if (!this.cdp) return { success: false }
    await this.cdp.send('Debugger.pause')
    return { success: true }
  }

  async stepOver() {
    if (!this.cdp) return { success: false }
    await this.cdp.send('Debugger.stepOver')
    return { success: true }
  }

  async stepInto() {
    if (!this.cdp) return { success: false }
    await this.cdp.send('Debugger.stepInto')
    return { success: true }
  }

  async stepOut() {
    if (!this.cdp) return { success: false }
    await this.cdp.send('Debugger.stepOut')
    return { success: true }
  }

  async getProperties(objectId) {
    if (!this.cdp || !objectId) return []
    try {
      const result = await this.cdp.send('Runtime.getProperties', {
        objectId,
        ownProperties: true,
        accessorPropertiesOnly: false,
        generatePreview: true,
      })
      return (result?.result || [])
        .filter((prop) => prop && prop.name && !prop.name.startsWith('__'))
        .map((prop) => ({
          name: prop.name,
          type: prop.value?.type || prop.get?.type || 'undefined',
          value: prop.value ? formatRemoteObject(prop.value) : prop.get ? '(...)' : 'undefined',
          objectId: prop.value?.objectId || null,
          hasChildren: !!(prop.value?.objectId && (prop.value.type === 'object' || prop.value.type === 'function')),
        }))
    } catch (err) {
      this.emit({ type: 'output', level: 'error', text: `Cannot read properties: ${err.message}` })
      return []
    }
  }

  async evaluate(expression, callFrameId) {
    if (!this.cdp) return { success: false, value: '' }
    try {
      const result = callFrameId
        ? await this.cdp.send('Debugger.evaluateOnCallFrame', {
            callFrameId,
            expression,
            generatePreview: true,
            returnByValue: false,
          })
        : await this.cdp.send('Runtime.evaluate', {
            expression,
            generatePreview: true,
            returnByValue: false,
          })
      const remote = result?.result
      return {
        success: !result?.exceptionDetails,
        value: formatRemoteObject(remote),
        type: remote?.type,
        objectId: remote?.objectId || null,
      }
    } catch (err) {
      return { success: false, value: err.message }
    }
  }

  async disconnect(killChild = true) {
    const cdp = this.cdp
    this.cdp = null
    if (cdp) {
      try {
        await cdp.send('Debugger.disable')
      } catch {
        // Ignore
      }
      cdp.close()
    }
    if (this.child) {
      const child = this.child
      this.child = null
      if (killChild) {
        try {
          child.kill()
        } catch {
          // Ignore
        }
      }
    }
    this.running = false
    this.paused = false
    this.lastPaused = null
    this.breakpointIds.clear()
    return { success: true }
  }
}

module.exports = { NodeDebugger, filePathToUrl }
