const { ipcMain } = require('electron')
const fs = require('fs')
const path = require('path')
const chokidar = require('chokidar')

// Active watchers map: dirPath → watcher
const watchers = new Map()

// Types MIME des images affichables dans l'aperçu intégré.
const IMAGE_MIME_BY_EXT = {
  '.png': 'image/png',
  '.apng': 'image/apng',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
}

const MAX_IMAGE_SIZE = 25 * 1024 * 1024 // 25 Mo

function imageMimeForPath(filePath) {
  return IMAGE_MIME_BY_EXT[path.extname(String(filePath || '')).toLowerCase()] || null
}

function registerFileHandlers() {

  // ─── Read directory (recursive) ──────────────────────────────
  ipcMain.handle('fs:readDir', async (_, dirPath) => {
    try {
      return readDirRecursive(dirPath)
    } catch (err) {
      throw new Error(`Cannot read directory: ${err.message}`)
    }
  })

  // ─── Read file content ────────────────────────────────────────
  ipcMain.handle('fs:readFile', async (_, filePath) => {
    try {
      const stats = fs.statSync(filePath)
      // Limit file size to 10MB
      if (stats.size > 10 * 1024 * 1024) {
        throw new Error('File is too large (>10MB) to open in editor')
      }
      const buffer = fs.readFileSync(filePath)
      const { content, encoding } = decodeBuffer(buffer)
      return { content, size: stats.size, encoding, eol: detectEol(content) }
    } catch (err) {
      throw new Error(`Cannot read file: ${err.message}`)
    }
  })

  // ─── Read image as data URL (aperçu intégré) ──────────────────
  ipcMain.handle('fs:readImage', async (_, filePath) => {
    try {
      const mime = imageMimeForPath(filePath)
      if (!mime) {
        throw new Error("Format d'image non pris en charge")
      }
      const stats = await fs.promises.stat(filePath)
      if (!stats.isFile()) {
        throw new Error("Ce chemin n'est pas un fichier")
      }
      if (stats.size > MAX_IMAGE_SIZE) {
        throw new Error('Image trop volumineuse (>25 Mo)')
      }
      const buffer = await fs.promises.readFile(filePath)
      return {
        dataUrl: `data:${mime};base64,${buffer.toString('base64')}`,
        mime,
        size: stats.size,
        name: path.basename(filePath),
      }
    } catch (err) {
      throw new Error(`Cannot read image: ${err.message}`)
    }
  })

  // ─── Write file content ───────────────────────────────────────
  ipcMain.handle('fs:writeFile', async (_, filePath, content, options = {}) => {
    try {
      // Ensure parent directory exists
      const dir = path.dirname(filePath)
      fs.mkdirSync(dir, { recursive: true })

      const { encoding = 'UTF-8', eol } = options || {}
      let text = String(content)

      // Normalise then apply the requested end-of-line sequence.
      if (eol) {
        text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
        if (eol === 'CRLF') text = text.replace(/\n/g, '\r\n')
      }

      let buffer
      if (encoding === 'UTF-8 with BOM') {
        buffer = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')])
      } else if (encoding === 'UTF-16 LE') {
        buffer = Buffer.from(text, 'utf16le')
      } else {
        buffer = Buffer.from(text, 'utf8')
      }

      fs.writeFileSync(filePath, buffer)
      return { success: true }
    } catch (err) {
      throw new Error(`Cannot write file: ${err.message}`)
    }
  })

  // ─── Create new file ──────────────────────────────────────────
  ipcMain.handle('fs:createFile', async (_, filePath) => {
    try {
      if (fs.existsSync(filePath)) {
        throw new Error('File already exists')
      }
      const dir = path.dirname(filePath)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(filePath, '', 'utf8')
      return { success: true }
    } catch (err) {
      throw new Error(`Cannot create file: ${err.message}`)
    }
  })

  // ─── Create new folder ────────────────────────────────────────
  ipcMain.handle('fs:createFolder', async (_, folderPath) => {
    try {
      if (fs.existsSync(folderPath)) {
        throw new Error('Folder already exists')
      }
      fs.mkdirSync(folderPath, { recursive: true })
      return { success: true }
    } catch (err) {
      throw new Error(`Cannot create folder: ${err.message}`)
    }
  })

  // ─── Rename file or folder ────────────────────────────────────
  ipcMain.handle('fs:rename', async (_, oldPath, newPath) => {
    try {
      if (!fs.existsSync(oldPath)) {
        throw new Error('Source does not exist')
      }
      if (fs.existsSync(newPath)) {
        throw new Error('A file or folder with that name already exists')
      }
      fs.renameSync(oldPath, newPath)
      return { success: true }
    } catch (err) {
      throw new Error(`Cannot rename: ${err.message}`)
    }
  })

  // ─── Delete file or folder ────────────────────────────────────
  ipcMain.handle('fs:delete', async (_, targetPath, isDir) => {
    try {
      if (!fs.existsSync(targetPath)) {
        throw new Error('Target does not exist')
      }
      if (isDir) {
        fs.rmSync(targetPath, { recursive: true, force: true })
      } else {
        fs.unlinkSync(targetPath)
      }
      return { success: true }
    } catch (err) {
      throw new Error(`Cannot delete: ${err.message}`)
    }
  })

  // ─── Check existence ──────────────────────────────────────────
  ipcMain.handle('fs:exists', async (_, targetPath) => {
    return fs.existsSync(targetPath)
  })

  // ─── Stat ─────────────────────────────────────────────────────
  ipcMain.handle('fs:stat', async (_, targetPath) => {
    try {
      const s = fs.statSync(targetPath)
      return {
        isDirectory: s.isDirectory(),
        isFile: s.isFile(),
        size: s.size,
        mtime: s.mtime.toISOString(),
      }
    } catch (err) {
      throw new Error(`Cannot stat: ${err.message}`)
    }
  })

  // ─── Watch directory ──────────────────────────────────────────
  ipcMain.handle('fs:watchDir', async (event, dirPath) => {
    if (watchers.has(dirPath)) return { success: true }
    const watcher = chokidar.watch(dirPath, {
      ignored: /(^|[/\\])\..|(node_modules)/,
      persistent: true,
      ignoreInitial: true,
      depth: 10,
    })
    const sender = event.sender
    const emit = (type, filePath) => {
      if (!sender.isDestroyed()) {
        sender.send('fs:fileChange', { type, path: filePath })
      }
    }
    watcher.on('add', (p) => emit('add', p))
    watcher.on('unlink', (p) => emit('unlink', p))
    watcher.on('addDir', (p) => emit('addDir', p))
    watcher.on('unlinkDir', (p) => emit('unlinkDir', p))
    watcher.on('change', (p) => emit('change', p))
    watchers.set(dirPath, watcher)
    return { success: true }
  })

  // ─── Unwatch directory ────────────────────────────────────────
  ipcMain.handle('fs:unwatchDir', async (_, dirPath) => {
    const watcher = watchers.get(dirPath)
    if (watcher) {
      await watcher.close()
      watchers.delete(dirPath)
    }
    return { success: true }
  })

  // ─── Search Files ─────────────────────────────────────────────
  ipcMain.handle('fs:search', async (_, dirPath, query, options = {}) => {
    try {
      if (!query || query.trim() === '') return { results: [], truncated: false }
      return searchFilesRecursive(dirPath, query, options)
    } catch (err) {
      throw new Error(`Search failed: ${err.message}`)
    }
  })

  // ─── Replace in files ─────────────────────────────────────────
  ipcMain.handle('fs:replace', async (_, dirPath, query, replacement, options = {}) => {
    try {
      if (!query || query.trim() === '') {
        return { success: false, error: 'Empty search query.' }
      }
      return replaceInFiles(dirPath, query, replacement, options)
    } catch (err) {
      return { success: false, error: err.message }
    }
  })
}

