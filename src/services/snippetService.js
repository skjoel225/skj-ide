/**
 * snippetService.js
 * Built-in + user snippets, exposed as Monaco completion providers.
 * User snippets are stored in localStorage under `skj.snippets`.
 */

const STORAGE_KEY = 'skj.snippets'

const JS_SNIPPETS = [
  { prefix: 'log', description: 'console.log', body: 'console.log($1)$0' },
  { prefix: 'warn', description: 'console.warn', body: 'console.warn($1)$0' },
  { prefix: 'fn', description: 'Function declaration', body: 'function ${1:name}(${2:params}) {\n\t$0\n}' },
  { prefix: 'afn', description: 'Arrow function', body: 'const ${1:name} = (${2:params}) => {\n\t$0\n}' },
  { prefix: 'af', description: 'Async arrow function', body: 'const ${1:name} = async (${2:params}) => {\n\t$0\n}' },
  { prefix: 'if', description: 'If statement', body: 'if (${1:condition}) {\n\t$0\n}' },
  { prefix: 'ife', description: 'If / else', body: 'if (${1:condition}) {\n\t$0\n} else {\n\t$2\n}' },
  { prefix: 'for', description: 'For loop', body: 'for (let ${1:i} = 0; ${1:i} < ${2:length}; ${1:i}++) {\n\t$0\n}' },
  { prefix: 'forof', description: 'For…of loop', body: 'for (const ${1:item} of ${2:items}) {\n\t$0\n}' },
  { prefix: 'foreach', description: 'Array forEach', body: '${1:items}.forEach((${2:item}) => {\n\t$0\n})' },
  { prefix: 'try', description: 'Try / catch', body: 'try {\n\t$0\n} catch (${1:err}) {\n\tconsole.error(${1:err})\n}' },
  { prefix: 'imp', description: 'Import default', body: "import ${1:module} from '${2:path}'$0" },
  { prefix: 'impn', description: 'Import named', body: "import { ${1:name} } from '${2:path}'$0" },
  { prefix: 'exp', description: 'Export default', body: 'export default ${1:thing}$0' },
  { prefix: 'cls', description: 'Class declaration', body: 'class ${1:Name} {\n\tconstructor(${2}) {\n\t\t$0\n\t}\n}' },
  { prefix: 'switch', description: 'Switch statement', body: 'switch (${1:value}) {\n\tcase ${2:case}:\n\t\t$0\n\t\tbreak\n\tdefault:\n\t\tbreak\n}' },
  { prefix: 'promise', description: 'New Promise', body: 'new Promise((resolve, reject) => {\n\t$0\n})' },
]

const REACT_SNIPPETS = [
  {
    prefix: 'rfc',
    description: 'React function component',
    body: "import React from 'react'\n\nexport default function ${1:Component}(${2:props}) {\n\treturn (\n\t\t<div>\n\t\t\t$0\n\t\t</div>\n\t)\n}",
  },
  {
    prefix: 'us',
    description: 'useState hook',
    body: 'const [${1:state}, set${2:State}] = useState(${3:initial})$0',
  },
  {
    prefix: 'ue',
    description: 'useEffect hook',
    body: 'useEffect(() => {\n\t$0\n}, [${1:deps}])',
  },
  {
    prefix: 'ucb',
    description: 'useCallback hook',
    body: 'const ${1:handler} = useCallback((${2:args}) => {\n\t$0\n}, [${3:deps}])',
  },
  {
    prefix: 'um',
    description: 'useMemo hook',
    body: 'const ${1:value} = useMemo(() => ${2:compute}, [${3:deps}])$0',
  },
  {
    prefix: 'urf',
    description: 'useRef hook',
    body: 'const ${1:ref} = useRef(${2:null})$0',
  },
]

const PY_SNIPPETS = [
  { prefix: 'def', description: 'Function definition', body: 'def ${1:name}(${2:args}):\n\t$0' },
  { prefix: 'class', description: 'Class definition', body: 'class ${1:Name}:\n\tdef __init__(self${2:, args}):\n\t\t$0' },
  { prefix: 'if', description: 'If statement', body: 'if ${1:condition}:\n\t$0' },
  { prefix: 'for', description: 'For loop', body: 'for ${1:item} in ${2:items}:\n\t$0' },
  { prefix: 'while', description: 'While loop', body: 'while ${1:condition}:\n\t$0' },
  { prefix: 'try', description: 'Try / except', body: 'try:\n\t$0\nexcept ${1:Exception} as ${2:e}:\n\t${3:pass}' },
  { prefix: 'main', description: 'Main guard', body: 'if __name__ == "__main__":\n\t$0' },
  { prefix: 'with', description: 'With statement', body: 'with ${1:open(path)} as ${2:f}:\n\t$0' },
  { prefix: 'print', description: 'Print', body: 'print(${1:value})$0' },
]

