const { ipcMain, app, safeStorage } = require('electron')
const fs = require('fs')
const path = require('path')

// Fournisseurs IA pris en charge pour l'explication des erreurs du terminal.
// Les clés personnelles sont stockées localement, chiffrées avec le keystore
// du système (safeStorage) quand il est disponible. Rien n'est intégré à
// l'application.
const PROVIDERS = ['groq', 'openai', 'anthropic', 'ollama']
const DEFAULT_MODELS = {
  groq: 'openai/gpt-oss-120b',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  ollama: 'llama3.2',
}
const DEFAULT_BASE_URLS = {
  groq: 'https://api.groq.com/openai/v1',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
}
const DEFAULT_OLLAMA_URL = 'http://localhost:11434'
const DEFAULT_PROVIDER = 'groq'
const DEFAULT_LANGUAGE = 'fr'
const SUPPORTED_LANGUAGES = ['fr', 'en', 'es']
const EXPLAIN_TIMEOUT_MS = 45000
const OLLAMA_TIMEOUT_MS = 90000
const TEST_TIMEOUT_MS = 15000
const MAX_ERROR_CHARS = 6000

const SYSTEM_PROMPTS = {
  fr: `Tu es un assistant de débogage intégré à l'IDE SKJ IDE.
L'utilisateur te transmet la sortie d'un terminal contenant une erreur (commande, script, build, test, etc.).
Réponds TOUJOURS en français, de façon claire, pédagogique et concise, au format Markdown avec ces sections :

### En bref
Résume l'erreur et la correction en une seule phrase très courte (25 mots maximum).

### Traduction de l'erreur
Reformule l'erreur en français simple et explique ce qu'elle signifie concrètement.

### Cause probable
Explique pourquoi cette erreur se produit (contexte Windows / terminal / projet si utile).

### Comment corriger
Donne des étapes concrètes et numérotées pour résoudre le problème, avec les commandes ou extraits de code exacts à utiliser lorsque c'est pertinent.

### Vérification
Indique comment vérifier que le problème est bien résolu.

Si la sortie ne contient pas réellement d'erreur, dis-le brièvement. Ne recopie pas inutilement toute la sortie brute.`,
  en: `You are a debugging assistant built into the SKJ IDE.
The user sends you terminal output containing an error (command, script, build, test, etc.).
ALWAYS answer in English, clearly and concisely, in Markdown with these sections:

### In short
Summarize the error and the fix in one very short sentence (max 25 words).

### Error translation
Reword the error in plain English and explain what it actually means.

### Likely cause
Explain why this error happens (Windows / terminal / project context when useful).

### How to fix
Give concrete numbered steps to solve the problem, with exact commands or code snippets when relevant.

### Verification
Explain how to check that the problem is really fixed.

If the output does not actually contain an error, say so briefly. Do not copy the whole raw output unnecessarily.`,
  es: `Eres un asistente de depuración integrado en el IDE SKJ IDE.
El usuario te envía la salida de un terminal que contiene un error (comando, script, compilación, prueba, etc.).
Responde SIEMPRE en español, de forma clara y concisa, en Markdown con estas secciones:

### En resumen
Resume el error y la solución en una sola frase muy corta (máximo 25 palabras).

### Traducción del error
Reformula el error en español sencillo y explica qué significa realmente.

### Causa probable
Explica por qué se produce este error (contexto de Windows / terminal / proyecto si es útil).

### Cómo corregir
Da pasos concretos y numerados para resolver el problema, con los comandos o fragmentos de código exactos cuando sea pertinente.

### Verificación
Indica cómo comprobar que el problema está realmente resuelto.

Si la salida no contiene realmente un error, dilo brevemente. No copies innecesariamente toda la salida sin procesar.`,
}

const USER_INSTRUCTIONS = {
  fr: "Explique cette erreur en français et indique précisément comment la corriger.",
  en: 'Explain this error in English and state precisely how to fix it.',
  es: 'Explica este error en español e indica precisamente cómo corregirlo.',
}

const CONTEXT_LABELS = {
  fr: { header: 'Contexte :', system: 'Système', terminal: 'Terminal', project: 'Dossier du projet', output: "Sortie du terminal contenant l'erreur :" },
  en: { header: 'Context:', system: 'System', terminal: 'Terminal', project: 'Project folder', output: 'Terminal output containing the error:' },
  es: { header: 'Contexto:', system: 'Sistema', terminal: 'Terminal', project: 'Carpeta del proyecto', output: 'Salida del terminal que contiene el error:' },
}

