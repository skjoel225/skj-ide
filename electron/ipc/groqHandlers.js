const { ipcMain, app, safeStorage } = require('electron')
const fs = require('fs')
const path = require('path')

// Groq API (OpenAI-compatible endpoint).
// The user's own API key is stored locally (encrypted with the OS keystore
// when available). Nothing is embedded in the application.
const GROQ_API_BASE = 'https://api.groq.com/openai/v1'
const DEFAULT_MODEL = 'openai/gpt-oss-120b'
const EXPLAIN_TIMEOUT_MS = 45000
const TEST_TIMEOUT_MS = 15000
const MAX_ERROR_CHARS = 6000

const SYSTEM_PROMPT = `Tu es un assistant de débogage intégré à l'IDE SKJ IDE.
L'utilisateur te transmet la sortie d'un terminal contenant une erreur (commande, script, build, test, etc.).
Réponds TOUJOURS en français, de façon claire, pédagogique et concise, au format Markdown avec ces sections :

### Traduction de l'erreur
Reformule l'erreur en français simple et explique ce qu'elle signifie concrètement.

### Cause probable
Explique pourquoi cette erreur se produit (contexte Windows / terminal / projet si utile).

### Comment corriger
Donne des étapes concrètes et numérotées pour résoudre le problème, avec les commandes ou extraits de code exacts à utiliser lorsque c'est pertinent.

### Vérification
Indique comment vérifier que le problème est bien résolu.

Si la sortie ne contient pas réellement d'erreur, dis-le brièvement. Ne recopie pas inutilement toute la sortie brute.`

function configPath() {
  return path.join(app.getPath('userData'), 'groq-config.json')
}

function loadConfig() {
  try {
    const raw = fs.readFileSync(configPath(), 'utf8')
    const parsed = JSON.parse(raw)
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      model:
        typeof parsed.model === 'string' && parsed.model.trim()
          ? parsed.model.trim()
          : DEFAULT_MODEL,
      autoExplain: parsed.autoExplain !== false,
    }
  } catch {
    return { apiKey: '', model: DEFAULT_MODEL, autoExplain: true }
  }
}

function saveConfig(cfg) {
  const file = configPath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        apiKey: cfg.apiKey || '',
        model: cfg.model || DEFAULT_MODEL,
        autoExplain: cfg.autoExplain !== false,
      },
      null,
      2
    ),
    { encoding: 'utf8', mode: 0o600 }
  )
}

// ─── API key encryption (OS keystore via Electron safeStorage) ─────────
function encodeKey(key) {
  if (!key) return ''
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return 'enc:' + safeStorage.encryptString(key).toString('base64')
    }
  } catch {
    // Fall through to the base64 fallback below.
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

function getStoredKey() {
  return decodeKey(loadConfig().apiKey).trim()
}

function maskKey(key) {
  if (!key) return ''
  if (key.length <= 4) return '••••'
  return '••••••••' + key.slice(-4)
}

function publicConfig() {
  const cfg = loadConfig()
  const key = decodeKey(cfg.apiKey).trim()
  return {
    configured: !!key,
    maskedKey: maskKey(key),
    model: cfg.model,
    autoExplain: cfg.autoExplain !== false,
  }
}

// ─── Groq HTTP helpers ─────────────────────────────────────────────────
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

function networkErrorMessage(err) {
  if (err && err.code === 'TIMEOUT') {
    return "L'API Groq n'a pas répondu à temps. Vérifiez votre connexion puis réessayez."
  }
  return "Impossible de joindre l'API Groq. Vérifiez votre connexion Internet puis réessayez."
}

function extractApiError(data, text) {
  if (data && data.error) {
    if (typeof data.error === 'string') return data.error
    if (typeof data.error.message === 'string') return data.error.message
  }
  if (typeof text === 'string' && text.trim() && text.length < 300) {
    return text.trim()
  }
  return ''
}

function friendlyHttpError(status, detail, model) {
  const suffix = detail ? ` (${detail})` : ''
  if (
    /decommission|deprecat|no longer supported|does not exist|model_not_found|invalid model/i.test(
      detail || ''
    )
  ) {
    return `Le modèle ${model ? `« ${model} » ` : ''}n'est pas disponible sur Groq. Choisissez un autre modèle (par exemple ${DEFAULT_MODEL}).${suffix}`
  }
  if (status === 401) {
    return "Clé API Groq invalide ou révoquée. Vérifiez votre clé sur https://console.groq.com/keys."
  }
  if (status === 403) {
    return `Accès refusé par Groq${suffix}. Votre clé n'a peut-être pas accès à ce modèle.`
  }
  if (status === 404) {
    return `Ressource ou modèle introuvable sur Groq${suffix}. Choisissez un autre modèle.`
  }
  if (status === 413) {
    return "Le contenu envoyé est trop volumineux pour l'API Groq."
  }
  if (status === 429) {
    return "Limite de requêtes Groq atteinte. Patientez quelques secondes avant de réessayer."
  }
  if (status === 400) {
    return `Requête refusée par Groq${suffix}.`
  }
  if (status >= 500) {
    return `Le service Groq est temporairement indisponible (HTTP ${status}). Réessayez plus tard.`
  }
  return `Erreur de l'API Groq (HTTP ${status})${suffix}.`
}

async function testKey(candidateKey) {
  try {
    const { res, data, text } = await fetchJson(
      `${GROQ_API_BASE}/models`,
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
      return { ok: false, error: friendlyHttpError(res.status, detail) }
    }
    const models = Array.isArray(data && data.data)
      ? data.data.map((m) => m && m.id).filter(Boolean)
      : []
    return { ok: true, models }
  } catch (err) {
    return { ok: false, error: networkErrorMessage(err) }
  }
}

async function explainError(payload) {
  const cfg = loadConfig()
  const key = decodeKey(cfg.apiKey).trim()
  if (!key) {
    return {
      ok: false,
      error:
        "Aucune clé API Groq enregistrée. Configurez votre clé pour activer l'explication des erreurs.",
    }
  }

  let errorText = String((payload && payload.errorText) || '').trim()
  if (!errorText) {
    return { ok: false, error: "Aucun texte d'erreur à analyser." }
  }
  if (errorText.length > MAX_ERROR_CHARS) {
    errorText =
      errorText.slice(0, MAX_ERROR_CHARS).replace(/\s+$/, '') +
      '\n[… sortie tronquée …]'
  }

  const model = cfg.model || DEFAULT_MODEL
  const terminalLabel = payload && payload.terminalLabel
  const projectRoot = payload && payload.projectRoot

  const userContent = [
    'Contexte :',
    `- Système : ${platformLabel()}`,
    terminalLabel ? `- Terminal : ${terminalLabel}` : null,
    projectRoot ? `- Dossier du projet : ${projectRoot}` : null,
    '',
    "Sortie du terminal contenant l'erreur :",
    '```',
    errorText.replace(/```/g, '`\u200b``'),
    '```',
    '',
    'Explique cette erreur en français et indique précisément comment la corriger.',
  ]
    .filter((line) => line !== null)
    .join('\n')

  const body = {
    model,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userContent },
    ],
    temperature: 0.2,
    max_completion_tokens: 3000,
  }
  // GPT-OSS models accept a reasoning effort. "low" keeps error explanations
  // fast and inexpensive while remaining accurate.
  if (/^openai\/gpt-oss/i.test(model)) {
    body.reasoning_effort = 'low'
  }

  try {
    const { res, data, text } = await fetchJson(
      `${GROQ_API_BASE}/chat/completions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
      },
      EXPLAIN_TIMEOUT_MS
    )

    if (!res.ok) {
      const detail = extractApiError(data, text)
      return { ok: false, error: friendlyHttpError(res.status, detail, model) }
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
        error: `Groq n'a renvoyé aucune explication exploitable${reason}. Réessayez ou choisissez un autre modèle.`,
      }
    }

    return {
      ok: true,
      explanation: content,
      model: (data && data.model) || model,
      usage: (data && data.usage) || null,
    }
  } catch (err) {
    return { ok: false, error: networkErrorMessage(err) }
  }
}

