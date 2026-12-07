/**
 * taskService.js
 * Discovers runnable tasks for the current workspace:
 *   - npm scripts from package.json
 *   - shell/process tasks from .vscode/tasks.json
 */

import { fileService } from './fileService'

function joinPath(root, ...parts) {
  if (!root) return parts.join('/')
  const sep = root.includes('\\') ? '\\' : '/'
  const base = root.replace(/[\\/]+$/, '')
  return [base, ...parts].join(sep)
}

function parseJsonc(text) {
  // Strip // and /* */ comments plus trailing commas (best-effort).
  let out = ''
  let inString = false
  let inLineComment = false
  let inBlockComment = false
  let escaped = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    const next = text[i + 1]
    if (inLineComment) {
      if (c === '\n') { inLineComment = false; out += c }
      continue
    }
    if (inBlockComment) {
      if (c === '*' && next === '/') { inBlockComment = false; i++ }
      continue
    }
    if (inString) {
      out += c
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') { inString = true; out += c; continue }
    if (c === '/' && next === '/') { inLineComment = true; i++; continue }
    if (c === '/' && next === '*') { inBlockComment = true; i++; continue }
    out += c
  }
  out = out.replace(/,(\s*[}\]])/g, '$1')
  return JSON.parse(out)
}

async function readIfExists(path) {
  try {
    const exists = await fileService.exists(path)
    if (!exists) return null
    const { content } = await fileService.readFile(path)
    return content
  } catch {
    return null
  }
}

function buildNpmCommand(script, platform) {
  return `npm run ${script}`
}

async function getNpmTasks(projectRoot) {
  const pkgPath = joinPath(projectRoot, 'package.json')
  const raw = await readIfExists(pkgPath)
  if (!raw) return []
  let pkg
  try { pkg = JSON.parse(raw) } catch { return [] }
  const scripts = pkg.scripts || {}
  return Object.keys(scripts).map((name) => ({
    id: `npm:${name}`,
    label: `npm: ${name}`,
    type: 'npm',
    command: buildNpmCommand(name),
    detail: scripts[name],
    group: 'npm',
  }))
}

async function getTasksJsonTasks(projectRoot) {
  const tasksPath = joinPath(projectRoot, '.vscode', 'tasks.json')
  const raw = await readIfExists(tasksPath)
  if (!raw) return []
  let parsed
  try { parsed = parseJsonc(raw) } catch { return [] }
  const tasks = Array.isArray(parsed?.tasks) ? parsed.tasks : []
  return tasks.map((t, index) => {
    const label = t.label || `Task ${index + 1}`
    let command = ''
    if (t.type === 'shell' || t.type === 'process' || !t.type) {
      command = [t.command, ...(Array.isArray(t.args) ? t.args : [])]
        .filter(Boolean)
        .join(' ')
    }
    if (!command) return null
    return {
      id: `task:${label}:${index}`,
      label,
      type: 'shell',
      command,
      detail: command,
      group: 'tasks.json',
      cwd: t.options?.cwd || projectRoot,
    }
  }).filter(Boolean)
}

export const taskService = {
  /**
   * Return all discovered tasks for a workspace.
   * @param {string} projectRoot
   */
  async getTasks(projectRoot) {
    if (!projectRoot) return []
    const [npmTasks, jsonTasks] = await Promise.all([
      getNpmTasks(projectRoot),
      getTasksJsonTasks(projectRoot),
    ])
    return [...npmTasks, ...jsonTasks]
  },

  /** Run a task in a new integrated terminal. */
  runTask(task) {
    if (!task?.command) return false
    window.dispatchEvent(
      new CustomEvent('skj:terminal:run', {
        detail: { command: task.command, title: task.label, cwd: task.cwd },
      })
    )
    return true
  },
}