function configPath() {
  return path.join(app.getPath('userData'), 'groq-config.json')
}

function normalizeProvider(provider) {
  return PROVIDERS.includes(provider) ? provider : null
}

function normalizeLanguage(language) {
  return SUPPORTED_LANGUAGES.includes(language) ? language : DEFAULT_LANGUAGE
}

function normalizeBaseUrl(raw) {
  const value = String(raw || '').trim()
  if (!value) return DEFAULT_OLLAMA_URL
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.toString().replace(/\/+$/, '')
  } catch {
    return null
  }
}

function defaultConfig() {
  return {
    version: 2,
    provider: DEFAULT_PROVIDER,
    autoExplain: true,
    language: DEFAULT_LANGUAGE,
    providers: {
      groq: { apiKey: '', model: DEFAULT_MODELS.groq },
      openai: { apiKey: '', model: DEFAULT_MODELS.openai },
      anthropic: { apiKey: '', model: DEFAULT_MODELS.anthropic },
      // Ollama n'est « configuré » qu'après un premier enregistrement
      // explicite (adresse + modèle) depuis l'interface.
      ollama: { baseUrl: '', model: '' },
    },
  }
}

// Migre l'ancien format { apiKey, model, autoExplain } vers le format
// multi-fournisseurs sans perdre la clé Groq déjà enregistrée.
function normalizeConfig(parsed) {
  const cfg = defaultConfig()
  if (!parsed || typeof parsed !== 'object') return cfg

  cfg.autoExplain = parsed.autoExplain !== false
  cfg.language = normalizeLanguage(parsed.language)
  const provider = normalizeProvider(parsed.provider)
  if (provider) cfg.provider = provider

  if (parsed.providers && typeof parsed.providers === 'object') {
    for (const id of PROVIDERS) {
      const src = parsed.providers[id]
      if (!src || typeof src !== 'object') continue
      if (id === 'ollama') {
        if (typeof src.baseUrl === 'string' && src.baseUrl.trim()) {
          cfg.providers.ollama.baseUrl = normalizeBaseUrl(src.baseUrl) || ''
        }
        if (typeof src.model === 'string' && src.model.trim()) {
          cfg.providers.ollama.model = src.model.trim()
        }
      } else {
        if (typeof src.apiKey === 'string') cfg.providers[id].apiKey = src.apiKey
        if (typeof src.model === 'string' && src.model.trim()) {
          cfg.providers[id].model = src.model.trim()
        }
      }
    }
  } else if (typeof parsed.apiKey === 'string' || typeof parsed.model === 'string') {
    // Ancien format mono-fournisseur (Groq uniquement).
    cfg.providers.groq.apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey : ''
    if (typeof parsed.model === 'string' && parsed.model.trim()) {
      cfg.providers.groq.model = parsed.model.trim()
    }
  }
  return cfg
}

function loadConfig() {
  try {
    const raw = fs.readFileSync(configPath(), 'utf8')
    return normalizeConfig(JSON.parse(raw))
  } catch {
    return defaultConfig()
  }
}

function saveConfig(cfg) {
  const file = configPath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const data = {
    version: 2,
    provider: cfg.provider,
    autoExplain: cfg.autoExplain !== false,
    language: normalizeLanguage(cfg.language),
    providers: {
      groq: { apiKey: cfg.providers.groq.apiKey || '', model: cfg.providers.groq.model || DEFAULT_MODELS.groq },
      openai: { apiKey: cfg.providers.openai.apiKey || '', model: cfg.providers.openai.model || DEFAULT_MODELS.openai },
      anthropic: { apiKey: cfg.providers.anthropic.apiKey || '', model: cfg.providers.anthropic.model || DEFAULT_MODELS.anthropic },
      ollama: {
        baseUrl: cfg.providers.ollama.baseUrl || '',
        model: cfg.providers.ollama.model || '',
      },
    },
  }
  fs.writeFileSync(file, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 })
}

// ─── Chiffrement des clés (keystore OS via Electron safeStorage) ──────
function encodeKey(key) {
  if (!key) return ''
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return 'enc:' + safeStorage.encryptString(key).toString('base64')
    }
  } catch {
    // Repli base64 ci-dessous.
  }
  return 'b64:' + Buffer.from(key, 'utf8').toString('base64')
}

