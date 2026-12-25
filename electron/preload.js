const { contextBridge, ipcRenderer, webUtils } = require('electron')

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
    setZoom: (factor) => ipcRenderer.send('window:setZoom', factor),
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
    openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
    showItemInFolder: (path) => ipcRenderer.invoke('shell:showItemInFolder', path),
    openCredentialManager: () => ipcRenderer.invoke('shell:openCredentialManager'),
  },

  // Chemins réels des fichiers déposés depuis Windows (drag & drop).
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  },

  // ─── Notifications système ────────────────────────────────────────
  notifications: {
    show: (payload) => ipcRenderer.invoke('notifications:show', payload),
  },

  // ─── Collaboration (lien d'invitation skj-ide://join/CODE) ────────
  collab: {
    onJoinLink: (cb) => {
      const handler = (_event, url) => cb(url)
      ipcRenderer.on('collab:join-link', handler)
      return () => ipcRenderer.removeListener('collab:join-link', handler)
    },
  },

  // ─── Clipboard ─────────────────────────────────────────────────
  clipboard: {
    readText: () => ipcRenderer.invoke('clipboard:readText'),
    writeText: (text) => ipcRenderer.invoke('clipboard:writeText', text),
  },

  // ─── File System ───────────────────────────────────────────────
  fs: {
    readDir: (dirPath) => ipcRenderer.invoke('fs:readDir', dirPath),
    readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
    readImage: (filePath) => ipcRenderer.invoke('fs:readImage', filePath),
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

  // ─── Migration ──────────────────────────────────────────────────
  migration: {
    detect: () => ipcRenderer.invoke('migration:detect'),
    analyze: (installationId) => ipcRenderer.invoke('migration:analyze', installationId),
    execute: (analysis, workspace) => ipcRenderer.invoke('migration:execute', analysis, workspace),
    history: () => ipcRenderer.invoke('migration:history'),
    rollback: (checkpointId, workspace) => ipcRenderer.invoke('migration:rollback', checkpointId, workspace)
  },

  // ─── Fournisseurs IA (explication automatique des erreurs du terminal) ──
  // Les canaux IPC gardent le préfixe « groq: » pour la compatibilité mais
  // gèrent désormais Groq, OpenAI, Anthropic et Ollama local.
  groq: {
    getConfig: () => ipcRenderer.invoke('groq:getConfig'),
    saveKey: (key, provider) => ipcRenderer.invoke('groq:saveKey', key, provider),
    clearKey: (provider) => ipcRenderer.invoke('groq:clearKey', provider),
    setModel: (model, provider) => ipcRenderer.invoke('groq:setModel', model, provider),
    setProvider: (provider) => ipcRenderer.invoke('groq:setProvider', provider),
    setLanguage: (language) => ipcRenderer.invoke('groq:setLanguage', language),
    setBaseUrl: (baseUrl) => ipcRenderer.invoke('groq:setBaseUrl', baseUrl),
    setAutoExplain: (enabled) => ipcRenderer.invoke('groq:setAutoExplain', enabled),
    testKey: (key, provider) => ipcRenderer.invoke('groq:testKey', key, provider),
    explain: (payload) => ipcRenderer.invoke('groq:explain', payload),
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
    clone: (url, parentDir) => ipcRenderer.invoke('git:clone', url, parentDir),
    stagePatch: (projectRoot, patch, options) => ipcRenderer.invoke('git:stagePatch', projectRoot, patch, options),
    graph: (projectRoot, limit) => ipcRenderer.invoke('git:graph', projectRoot, limit),
    tags: (projectRoot) => ipcRenderer.invoke('git:tags', projectRoot),
    createTag: (projectRoot, name) => ipcRenderer.invoke('git:createTag', projectRoot, name),
    deleteTag: (projectRoot, name) => ipcRenderer.invoke('git:deleteTag', projectRoot, name),
    stashPush: (projectRoot, message) => ipcRenderer.invoke('git:stashPush', projectRoot, message),
    stashList: (projectRoot) => ipcRenderer.invoke('git:stashList', projectRoot),
    stashPop: (projectRoot, ref) => ipcRenderer.invoke('git:stashPop', projectRoot, ref),
    stashDrop: (projectRoot, ref) => ipcRenderer.invoke('git:stashDrop', projectRoot, ref),
    resolveConflict: (projectRoot, filePath, strategy) => ipcRenderer.invoke('git:resolveConflict', projectRoot, filePath, strategy),
    blame: (projectRoot, filePath) => ipcRenderer.invoke('git:blame', projectRoot, filePath),
    githubRepo: (projectRoot) => ipcRenderer.invoke('git:githubRepo', projectRoot),
  },

  // ─── GitHub (issues & pull requests publiques) ────────────────────
  github: {
    list: (projectRoot) => ipcRenderer.invoke('github:list', projectRoot),
  },

  // ─── Historique local des fichiers (instantanés) ──────────────────
  history: {
    record: (filePath, content) => ipcRenderer.invoke('history:record', filePath, content),
    list: (filePath) => ipcRenderer.invoke('history:list', filePath),
    read: (filePath, id) => ipcRenderer.invoke('history:read', filePath, id),
    clear: (filePath) => ipcRenderer.invoke('history:clear', filePath),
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
