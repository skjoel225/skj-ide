/**
 * Extraction légère des symboles d'un fichier (fonctions, classes, types,
 * sections Markdown, sélecteurs CSS, clés JSON...) pour le « Plan du fichier ».
 * Aucun parsing lourd : uniquement des motifs ligne par ligne.
 */
export function extractSymbols(content, filePath = '') {
  const text = String(content || '')
  const ext = String(filePath).split('.').pop().toLowerCase()
  const lines = text.split(/\r?\n/)
  const symbols = []

  const add = (name, kind, line) => {
    const clean = String(name || '').trim()
    if (!clean || clean.length > 110) return
    if (symbols.some((s) => s.line === line && s.name === clean)) return
    symbols.push({ name: clean, kind, line })
  }

  if (['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'vue', 'svelte'].includes(ext)) {
    lines.forEach((line, i) => {
      let m
      if ((m = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(line))) {
        add(`${m[1]}()`, 'function', i + 1)
      } else if ((m = /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/.exec(line))) {
        add(m[1], 'class', i + 1)
      } else if ((m = /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.exec(line))) {
        add(`${m[1]}()`, 'function', i + 1)
      } else if ((m = /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?function\b/.exec(line))) {
        add(`${m[1]}()`, 'function', i + 1)
      } else if ((m = /^\s*(?:export\s+)?(?:declare\s+)?(?:interface|type|enum)\s+([A-Za-z_$][\w$]*)/.exec(line))) {
        add(m[1], 'type', i + 1)
      } else if (
        (m = /^\s{2,}(?:static\s+|async\s+|get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{\s*$/.exec(line)) &&
        !['if', 'for', 'while', 'switch', 'catch', 'function', 'return'].includes(m[1])
      ) {
        add(`${m[1]}()`, 'method', i + 1)
      }
    })
  } else if (['py', 'pyw'].includes(ext)) {
    lines.forEach((line, i) => {
      let m
      if ((m = /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/.exec(line))) add(`${m[1]}()`, 'function', i + 1)
      else if ((m = /^\s*class\s+([A-Za-z_]\w*)/.exec(line))) add(m[1], 'class', i + 1)
    })
  } else if (['css', 'scss', 'less'].includes(ext)) {
    lines.forEach((line, i) => {
      const m = /^([.#][\w-]+|[a-z][\w-]*)(?:\s*,[^{]*)?\{\s*$/.exec(line.trim())
      if (m) add(m[1], 'style', i + 1)
    })
  } else if (['html', 'htm', 'xml', 'vue', 'svelte'].includes(ext)) {
    const skip = new Set(['div', 'span', 'section', 'p', 'br', 'img', 'input', 'meta', 'link', 'script', 'style', 'head', 'body', 'html', 'a', 'ul', 'li', 'strong', 'em'])
    lines.forEach((line, i) => {
      const m = /<([a-zA-Z][\w-]*)(?:\s+[^>]*?id=["']([^"']+)["'])?[^>]*>/.exec(line)
      if (m && !skip.has(m[1].toLowerCase())) add(m[2] ? `${m[1]}#${m[2]}` : `<${m[1]}>`, 'tag', i + 1)
    })
  } else if (ext === 'json') {
    lines.forEach((line, i) => {
      const m = /^\s{2}"([^"]+)"\s*:/.exec(line)
      if (m) add(m[1], 'key', i + 1)
    })
  } else if (['md', 'markdown', 'mdx'].includes(ext)) {
    lines.forEach((line, i) => {
      const m = /^(#{1,3})\s+(.+)$/.exec(line)
      if (m) add(m[2], 'heading', i + 1)
    })
  }

  return symbols.slice(0, 200)
}

export default extractSymbols