function decodeKey(stored) {
  if (!stored) return ''
  try {
    if (stored.startsWith('enc:')) {
      return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'))
    }
    if (stored.startsWith('b64:')) {
      return Buffer.from(stored.slice(4), 'base64').toString('utf8')
    }
    return stored
  } catch {
    return ''
  }
}

function getStoredKey(cfg, provider) {
  const pcfg = cfg.providers[provider]
  if (!pcfg) return ''
  return decodeKey(pcfg.apiKey).trim()
}

function maskKey(key) {
  if (!key) return ''
  if (key.length <= 4) return '••••'
  return '••••••••' + key.slice(-4)
}

function providerReady(cfg, provider) {
  const pcfg = cfg.providers[provider]
  if (!pcfg) return false
  if (provider === 'ollama') return !!pcfg.model && !!pcfg.baseUrl
  return !!getStoredKey(cfg, provider)
}

function ollamaBase(cfg) {
  return normalizeBaseUrl(cfg.providers.ollama.baseUrl || DEFAULT_OLLAMA_URL) || DEFAULT_OLLAMA_URL
}

function publicConfig() {
  const cfg = loadConfig()
  const active = cfg.provider
  const providers = {}
  for (const id of PROVIDERS) {
    const pcfg = cfg.providers[id]
    const key = id === 'ollama' ? '' : getStoredKey(cfg, id)
    providers[id] = {
      configured: providerReady(cfg, id),
      maskedKey: maskKey(key),
      model: pcfg.model || DEFAULT_MODELS[id],
      defaultModel: DEFAULT_MODELS[id],
      ...(id === 'ollama' ? { baseUrl: pcfg.baseUrl || DEFAULT_OLLAMA_URL } : {}),
    }
  }
  return {
    provider: active,
    configured: providers[active].configured,
    maskedKey: providers[active].maskedKey,
    model: providers[active].model,
    baseUrl: active === 'ollama' ? providers[active].baseUrl : undefined,
    autoExplain: cfg.autoExplain !== false,
    language: cfg.language,
    providers,
  }
}