const HTML_SNIPPETS = [
  {
    prefix: 'html5',
    description: 'HTML5 boilerplate',
    body: '<!DOCTYPE html>\n<html lang="en">\n<head>\n\t<meta charset="UTF-8" />\n\t<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n\t<title>${1:Document}</title>\n</head>\n<body>\n\t$0\n</body>\n</html>',
  },
  { prefix: 'div', description: 'Div', body: '<div class="${1}">$0</div>' },
  { prefix: 'span', description: 'Span', body: '<span>$0</span>' },
  { prefix: 'a', description: 'Anchor', body: '<a href="${1:#}">$0</a>' },
  { prefix: 'img', description: 'Image', body: '<img src="${1:src}" alt="${2:alt}" />$0' },
]

const CSS_SNIPPETS = [
  { prefix: 'flex', description: 'Flexbox container', body: 'display: flex;\n${1:align-items: center;}\n${2:justify-content: center;}$0' },
  { prefix: 'grid', description: 'Grid container', body: 'display: grid;\n${1:grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));}$0' },
  { prefix: 'center', description: 'Center content', body: 'display: flex;\nalign-items: center;\njustify-content: center;$0' },
  { prefix: 'abs', description: 'Absolute positioning', body: 'position: absolute;\n${1:top: 0;}\n${2:left: 0;}$0' },
  { prefix: 'transition', description: 'Transition', body: 'transition: ${1:all} ${2:0.2s} ${3:ease};$0' },
]

const MD_SNIPPETS = [
  { prefix: 'code', description: 'Fenced code block', body: '```${1:lang}\n$0\n```' },
  { prefix: 'link', description: 'Markdown link', body: '[${1:text}](${2:url})$0' },
  { prefix: 'img', description: 'Markdown image', body: '![${1:alt}](${2:url})$0' },
  { prefix: 'table', description: 'Markdown table', body: '| ${1:Column} | ${2:Column} |\n| --- | --- |\n| $0 |  |' },
]

const BUILTIN = {
  javascript: JS_SNIPPETS,
  typescript: JS_SNIPPETS,
  javascriptreact: [...JS_SNIPPETS, ...REACT_SNIPPETS],
  typescriptreact: [...JS_SNIPPETS, ...REACT_SNIPPETS],
  python: PY_SNIPPETS,
  html: HTML_SNIPPETS,
  css: CSS_SNIPPETS,
  scss: CSS_SNIPPETS,
  less: CSS_SNIPPETS,
  markdown: MD_SNIPPETS,
}

const SNIPPET_LANGUAGES = Object.keys(BUILTIN)

function loadUserSnippets() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function saveUserSnippets(snippets) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snippets))
  } catch {
    // Ignore storage errors.
  }
}

function normalizeSnippet(snippet, language) {
  return {
    prefix: snippet.prefix || snippet.name || 'snippet',
    description: snippet.description || snippet.prefix || 'User snippet',
    body: snippet.body || '',
    language,
    source: snippet.source || 'user',
  }
}

function getSnippets(language) {
  const builtin = BUILTIN[language] || []
  const userMap = loadUserSnippets()
  const userForLang = Array.isArray(userMap[language]) ? userMap[language] : []
  return [
    ...builtin.map((s) => normalizeSnippet(s, language)),
    ...userForLang.map((s) => normalizeSnippet({ ...s, source: 'user' }, language)),
  ].filter((s) => s.body)
}

let registered = false

function registerSnippetProviders(monaco) {
  if (!monaco || registered) return
  registered = true

  for (const language of SNIPPET_LANGUAGES) {
    monaco.languages.registerCompletionItemProvider(language, {
      provideCompletionItems(model, position) {
        const word = model.getWordUntilPosition(position)
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        }
        const snippets = getSnippets(language)
        return {
          suggestions: snippets.map((snippet) => ({
            label: snippet.prefix,
            kind: monaco.languages.CompletionItemKind.Snippet,
            detail: snippet.source === 'user' ? 'User snippet' : 'SKJ snippet',
            documentation: { value: snippet.description },
            insertText: snippet.body,
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            sortText: `0${snippet.prefix}`,
            range,
          })),
        }
      },
    })
  }
}

export const snippetService = {
  getSnippets,
  registerSnippetProviders,
  getLanguages: () => SNIPPET_LANGUAGES.slice(),
  getBuiltin: (language) => (BUILTIN[language] || []).map((s) => normalizeSnippet(s, language)),
  getUserSnippets: loadUserSnippets,
  setUserSnippets: saveUserSnippets,
  addUserSnippet(language, snippet) {
    const all = loadUserSnippets()
    if (!Array.isArray(all[language])) all[language] = []
    all[language].push(normalizeSnippet(snippet, language))
    saveUserSnippets(all)
  },
  removeUserSnippet(language, prefix) {
    const all = loadUserSnippets()
    if (Array.isArray(all[language])) {
      all[language] = all[language].filter((s) => s.prefix !== prefix)
      saveUserSnippets(all)
    }
  },
}
