/**
 * ESLint integration.
 *
 * ESLint is intentionally resolved from the user's project (not bundled with
 * the IDE) so the rules and plugins configured in that project are honoured.
 * When the project has no ESLint installation the caller receives
 * `{ available: false }` and the editor simply keeps Monaco's diagnostics.
 */
const path = require('path')
const fs = require('fs')

const instances = new Map()

function findEslint(cwd) {
  const searchPaths = [cwd, process.cwd()].filter(Boolean)
  try {
    return require.resolve('eslint', { paths: searchPaths })
  } catch {
    return null
  }
}

function getEslintClass(eslintPath) {
  // eslint >= 8 exports the class on the module root, older versions too.
  const mod = require(eslintPath)
  return mod.ESLint || mod.default || mod
}

function getInstance(cwd) {
  const eslintPath = findEslint(cwd)
  if (!eslintPath) return null
  if (instances.has(eslintPath)) return instances.get(eslintPath)

  const ESLint = getEslintClass(eslintPath)
  let major = 0
  try {
    major = parseInt(require(path.join(path.dirname(eslintPath), 'package.json')).version, 10) || 0
  } catch {
    major = 0
  }

  const options = { cwd }
  if (major < 9) {
    // Legacy eslintrc lookup (v8 and earlier).
    options.useEslintrc = true
  }
  const instance = new ESLint(options)
  instances.set(eslintPath, instance)
  return instance
}

const LINTABLE = /\.(js|jsx|mjs|cjs|ts|tsx|vue|svelte)$/i

async function lintDocument({ filePath, content, cwd }) {
  if (!filePath || typeof content !== 'string') {
    return { available: false, messages: [] }
  }
  if (!LINTABLE.test(filePath)) {
    return { available: false, messages: [], skipped: true }
  }
  if (content.length > 1024 * 1024) {
    return { available: false, messages: [], skipped: true, reason: 'file too large' }
  }

  const projectRoot = cwd && fs.existsSync(cwd) ? cwd : path.dirname(filePath)
  const eslint = getInstance(projectRoot)
  if (!eslint) {
    return { available: false, messages: [] }
  }

  try {
    const results = await eslint.lintText(content, { filePath })
    const result = results && results[0]
    const messages = (result?.messages || []).map((m) => ({
      line: m.line || 1,
      column: m.column || 1,
      endLine: m.endLine || m.line || 1,
      endColumn: m.endColumn || m.column || 1,
      // ESLint: 1 = warning, 2 = error → Monaco: 4 = warning, 8 = error.
      severity: m.severity === 2 ? 8 : 4,
      message: m.message || '',
      ruleId: m.ruleId || '',
      source: 'eslint',
    }))
    return { available: true, messages }
  } catch (err) {
    return {
      available: true,
      messages: [],
      error: err && err.message ? err.message : String(err),
    }
  }
}

module.exports = { lintDocument }