// ─── Search / replace helpers ──────────────────────────────────

function decodeBuffer(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { content: buffer.slice(3).toString('utf8'), encoding: 'UTF-8 with BOM' }
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { content: buffer.slice(2).toString('utf16le'), encoding: 'UTF-16 LE' }
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.from(buffer.slice(2))
    for (let i = 0; i + 1 < swapped.length; i += 2) {
      const tmp = swapped[i]
      swapped[i] = swapped[i + 1]
      swapped[i + 1] = tmp
    }
    return { content: swapped.toString('utf16le'), encoding: 'UTF-16 BE' }
  }
  return { content: buffer.toString('utf8'), encoding: 'UTF-8' }
}

function detectEol(content) {
  return content.includes('\r\n') ? 'CRLF' : 'LF'
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Convert a glob pattern to a RegExp. */
function globToRegExp(glob) {
  let out = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*') {
      if (glob[i + 1] === '*') {
        // `**/` matches zero or more path segments.
        if (glob[i + 2] === '/') {
          out += '(?:.*/)?'
          i += 2
        } else {
          out += '.*'
          i += 1
        }
      } else {
        out += '[^/]*'
      }
    } else if (c === '?') {
      out += '[^/]'
    } else if ('\\^$+.|()[]{}'.includes(c)) {
      out += '\\' + c
    } else {
      out += c
    }
  }
  return new RegExp(`^${out}$`, 'i')
}

function compileGlobs(value) {
  if (!value) return null
  const patterns = String(value)
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map(globToRegExp)
  if (patterns.length === 0) return null
  return (relPath) => patterns.some((re) => re.test(relPath))
}

function buildMatcher(query, options) {
  let source = options.regex ? query : escapeRegExp(query)
  if (options.wholeWord) source = `\\b(?:${source})\\b`
  const flags = `g${options.caseSensitive ? '' : 'i'}`
  return new RegExp(source, flags)
}

function shouldSkipDir(name) {
  return (
    name === 'node_modules' ||
    name === '.git' ||
    name === 'dist' ||
    name === 'build' ||
    name === '.next' ||
    name === '.cache'
  )
}

function isProbablyBinary(content) {
  return content.indexOf('\0') !== -1
}

