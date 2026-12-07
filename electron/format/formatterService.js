/**
 * Formatter service — Prettier-backed document formatting.
 * Runs in the Electron main process (full Node build of Prettier 3).
 */
const path = require('path')

const PARSER_BY_EXT = {
  '.js': 'babel',
  '.jsx': 'babel',
  '.mjs': 'babel',
  '.cjs': 'babel',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.json': 'json',
  '.jsonc': 'json',
  '.css': 'css',
  '.scss': 'scss',
  '.less': 'less',
  '.html': 'html',
  '.htm': 'html',
  '.vue': 'vue',
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.graphql': 'graphql',
  '.gql': 'graphql',
}

const PARSER_BY_LANGUAGE = {
  javascript: 'babel',
  javascriptreact: 'babel',
  typescript: 'typescript',
  typescriptreact: 'typescript',
  json: 'json',
  jsonc: 'json',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'html',
  markdown: 'markdown',
  yaml: 'yaml',
  graphql: 'graphql',
}

function resolveParser(filePath, language) {
  if (language && PARSER_BY_LANGUAGE[language]) return PARSER_BY_LANGUAGE[language]
  if (filePath) {
    const ext = path.extname(filePath).toLowerCase()
    if (PARSER_BY_EXT[ext]) return PARSER_BY_EXT[ext]
  }
  return null
}

async function formatDocument(payload = {}) {
  const { content = '', filePath, language, options = {} } = payload
  const parser = resolveParser(filePath, language)
  if (!parser) {
    return { success: false, error: 'No formatter is available for this file type.' }
  }

  const prettier = require('prettier')

  let fileConfig = {}
  try {
    if (filePath) fileConfig = (await prettier.resolveConfig(filePath)) || {}
  } catch {
    // Ignore config resolution errors and fall back to defaults.
  }

  const merged = { ...fileConfig, ...options }
  // Prettier needs a parser hint; never let user options override it.
  delete merged.parser

  const formatted = await prettier.format(content, { ...merged, parser })
  return { success: true, content: formatted, parser }
}

function getSupportedExtensions() {
  return Object.keys(PARSER_BY_EXT)
}

module.exports = { formatDocument, resolveParser, getSupportedExtensions }