// ─── Masquage des secrets avant envoi à un fournisseur ────────────────
// Les sorties de terminal contiennent parfois des clés API, des jetons ou
// des mots de passe : on les remplace par [MASQUÉ] avant tout appel réseau.
function redactSecrets(input) {
  let text = String(input || '')
  const replacement = '[MASQUÉ]'

  // Clés / jetons reconnaissables par leur préfixe.
  text = text.replace(
    /\b(?:gsk_|sk-proj-|sk-ant-|sk-|xai-|AIza|ghp_|gho_|ghs_|ghu_|github_pat_|glpat-|xox[baprs]-|AKIA|ASIA|eyJ)[A-Za-z0-9_\-.]{8,}/g,
    replacement
  )
  // En-têtes Authorization: Bearer <jeton>.
  text = text.replace(/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{6,}/gi, `$1 ${replacement}`)
  // Affectations de type clé=valeur, token: "...", password=...
  text = text.replace(
    /([A-Za-z0-9_.-]*(?:api[_-]?key|apikey|access[_-]?token|auth[_-]?token|refresh[_-]?token|token|secret|password|passwd|pwd|authorization|private[_-]?key))(\s*[:=]\s*)(["']?)([^\s"',;]{3,})\3/gi,
    (match, name, sep, quote) => `${name}${sep}${quote}${replacement}${quote}`
  )
  // Identifiants dans une URL (https://user:motdepasse@hote).
  text = text.replace(/(https?:\/\/[^:\s/@]+:)[^@\s/]+@/gi, `$1${replacement}@`)
  return text
}

// ─── HTTP helpers ─────────────────────────────────────────────────────
function platformLabel() {
  if (process.platform === 'win32') return 'Windows'
  if (process.platform === 'darwin') return 'macOS'
  return process.platform
}

async function fetchJson(url, options, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { ...options, signal: controller.signal })
    const text = await res.text()
    let data = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = null
    }
    return { res, data, text }
  } catch (err) {
    const error = new Error(err && err.message ? err.message : 'network error')
    if (err && err.name === 'AbortError') {
      error.code = 'TIMEOUT'
    } else {
      error.code = 'NETWORK'
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

function networkErrorMessage(err, provider) {
  if (provider === 'ollama') {
    if (err && err.code === 'TIMEOUT') {
      return "Ollama n'a pas répondu à temps. Vérifiez qu'Ollama est démarré et que le modèle est chargé."
    }
    return "Impossible de joindre Ollama. Vérifiez qu'Ollama est démarré (commande : ollama serve) et que l'adresse est correcte."
  }
  if (err && err.code === 'TIMEOUT') {
    return "L'API n'a pas répondu à temps. Vérifiez votre connexion puis réessayez."
  }
  return "Impossible de joindre l'API. Vérifiez votre connexion Internet puis réessayez."
}

function providerName(provider) {
  switch (provider) {
    case 'openai': return 'OpenAI'
    case 'anthropic': return 'Anthropic'
    case 'ollama': return 'Ollama'
    default: return 'Groq'
  }
}

function extractApiError(data, text) {
  if (data && data.error) {
    if (typeof data.error === 'string') return data.error
    if (typeof data.error.message === 'string') return data.error.message
  }
  if (data && typeof data.message === 'string' && data.message) return data.message
  if (typeof text === 'string' && text.trim() && text.length < 300) {
    return text.trim()
  }
  return ''
}

function friendlyHttpError(status, detail, provider, model) {
  const suffix = detail ? ` (${detail})` : ''
  const name = providerName(provider)
  if (
    /decommission|deprecat|no longer supported|does not exist|model_not_found|invalid model/i.test(
      detail || ''
    )
  ) {
    return `Le modèle ${model ? `« ${model} » ` : ''}n'est pas disponible sur ${name}. Choisissez un autre modèle (par exemple ${DEFAULT_MODELS[provider] || ''}).${suffix}`
  }
  if (status === 401) {
    const keyHint =
      provider === 'groq'
        ? ' Vérifiez votre clé sur https://console.groq.com/keys.'
        : provider === 'openai'
        ? ' Vérifiez votre clé sur https://platform.openai.com/api-keys.'
        : provider === 'anthropic'
        ? ' Vérifiez votre clé sur https://console.anthropic.com/settings/keys.'
        : ''
    return `Clé API ${name} invalide ou révoquée.${keyHint}`
  }
  if (status === 403) {
    return `Accès refusé par ${name}${suffix}. Votre clé n'a peut-être pas accès à ce modèle.`
  }
  if (status === 404) {
    return `Ressource ou modèle introuvable sur ${name}${suffix}. Choisissez un autre modèle.`
  }
  if (status === 413) {
    return `Le contenu envoyé est trop volumineux pour ${name}.`
  }
  if (status === 429) {
    return `Limite de requêtes ${name} atteinte. Patientez quelques secondes avant de réessayer.`
  }
  if (status === 400) {
    return `Requête refusée par ${name}${suffix}.`
  }
  if (status >= 500) {
    return `Le service ${name} est temporairement indisponible (HTTP ${status}). Réessayez plus tard.`
  }
  return `Erreur de l'API ${name} (HTTP ${status})${suffix}.`
}

// ─── Appels de test / liste des modèles ───────────────────────────────
async function testProvider(provider, candidateKey, baseUrlOverride) {
  try {
    if (provider === 'ollama') {
      const base = normalizeBaseUrl(baseUrlOverride || loadConfig().providers.ollama.baseUrl || DEFAULT_OLLAMA_URL)
      if (!base) return { ok: false, error: "L'adresse d'Ollama est invalide." }
      const { res, data, text } = await fetchJson(
        `${base}/api/tags`,
        { method: 'GET', headers: { Accept: 'application/json' } },
        TEST_TIMEOUT_MS
      )
      if (!res.ok) {
        const detail = extractApiError(data, text)
        return { ok: false, error: friendlyHttpError(res.status, detail, 'ollama') }
      }
      const list = Array.isArray(data && data.models) ? data.models : []
      const models = list.map((m) => (m && (m.name || m.model)) || '').filter(Boolean)
      return { ok: true, models, baseUrl: base }
    }

    if (provider === 'anthropic') {
      const { res, data, text } = await fetchJson(
        `${DEFAULT_BASE_URLS.anthropic}/models?limit=100`,
        {
          method: 'GET',
          headers: {
            'x-api-key': candidateKey,
            'anthropic-version': '2023-06-01',
            Accept: 'application/json',
          },
        },
        TEST_TIMEOUT_MS
      )
      if (!res.ok) {
        const detail = extractApiError(data, text)
        return { ok: false, error: friendlyHttpError(res.status, detail, 'anthropic') }
      }
      const list = Array.isArray(data && data.data) ? data.data : []
      const models = list.map((m) => m && m.id).filter(Boolean)
      return { ok: true, models }
    }

    const base = provider === 'openai' ? DEFAULT_BASE_URLS.openai : DEFAULT_BASE_URLS.groq
    const { res, data, text } = await fetchJson(
      `${base}/models`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${candidateKey}`,
          Accept: 'application/json',
        },
      },
      TEST_TIMEOUT_MS
    )
    if (!res.ok) {
      const detail = extractApiError(data, text)
      return { ok: false, error: friendlyHttpError(res.status, detail, provider) }
    }
    const list = Array.isArray(data && data.data) ? data.data : []
    const models = list.map((m) => m && m.id).filter(Boolean)
    return { ok: true, models }
  } catch (err) {
    return { ok: false, error: networkErrorMessage(err, provider) }
  }
}

// ─── Explication d'une erreur ──────────────────────────────────────────
function buildUserContent(language, payload, errorText) {
  const lang = normalizeLanguage(language)
  const labels = CONTEXT_LABELS[lang]
  const terminalLabel = payload && payload.terminalLabel
  const projectRoot = payload && payload.projectRoot
  return [
    labels.header,
    `- ${labels.system} : ${platformLabel()}`,
    terminalLabel ? `- ${labels.terminal} : ${terminalLabel}` : null,
    projectRoot ? `- ${labels.project} : ${projectRoot}` : null,
    '',
    labels.output,
    '```',
    errorText.replace(/```/g, '`\u200b``'),
    '```',
    '',
    USER_INSTRUCTIONS[lang],
  ]
    .filter((line) => line !== null)
    .join('\n')
}

async function callOpenAICompatible({ baseUrl, key, model, systemPrompt, userContent, isGroq }) {
  const buildBody = (minimal) => {
    const body = {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
    }
    if (!minimal) {
      body.temperature = 0.2
      body.max_completion_tokens = 3000
      if (isGroq && /^openai\/gpt-oss/i.test(model)) {
        body.reasoning_effort = 'low'
      }
    }
    return body
  }

  const run = async (minimal) => {
    const { res, data, text } = await fetchJson(
      `${baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(buildBody(minimal)),
      },
      EXPLAIN_TIMEOUT_MS
    )
    return { res, data, text }
  }

  let result = await run(false)
  if (!result.res.ok && result.res.status === 400) {
    const detail = extractApiError(result.data, result.text)
    if (/temperature|max_completion_tokens|max_tokens|unsupported|not supported/i.test(detail || '')) {
      const fallback = await run(true)
      if (fallback.res.ok) result = fallback
    }
  }
  return result
}

async function explainError(payload) {
  const cfg = loadConfig()
  const provider = cfg.provider
  const pcfg = cfg.providers[provider]
  const model = pcfg.model || DEFAULT_MODELS[provider]
  const lang = normalizeLanguage(cfg.language)
  // Note : pour Ollama, l'adresse par défaut est utilisée si vide (voir ollamaBase).

  if (provider !== 'ollama' && !getStoredKey(cfg, provider)) {
    return {
      ok: false,
      error: `Aucune clé API ${providerName(provider)} enregistrée. Configurez votre clé pour activer l'explication des erreurs.`,
    }
  }
  if (provider === 'ollama' && !providerReady(cfg, 'ollama')) {
    return {
      ok: false,
      error: "Ollama n'est pas configuré. Indiquez l'adresse du serveur et un modèle dans l'onglet Erreurs IA.",
    }
  }

  const rawErrorText = String((payload && payload.errorText) || '').trim()
  if (!rawErrorText) {
    return { ok: false, error: "Aucun texte d'erreur à analyser." }
  }
  let errorText = redactSecrets(rawErrorText)
  if (errorText.length > MAX_ERROR_CHARS) {
    errorText =
      errorText.slice(0, MAX_ERROR_CHARS).replace(/\s+$/, '') +
      '\n[… sortie tronquée …]'
  }

  const systemPrompt = SYSTEM_PROMPTS[lang] || SYSTEM_PROMPTS.fr
  const userContent = buildUserContent(lang, payload, errorText)

  try {
    if (provider === 'anthropic') {
      const key = getStoredKey(cfg, provider)
      const { res, data, text } = await fetchJson(
        `${DEFAULT_BASE_URLS.anthropic}/messages`,
        {
          method: 'POST',
          headers: {
            'x-api-key': key,
            'anthropic-version': '2023-06-01',
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            model,
            max_tokens: 3000,
            temperature: 0.2,
            system: systemPrompt,
            messages: [{ role: 'user', content: userContent }],
          }),
        },
        EXPLAIN_TIMEOUT_MS
      )
      if (!res.ok) {
        const detail = extractApiError(data, text)
        return { ok: false, error: friendlyHttpError(res.status, detail, 'anthropic', model) }
      }
      const blocks = Array.isArray(data && data.content) ? data.content : []
      const content = blocks
        .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('\n')
        .trim()
      if (!content) {
        const reason = data && data.stop_reason ? ` (${data.stop_reason})` : ''
        return {
          ok: false,
          error: `Anthropic n'a renvoyé aucune explication exploitable${reason}. Réessayez ou choisissez un autre modèle.`,
        }
      }
      return {
        ok: true,
        explanation: content,
        model: (data && data.model) || model,
        provider,
        usage: (data && data.usage) || null,
      }
    }

    if (provider === 'ollama') {
      const base = ollamaBase(cfg)
      const { res, data, text } = await fetchJson(
        `${base}/api/chat`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userContent },
            ],
            stream: false,
            options: { temperature: 0.2 },
          }),
        },
        OLLAMA_TIMEOUT_MS
      )
      if (!res.ok) {
        const detail = extractApiError(data, text)
        return { ok: false, error: friendlyHttpError(res.status, detail, 'ollama', model) }
      }
      const content =
        data && data.message && typeof data.message.content === 'string'
          ? data.message.content.trim()
          : ''
      if (!content) {
        return {
          ok: false,
          error: "Ollama n'a renvoyé aucune explication exploitable. Vérifiez que le modèle est installé (ollama pull " + model + ').',
        }
      }
      return {
        ok: true,
        explanation: content,
        model: (data && data.model) || model,
        provider,
        usage: data && data.eval_count ? { completion_tokens: data.eval_count } : null,
      }
    }

    // Groq / OpenAI (API compatible OpenAI).
    const key = getStoredKey(cfg, provider)
    const baseUrl = DEFAULT_BASE_URLS[provider]
    const { res, data, text } = await callOpenAICompatible({
      baseUrl,
      key,
      model,
      systemPrompt,
      userContent,
      isGroq: provider === 'groq',
    })
    if (!res.ok) {
      const detail = extractApiError(data, text)
      return { ok: false, error: friendlyHttpError(res.status, detail, provider, model) }
    }
    const choice = data && Array.isArray(data.choices) ? data.choices[0] : null
    const content =
      choice && choice.message && typeof choice.message.content === 'string'
        ? choice.message.content.trim()
        : ''
    if (!content) {
      const reason = choice && choice.finish_reason ? ` (${choice.finish_reason})` : ''
      return {
        ok: false,
        error: `${providerName(provider)} n'a renvoyé aucune explication exploitable${reason}. Réessayez ou choisissez un autre modèle.`,
      }
    }
    return {
      ok: true,
      explanation: content,
      model: (data && data.model) || model,
      provider,
      usage: (data && data.usage) || null,
    }
  } catch (err) {
    return { ok: false, error: networkErrorMessage(err, provider) }
  }
}