function countMatches(matcher, text) {
  let count = 0
  matcher.lastIndex = 0
  let m
  while ((m = matcher.exec(text)) !== null) {
    count++
    if (m[0].length === 0) matcher.lastIndex++
    if (count > 100000) break
  }
  return count
}

/**
 * Recursively search files with regex/case/whole-word/glob options.
 */
function searchFilesRecursive(dirPath, query, options = {}) {
  const maxResults = Math.min(Number(options.maxResults) || 2000, 20000)
  const matcher = buildMatcher(query, options)
  const include = compileGlobs(options.include)
  const exclude = compileGlobs(options.exclude)
  const results = []
  let truncated = false
  const root = dirPath

  const walk = (current, depth) => {
    if (truncated || depth > 15) return
    let entries
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (truncated) return
      const fullPath = path.join(current, entry.name)
      const relPath = path.relative(root, fullPath).replace(/\\/g, '/')

      if (entry.isDirectory()) {
        if (shouldSkipDir(entry.name)) continue
        if (entry.name.startsWith('.') && entry.name !== '.env') continue
        walk(fullPath, depth + 1)
        continue
      }

      if (entry.name.startsWith('.') && entry.name !== '.env') continue
      if (include && !include(relPath)) continue
      if (exclude && exclude(relPath)) continue

      let stats
      try {
        stats = fs.statSync(fullPath)
      } catch {
        continue
      }
      if (stats.size > 5 * 1024 * 1024) continue

      let content
      try {
        content = fs.readFileSync(fullPath, 'utf8')
      } catch {
        continue
      }
      if (isProbablyBinary(content)) continue

      const lines = content.split('\n')
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        matcher.lastIndex = 0
        let m
        while ((m = matcher.exec(line)) !== null) {
          results.push({
            path: fullPath,
            relativePath: relPath,
            line: i + 1,
            column: m.index + 1,
            content: line.length > 300 ? line.slice(0, 300) : line,
            match: m[0],
          })
          if (results.length >= maxResults) {
            truncated = true
            return
          }
          if (m[0].length === 0) matcher.lastIndex++
        }
      }
    }
  }

  walk(dirPath, 0)
  return { results, truncated }
}

/**
 * Replace every match across the tree. Returns per-file counts.
 */
function replaceInFiles(dirPath, query, replacement, options = {}) {
  const matcher = buildMatcher(query, options)
  const include = compileGlobs(options.include)
  const exclude = compileGlobs(options.exclude)
  const root = dirPath
  const filesChanged = []
  let totalReplacements = 0

  const walk = (current, depth) => {
    if (depth > 15) return
    let entries
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      const fullPath = path.join(current, entry.name)
      const relPath = path.relative(root, fullPath).replace(/\\/g, '/')

      if (entry.isDirectory()) {
        if (shouldSkipDir(entry.name)) continue
        if (entry.name.startsWith('.') && entry.name !== '.env') continue
        walk(fullPath, depth + 1)
        continue
      }

      if (entry.name.startsWith('.') && entry.name !== '.env') continue
      if (include && !include(relPath)) continue
      if (exclude && exclude(relPath)) continue

      let stats
      try {
        stats = fs.statSync(fullPath)
      } catch {
        continue
      }
      if (stats.size > 5 * 1024 * 1024) continue

      let content
      try {
        content = fs.readFileSync(fullPath, 'utf8')
      } catch {
        continue
      }
      if (isProbablyBinary(content)) continue

      const count = countMatches(matcher, content)
      if (count === 0) continue

      matcher.lastIndex = 0
      const next = content.replace(matcher, replacement)
      if (next === content) continue

      try {
        fs.writeFileSync(fullPath, next, 'utf8')
        filesChanged.push({ path: fullPath, relativePath: relPath, replacements: count })
        totalReplacements += count
      } catch {
        /* ignore unwritable files */
      }
    }
  }

  walk(dirPath, 0)
  return { success: true, filesChanged, totalReplacements }
}

/**
 * Recursively reads a directory and returns a tree structure.
 */
function readDirRecursive(dirPath, depth = 0) {
  if (depth > 10) return []
  const entries = fs.readdirSync(dirPath, { withFileTypes: true })

  return entries
    .filter(e => !e.name.startsWith('.') || e.name === '.env') // allow .env
    .filter(e => e.name !== 'node_modules' && e.name !== '.git') // exclude node_modules and .git
    .sort((a, b) => {
      // Folders first, then files, both alphabetical
      if (a.isDirectory() && !b.isDirectory()) return -1
      if (!a.isDirectory() && b.isDirectory()) return 1
      return a.name.localeCompare(b.name)
    })
    .map(entry => {
      const fullPath = path.join(dirPath, entry.name)
      const isDir = entry.isDirectory()
      const node = {
        name: entry.name,
        path: fullPath,
        isDir,
      }
      if (isDir) {
        try {
          node.children = readDirRecursive(fullPath, depth + 1)
        } catch {
          node.children = []
          node.error = true
        }
      }
      return node
    })
}

module.exports = { registerFileHandlers }
