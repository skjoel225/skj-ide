const { contextBridge, ipcRenderer } = require('electron')

/**
 * Secure bridge between Renderer (React) and Main process (Node.js).
 * All exposed methods go through IPC — no direct Node access from renderer.
 *
 * Architecture:
 *   React → window.electronAPI.xxx() → ipcRenderer.invoke() → main.js handler → fs/pty
 */
contextBridge.exposeInMainWorld('electronAPI', {
  // ─── Window Controls ───────────────────────────────────────────
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
    new: () => ipcRenderer.send('window:new'),
    onMaximized: (cb) => ipcRenderer.on('window:maximized', (_, val) => cb(val)),
  },

  // ─── Dialogs ───────────────────────────────────────────────────
  dialog: {
    openFolder: () => ipcRenderer.invoke('dialog:openFolder'),
    openFile: () => ipcRenderer.invoke('dialog:openFile'),
    saveFile: (defaultPath) => ipcRenderer.invoke('dialog:saveFile', defaultPath),
  },

  // ─── Shell ─────────────────────────────────────────────────────
  shell: {
    openPath: (path) => ipcRenderer.invoke('shell:openPath', path),
  },

  // ─── File System ───────────────────────────────────────────────
  fs: {
    readDir: (dirPath) => ipcRenderer.invoke('fs:readDir', dirPath),
    readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
    writeFile: (filePath, content, options) => ipcRenderer.invoke('fs:writeFile', filePath, content, options),
    createFile: (filePath) => ipcRenderer.invoke('fs:createFile', filePath),
    createFolder: (folderPath) => ipcRenderer.invoke('fs:createFolder', folderPath),
    rename: (oldPath, newPath) => ipcRenderer.invoke('fs:rename', oldPath, newPath),
    delete: (targetPath, isDir) => ipcRenderer.invoke('fs:delete', targetPath, isDir),
    exists: (targetPath) => ipcRenderer.invoke('fs:exists', targetPath),
    stat: (targetPath) => ipcRenderer.invoke('fs:stat', targetPath),
    watchDir: (dirPath) => ipcRenderer.invoke('fs:watchDir', dirPath),
    unwatchDir: (dirPath) => ipcRenderer.invoke('fs:unwatchDir', dirPath),
    search: (dirPath, query, options) => ipcRenderer.invoke('fs:search', dirPath, query, options),
    replace: (dirPath, query, replacement, options) => ipcRenderer.invoke('fs:replace', dirPath, query, replacement, options),
    onFileChange: (cb) => ipcRenderer.on('fs:fileChange', (_, event) => cb(event)),
  },

  // ─── Terminal ──────────────────────────────────────────────────
  terminal: {
    create: (id, cwd, profileId) => ipcRenderer.invoke('terminal:create', id, cwd, profileId),
    profiles: () => ipcRenderer.invoke('terminal:profiles'),
    input: (id, data) => ipcRenderer.send('terminal:input', id, data),
    resize: (id, cols, rows) => ipcRenderer.invoke('terminal:resize', id, cols, rows),
    kill: (id) => ipcRenderer.invoke('terminal:kill', id),
    onData: (cb) => ipcRenderer.on('terminal:data', (_, id, data) => cb(id, data)),
    onExit: (cb) => ipcRenderer.on('terminal:exit', (_, id, code) => cb(id, code)),
  },

  // ─── AI ────────────────────────────────────────────────────────
  ai: {
    sendMessage: (messages) => ipcRenderer.invoke('ai:sendMessage', messages),
    testConnection: () => ipcRenderer.invoke('ai:testConnection'),
    runAgent: (messages, workspace, sessionId) => ipcRenderer.invoke('ai:runAgent', messages, workspace, sessionId),
    
    startTask: (taskDescription, workspacePath) => ipcRenderer.invoke('ai:startTask', taskDescription, workspacePath),
    stopTask: () => ipcRenderer.invoke('ai:stopTask'),
    onOrchestratorEvent: (callback) => ipcRenderer.on('orchestrator:event', (event, data) => callback(data)),
    rollback: (checkpointId, workspace) => ipcRenderer.invoke('ai:rollback', checkpointId, workspace),

    // Events
    onOrchestratorStatus: (cb) => ipcRenderer.on('ai:orchestrator-status', (_, data) => cb(data)),
    onAgentStatus: (cb) => ipcRenderer.on('agent:status', (_, data) => cb(data)),
    onAgentMessageChunk: (cb) => ipcRenderer.on('agent:message-chunk', (_, data) => cb(data)),
    onRequestPermission: (cb) => ipcRenderer.on('ai:request-permission', (_, data) => cb(data)),
    sendPermissionResponse: (id, allowed) => ipcRenderer.send('agent:permission-response', { id, allowed }),
    onFileChanged: (cb) => ipcRenderer.on('agent:file-changed', (_, data) => cb(data)),
    
    // Cleanup listeners
    removeAllListeners: () => {
      ipcRenderer.removeAllListeners('ai:orchestrator-status');
      ipcRenderer.removeAllListeners('agent:status');
      ipcRenderer.removeAllListeners('ai:request-permission');
      ipcRenderer.removeAllListeners('agent:file-changed');
    }
  },

  // ─── Migration ──────────────────────────────────────────────────
  migration: {
    detect: () => ipcRenderer.invoke('migration:detect'),
    analyze: (installationId) => ipcRenderer.invoke('migration:analyze', installationId),
    execute: (analysis, workspace) => ipcRenderer.invoke('migration:execute', analysis, workspace),
    history: () => ipcRenderer.invoke('migration:history')
  },

  // ─── Updates ──────────────────────────────────────────────────────
  updater: {
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    onChecking: (cb) => ipcRenderer.on('update:checking', () => cb()),
    onAvailable: (cb) => ipcRenderer.on('update:available', (_, info) => cb(info)),
    onNotAvailable: (cb) => ipcRenderer.on('update:not-available', (_, info) => cb(info)),
    onError: (cb) => ipcRenderer.on('update:error', (_, err) => cb(err)),
    onProgress: (cb) => ipcRenderer.on('update:progress', (_, progressObj) => cb(progressObj)),
    onDownloaded: (cb) => ipcRenderer.on('update:downloaded', (_, info) => cb(info)),
  },

  // ─── Git ──────────────────────────────────────────────────────────
  git: {
    isRepo: (projectRoot) => ipcRenderer.invoke('git:isRepo', projectRoot),
    status: (projectRoot) => ipcRenderer.invoke('git:status', projectRoot),
    stage: (projectRoot, paths) => ipcRenderer.invoke('git:stage', projectRoot, paths),
    unstage: (projectRoot, paths) => ipcRenderer.invoke('git:unstage', projectRoot, paths),
    stageAll: (projectRoot) => ipcRenderer.invoke('git:stageAll', projectRoot),
    unstageAll: (projectRoot) => ipcRenderer.invoke('git:unstageAll', projectRoot),
    commit: (projectRoot, message, options) => ipcRenderer.invoke('git:commit', projectRoot, message, options),
    diff: (projectRoot, filePath, options) => ipcRenderer.invoke('git:diff', projectRoot, filePath, options),
    log: (projectRoot, limit) => ipcRenderer.invoke('git:log', projectRoot, limit),
    showFile: (projectRoot, filePath, rev) => ipcRenderer.invoke('git:showFile', projectRoot, filePath, rev),
    branches: (projectRoot) => ipcRenderer.invoke('git:branches', projectRoot),
    checkout: (projectRoot, branch, options) => ipcRenderer.invoke('git:checkout', projectRoot, branch, options),
    init: (projectRoot) => ipcRenderer.invoke('git:init', projectRoot),
    pull: (projectRoot) => ipcRenderer.invoke('git:pull', projectRoot),
    push: (projectRoot) => ipcRenderer.invoke('git:push', projectRoot),
    fetch: (projectRoot) => ipcRenderer.invoke('git:fetch', projectRoot),
  },

  // ─── Formatter ────────────────────────────────────────────────────
  format: {
    document: (payload) => ipcRenderer.invoke('format:document', payload),
    canFormat: (filePath, language) => ipcRenderer.invoke('format:canFormat', filePath, language),
    supportedExtensions: () => ipcRenderer.invoke('format:supportedExtensions'),
  },

  // ─── Linter ───────────────────────────────────────────────────────
  lint: {
    document: (payload) => ipcRenderer.invoke('lint:document', payload),
  },

  // ─── Debugger ─────────────────────────────────────────────────────
  debug: {
    getConfigs: (cwd) => ipcRenderer.invoke('debug:getConfigs', cwd),
    start: (payload) => ipcRenderer.invoke('debug:start', payload),
    attach: (payload) => ipcRenderer.invoke('debug:attach', payload),
    setBreakpoints: (filePath, lines) => ipcRenderer.invoke('debug:setBreakpoints', filePath, lines),
    resume: () => ipcRenderer.invoke('debug:resume'),
    pause: () => ipcRenderer.invoke('debug:pause'),
    stepOver: () => ipcRenderer.invoke('debug:stepOver'),
    stepInto: () => ipcRenderer.invoke('debug:stepInto'),
    stepOut: () => ipcRenderer.invoke('debug:stepOut'),
    properties: (objectId) => ipcRenderer.invoke('debug:properties', objectId),
    evaluate: (expression, callFrameId) => ipcRenderer.invoke('debug:evaluate', expression, callFrameId),
    stop: () => ipcRenderer.invoke('debug:stop'),
    onEvent: (cb) => ipcRenderer.on('debug:event', (_, event) => cb(event)),
    removeAllListeners: () => ipcRenderer.removeAllListeners('debug:event'),
  },

  // ─── Extensions ───────────────────────────────────────────────────
  extensions: {
    getInstalled: () => ipcRenderer.invoke('extensions:getInstalled'),
    installVSIX: (filePath) => ipcRenderer.invoke('extensions:installVSIX', filePath),
    search: (query) => ipcRenderer.invoke('extensions:search', query),
    installFromMarketplace: (url) => ipcRenderer.invoke('extensions:installFromMarketplace', url),
    uninstall: (id) => ipcRenderer.invoke('extensions:uninstall', id),
    enable: (id) => ipcRenderer.invoke('extensions:enable', id),
    disable: (id) => ipcRenderer.invoke('extensions:disable', id),
    getLocalReadme: (id) => ipcRenderer.invoke('extensions:getLocalReadme', id),
    getMarketplaceReadme: (url) => ipcRenderer.invoke('extensions:getMarketplaceReadme', url),
  }
})