// ─── IPC registration ──────────────────────────────────────────────────
function registerGroqHandlers() {
  ipcMain.handle('groq:getConfig', () => publicConfig())

  ipcMain.handle('groq:saveKey', (_, rawKey, rawProvider) => {
    const cfg = loadConfig()
    const provider = normalizeProvider(rawProvider) || cfg.provider
    const key = String(rawKey || '').trim().replace(/^Bearer\s+/i, '')
    if (provider !== 'ollama') {
      if (!key) {
        return { ok: false, error: `Veuillez saisir votre clé API ${providerName(provider)}.` }
      }
      if (/\s/.test(key)) {
        return { ok: false, error: "La clé API ne doit pas contenir d'espaces." }
      }
    }
    try {
      cfg.providers[provider].apiKey = provider === 'ollama' ? '' : encodeKey(key)
      cfg.provider = provider
      saveConfig(cfg)
      return { ok: true, config: publicConfig() }
    } catch (err) {
      return { ok: false, error: `Impossible d'enregistrer la clé : ${err.message}` }
    }
  })

  ipcMain.handle('groq:clearKey', (_, rawProvider) => {
    try {
      const cfg = loadConfig()
      const provider = normalizeProvider(rawProvider) || cfg.provider
      cfg.providers[provider].apiKey = ''
      saveConfig(cfg)
      return { ok: true, config: publicConfig() }
    } catch (err) {
      return { ok: false, error: `Impossible d'effacer la clé : ${err.message}` }
    }
  })

  ipcMain.handle('groq:setProvider', (_, rawProvider) => {
    const provider = normalizeProvider(rawProvider)
    if (!provider) return { ok: false, error: 'Fournisseur inconnu.' }
    try {
      const cfg = loadConfig()
      cfg.provider = provider
      saveConfig(cfg)
      return { ok: true, config: publicConfig() }
    } catch (err) {
      return { ok: false, error: `Impossible de changer de fournisseur : ${err.message}` }
    }
  })

  ipcMain.handle('groq:setModel', (_, rawModel, rawProvider) => {
    try {
      const cfg = loadConfig()
      const provider = normalizeProvider(rawProvider) || cfg.provider
      const model = String(rawModel || '').trim() || DEFAULT_MODELS[provider]
      cfg.providers[provider].model = model
      saveConfig(cfg)
      return { ok: true, config: publicConfig() }
    } catch (err) {
      return { ok: false, error: `Impossible d'enregistrer le modèle : ${err.message}` }
    }
  })

  ipcMain.handle('groq:setLanguage', (_, rawLanguage) => {
    try {
      const cfg = loadConfig()
      cfg.language = normalizeLanguage(rawLanguage)
      saveConfig(cfg)
      return { ok: true, config: publicConfig() }
    } catch (err) {
      return { ok: false, error: `Impossible d'enregistrer la langue : ${err.message}` }
    }
  })

  ipcMain.handle('groq:setBaseUrl', (_, rawUrl) => {
    const normalized = normalizeBaseUrl(rawUrl)
    if (!normalized) {
      return { ok: false, error: "L'adresse d'Ollama est invalide (exemple : http://localhost:11434)." }
    }
    try {
      const cfg = loadConfig()
      cfg.providers.ollama.baseUrl = normalized
      // Sans modèle, Ollama n'est pas considéré comme configuré.
      saveConfig(cfg)
      return { ok: true, config: publicConfig() }
    } catch (err) {
      return { ok: false, error: `Impossible d'enregistrer l'adresse : ${err.message}` }
    }
  })

  ipcMain.handle('groq:setAutoExplain', (_, enabled) => {
    try {
      const cfg = loadConfig()
      cfg.autoExplain = !!enabled
      saveConfig(cfg)
      return { ok: true, config: publicConfig() }
    } catch (err) {
      return { ok: false, error: `Impossible d'enregistrer le réglage : ${err.message}` }
    }
  })

  ipcMain.handle('groq:testKey', async (_, rawKey, rawProvider) => {
    const cfg = loadConfig()
    const provider = normalizeProvider(rawProvider) || cfg.provider
    let key = String(rawKey || '').trim().replace(/^Bearer\s+/i, '')
    if (provider !== 'ollama' && !key) key = getStoredKey(cfg, provider)
    if (provider !== 'ollama' && !key) {
      return { ok: false, error: `Aucune clé API ${providerName(provider)} à tester.` }
    }
    if (provider === 'ollama') {
      return await testProvider('ollama', '', rawKey ? String(rawKey) : '')
    }
    return await testProvider(provider, key)
  })

  ipcMain.handle('groq:explain', async (_, payload) => {
    try {
      return await explainError(payload)
    } catch (err) {
      return {
        ok: false,
        error: err && err.message ? err.message : "Erreur inattendue lors de l'appel au fournisseur IA.",
      }
    }
  })
}

module.exports = { registerGroqHandlers, DEFAULT_MODELS, redactSecrets }