// ─── IPC registration ──────────────────────────────────────────────────
function registerGroqHandlers() {
  ipcMain.handle('groq:getConfig', () => publicConfig())

  ipcMain.handle('groq:saveKey', (_, rawKey) => {
    const key = String(rawKey || '').trim()
    if (!key) {
      return { ok: false, error: 'Veuillez saisir votre clé API Groq.' }
    }
    if (/\s/.test(key)) {
      return { ok: false, error: "La clé API ne doit pas contenir d'espaces." }
    }
    try {
      const cfg = loadConfig()
      cfg.apiKey = encodeKey(key)
      saveConfig(cfg)
      return { ok: true, config: publicConfig() }
    } catch (err) {
      return {
        ok: false,
        error: `Impossible d'enregistrer la clé : ${err.message}`,
      }
    }
  })

  ipcMain.handle('groq:clearKey', () => {
    try {
      const cfg = loadConfig()
      cfg.apiKey = ''
      saveConfig(cfg)
      return { ok: true, config: publicConfig() }
    } catch (err) {
      return {
        ok: false,
        error: `Impossible d'effacer la clé : ${err.message}`,
      }
    }
  })

  ipcMain.handle('groq:setModel', (_, rawModel) => {
    const model = String(rawModel || '').trim() || DEFAULT_MODEL
    try {
      const cfg = loadConfig()
      cfg.model = model
      saveConfig(cfg)
      return { ok: true, config: publicConfig() }
    } catch (err) {
      return {
        ok: false,
        error: `Impossible d'enregistrer le modèle : ${err.message}`,
      }
    }
  })

  ipcMain.handle('groq:setAutoExplain', (_, enabled) => {
    try {
      const cfg = loadConfig()
      cfg.autoExplain = !!enabled
      saveConfig(cfg)
      return { ok: true, config: publicConfig() }
    } catch (err) {
      return {
        ok: false,
        error: `Impossible d'enregistrer le réglage : ${err.message}`,
      }
    }
  })

  ipcMain.handle('groq:testKey', async (_, rawKey) => {
    let key = String(rawKey || '').trim()
    if (!key) key = getStoredKey()
    if (!key) {
      return { ok: false, error: "Aucune clé API Groq à tester." }
    }
    return await testKey(key)
  })

  ipcMain.handle('groq:explain', async (_, payload) => {
    try {
      return await explainError(payload)
    } catch (err) {
      return {
        ok: false,
        error: err && err.message ? err.message : "Erreur inattendue lors de l'appel à Groq.",
      }
    }
  })
}

module.exports = { registerGroqHandlers, DEFAULT_MODEL }
