import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { terminalService } from '../../services/terminalService'
import { TerminalErrorWatcher } from './errorDetection'
import Icon from '../common/Icon'
import './ErrorExplainerPanel.css'

const MAX_ENTRIES = 20
const FALLBACK_PROVIDER = 'groq'
const FALLBACK_MODELS = {
  groq: 'openai/gpt-oss-120b',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  ollama: 'llama3.2',
}

const PROVIDERS = [
  {
    id: 'groq',
    label: 'Groq',
    docsUrl: 'https://console.groq.com/keys',
    keyPlaceholder: 'gsk_...',
    cloud: true,
  },
  {
    id: 'openai',
    label: 'OpenAI',
    docsUrl: 'https://platform.openai.com/api-keys',
    keyPlaceholder: 'sk-...',
    cloud: true,
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    docsUrl: 'https://console.anthropic.com/settings/keys',
    keyPlaceholder: 'sk-ant-...',
    cloud: true,
  },
  {
    id: 'ollama',
    label: 'Ollama (local)',
    docsUrl: 'https://ollama.com/download',
    keyPlaceholder: '',
    cloud: false,
  },
]

const PROVIDER_LABEL = Object.fromEntries(PROVIDERS.map((p) => [p.id, p.label.split(' (')[0]]))

const RECOMMENDED_MODELS = {
  groq: [
    { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B — recommandé (précis)' },
    { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B — rapide' },
    { id: 'qwen/qwen3.8-27b', label: 'Qwen 3.8 27B' },
  ],
  openai: [
    { id: 'gpt-4o-mini', label: 'GPT-4o mini — rapide' },
    { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini' },
    { id: 'gpt-4o', label: 'GPT-4o' },
  ],
  anthropic: [
    { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku — rapide' },
    { id: 'claude-3-5-sonnet-latest', label: 'Claude 3.5 Sonnet' },
  ],
  ollama: [],
}

const UNUSABLE_MODEL_PATTERN =
  /whisper|tts|orpheus|prompt-guard|safeguard|playai|guard|embed|dall-e|moderation|audio|realtime|transcribe|image|search|codex-mini/i

const LANGUAGES = [
  { id: 'fr', label: 'FR', title: 'Explications en français' },
  { id: 'en', label: 'EN', title: 'Explanations in English' },
  { id: 'es', label: 'ES', title: 'Explicaciones en español' },
]

function getGroqApi() {
  if (typeof window === 'undefined') return null
  return (window.electronAPI && window.electronAPI.groq) || null
}

function formatTime(timestamp) {
  try {
    return new Date(timestamp).toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  } catch {
    return ''
  }
}

async function copyToClipboard(text) {
  try {
    if (window.electronAPI && window.electronAPI.clipboard && window.electronAPI.clipboard.writeText) {
      await window.electronAPI.clipboard.writeText(text)
      return true
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Ignore clipboard errors.
  }
  return false
}

function openExternal(url) {
  try {
    if (window.electronAPI && window.electronAPI.shell && window.electronAPI.shell.openExternal) {
      window.electronAPI.shell.openExternal(url)
    }
  } catch {
    // Ignore.
  }
}

// Nettoie une clé collée (espaces, guillemets, préfixe « Bearer »).
function normalizeKey(raw) {
  return String(raw || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim()
}

// Erreur réseau / timeout : on peut quand même enregistrer la clé.
function isNetworkIssue(message) {
  return /Impossible de joindre|n'a pas répondu à temps|Ollama n'a pas répondu|Impossible de joindre Ollama|network|fetch failed|timeout/i.test(
    String(message || '')
  )
}

function firstSentence(text) {
  const plain = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*`_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!plain) return ''
  if (plain.length <= 190) return plain
  const dot = plain.indexOf('. ')
  if (dot > 30 && dot < 190) return plain.slice(0, dot + 1)
  return plain.slice(0, 187).trimEnd() + '…'
}

/**
 * Extrait le résumé court (« En bref » / « In short » / « En resumen ») et
 * les détails développés d'une explication Markdown.
 */
function parseExplanation(text) {
  const raw = String(text || '').trim()
  if (!raw) return { summary: '', details: '', hasSummary: false }
  const headerRe = /^#{1,4}\s*(?:En bref|In short|En resumen)\s*$/im
  const match = headerRe.exec(raw)
  if (!match) {
    return { summary: firstSentence(raw), details: raw, hasSummary: false }
  }
  const after = raw.slice(match.index + match[0].length)
  const nextHeader = after.search(/\n#{1,4}\s+/)
  const summaryPart = (nextHeader === -1 ? after : after.slice(0, nextHeader)).trim()
  const detailsPart = nextHeader === -1 ? '' : after.slice(nextHeader).trim()
  const summary = summaryPart
    .replace(/^[>\-\s*]+/gm, '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return {
    summary: summary || firstSentence(raw),
    details: detailsPart || raw,
    hasSummary: true,
  }
}

function buildSkjCodePrompt(entry) {
  const errorPart = String(entry.errorText || '').replace(/\s+/g, ' ').trim().slice(0, 800)
  const analysis = entry.summary
    ? entry.summary
    : firstSentence(entry.explanation || '')
  const fixSteps = String(entry.explanation || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,4}\s*(?:En bref|In short|En resumen)\s*$/gim, ' ')
    .replace(/[#>*`_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900)
  const parts = [`Corrige cette erreur dans mon projet.`, `Erreur : ${errorPart}`]
  if (analysis) parts.push(`Analyse : ${analysis}`)
  if (fixSteps && fixSteps !== analysis) parts.push(`Piste de correction : ${fixSteps}`)
  return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 1900)
}

function MarkdownLink({ node, href, children, ...props }) {
  const handleClick = (event) => {
    event.preventDefault()
    if (href) openExternal(href)
  }
  return (
    <a {...props} href={href} onClick={handleClick} title={href}>
      {children}
    </a>
  )
}

const MARKDOWN_COMPONENTS = { a: MarkdownLink }

function statusBadge(entry) {
  if (entry.resolved) return 'Résolue'
  switch (entry.status) {
    case 'pending':
      return 'À analyser'
    case 'loading':
      return 'Analyse…'
    case 'done':
      return 'Expliquée'
    case 'error':
      return 'Échec'
    default:
      return ''
  }
}

export default function ErrorExplainerPanel({
  projectRoot,
  terminals = [],
  isActive = true,
  onExplained,
  onEntryCountChange,
}) {
  // ─── Configuration du fournisseur IA ──────────────────────────────────
  const defaultConfig = {
    provider: FALLBACK_PROVIDER,
    configured: false,
    maskedKey: '',
    model: FALLBACK_MODELS[FALLBACK_PROVIDER],
    baseUrl: '',
    autoExplain: true,
    language: 'fr',
    providers: {},
  }
  const [config, setConfig] = useState(defaultConfig)
  const [configLoaded, setConfigLoaded] = useState(false)
  const configRef = useRef(config)
  const applyConfig = useCallback((next) => {
    if (!next) return
    const merged = { ...defaultConfig, ...next }
    merged.providers = next.providers || {}
    configRef.current = merged
    setConfig(merged)
  }, [])

  // ─── Formulaire de configuration (clé / Ollama) ───────────────────────
  const [showKeyForm, setShowKeyForm] = useState(false)
  const [setupProvider, setSetupProvider] = useState(FALLBACK_PROVIDER)
  const [keyDraft, setKeyDraft] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [ollamaUrlDraft, setOllamaUrlDraft] = useState('http://localhost:11434')
  const [ollamaModelDraft, setOllamaModelDraft] = useState(FALLBACK_MODELS.ollama)
  const [ollamaModels, setOllamaModels] = useState([])
  const [keyBusy, setKeyBusy] = useState(false)
  const [keyStatus, setKeyStatus] = useState(null)
  const [headerStatus, setHeaderStatus] = useState(null)
  const [headerBusy, setHeaderBusy] = useState(false)
  const [availableModels, setAvailableModels] = useState([])
  const [modelsProvider, setModelsProvider] = useState(null)

  // ─── Erreurs détectées / explications ─────────────────────────────────
  const [entries, setEntries] = useState([])
  const entriesRef = useRef(entries)
  const [queueTick, setQueueTick] = useState(0)
  const queueBusyRef = useRef(false)
  const loadingIdsRef = useRef(new Set())
  const entryCounterRef = useRef(0)
  const [copiedId, setCopiedId] = useState(null)
  const copiedTimerRef = useRef(null)
  const [terminalFilter, setTerminalFilter] = useState('all')

  // ─── Refs pour le watcher (évite les fermetures obsolètes) ────────────
  const terminalIdsRef = useRef(new Set(terminals.map((t) => t.id)))
  const terminalLabelsRef = useRef(new Map(terminals.map((t) => [t.id, t.label || t.id])))
  const projectRootRef = useRef(projectRoot)
  const watcherRef = useRef(null)
  const onExplainedRef = useRef(onExplained)
  useEffect(() => {
    onExplainedRef.current = onExplained
  }, [onExplained])

  useEffect(() => {
    terminalIdsRef.current = new Set(terminals.map((t) => t.id))
    terminalLabelsRef.current = new Map(terminals.map((t) => [t.id, t.label || t.id]))
  }, [terminals])

  useEffect(() => {
    projectRootRef.current = projectRoot
  }, [projectRoot])

  const setEntriesSafe = useCallback((updater) => {
    setEntries((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater
      entriesRef.current = next
      return next
    })
  }, [])

  // ─── Chargement de la configuration ───────────────────────────────────
  useEffect(() => {
    let cancelled = false
    const api = getGroqApi()
    if (!api) {
      setConfigLoaded(true)
      return undefined
    }
    api
      .getConfig()
      .then((cfg) => {
        if (cancelled || !cfg) return
        applyConfig(cfg)
        setSetupProvider(cfg.provider || FALLBACK_PROVIDER)
        setOllamaUrlDraft(cfg.providers?.ollama?.baseUrl || 'http://localhost:11434')
        setOllamaModelDraft(cfg.providers?.ollama?.model || FALLBACK_MODELS.ollama)
        setConfigLoaded(true)
      })
      .catch(() => {
        if (!cancelled) setConfigLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [applyConfig])

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    }
  }, [])

  // ─── Détection des erreurs dans les terminaux ─────────────────────────
  const handleDetected = useCallback(
    ({ terminalId, text, detectedAt }) => {
      const label = terminalLabelsRef.current.get(terminalId) || terminalId
      entryCounterRef.current += 1
      const entry = {
        id: `err-${Date.now()}-${entryCounterRef.current}`,
        time: detectedAt || Date.now(),
        terminalId,
        terminalLabel: label,
        errorText: text,
        status: 'pending',
        explanation: '',
        summary: '',
        details: '',
        hasSummary: false,
        detailsOpen: false,
        resolved: false,
        error: '',
        modelUsed: '',
        providerUsed: '',
      }
      setEntriesSafe((prev) => {
        if (prev.some((e) => e.errorText === text && e.status !== 'done')) return prev
        return [entry, ...prev].slice(0, MAX_ENTRIES)
      })
    },
    [setEntriesSafe]
  )
  const handleDetectedRef = useRef(handleDetected)
  useEffect(() => {
    handleDetectedRef.current = handleDetected
  }, [handleDetected])

  useEffect(() => {
    const watcher = new TerminalErrorWatcher({
      onError: (info) => {
        handleDetectedRef.current?.(info)
      },
    })
    watcherRef.current = watcher
    const offData = terminalService.onData((id, data) => {
      if (!terminalIdsRef.current.has(id)) return
      watcher.feed(id, data)
    })
    return () => {
      offData()
      watcher.dispose()
      watcherRef.current = null
    }
  }, [])

  // ─── Badge de l'onglet (erreurs non résolues) ─────────────────────────
  const unresolvedCount = useMemo(
    () => entries.filter((e) => !e.resolved).length,
    [entries]
  )
  useEffect(() => {
    if (typeof onEntryCountChange === 'function') {
      onEntryCountChange(unresolvedCount)
    }
  }, [unresolvedCount, onEntryCountChange])

  // ─── Envoi d'une erreur au fournisseur IA ─────────────────────────────
  const explainEntry = useCallback(
    async (entryOrId) => {
      const entryId =
        typeof entryOrId === 'string' ? entryOrId : entryOrId && entryOrId.id
      if (!entryId || loadingIdsRef.current.has(entryId)) return
      const entry =
        typeof entryOrId === 'string'
          ? entriesRef.current.find((e) => e.id === entryId)
          : entryOrId
      if (!entry) return

      const api = getGroqApi()
      if (!api) {
        setEntriesSafe((prev) =>
          prev.map((e) =>
            e.id === entryId
              ? { ...e, status: 'error', error: "L'API d'explication n'est pas disponible dans cet environnement." }
              : e
          )
        )
        return
      }

      if (!configRef.current.configured) {
        setEntriesSafe((prev) =>
          prev.map((e) => (e.id === entryId ? { ...e, status: 'pending' } : e))
        )
        return
      }

      loadingIdsRef.current.add(entryId)
      setEntriesSafe((prev) =>
        prev.map((e) =>
          e.id === entryId ? { ...e, status: 'loading', error: '' } : e
        )
      )

      try {
        const result = await api.explain({
          errorText: entry.errorText,
          terminalLabel: entry.terminalLabel,
          projectRoot: projectRootRef.current || '',
        })
        if (result && result.ok) {
          const explanation = result.explanation || ''
          const parsed = parseExplanation(explanation)
          const providerUsed = result.provider || configRef.current.provider || ''
          const modelUsed = result.model || configRef.current.model || ''
          setEntriesSafe((prev) =>
            prev.map((e) =>
              e.id === entryId
                ? {
                    ...e,
                    status: 'done',
                    explanation,
                    summary: parsed.summary,
                    details: parsed.details,
                    hasSummary: parsed.hasSummary,
                    // Un résumé « En bref » reste replié ; une réponse sans
                    // résumé s'affiche directement en entier.
                    detailsOpen: !parsed.hasSummary,
                    error: '',
                    modelUsed,
                    providerUsed,
                  }
                : e
            )
          )
          try {
            onExplainedRef.current?.({
              ...entry,
              id: entryId,
              explanation,
              summary: parsed.summary,
              modelUsed,
              providerUsed,
            })
          } catch {
            // Ignore callback errors.
          }
        } else {
          const message = (result && result.error) || "L'appel au fournisseur IA a échoué."
          setEntriesSafe((prev) =>
            prev.map((e) =>
              e.id === entryId ? { ...e, status: 'error', error: message } : e
            )
          )
        }
      } catch (err) {
        const message = (err && err.message) || 'Impossible de contacter le fournisseur IA. Réessayez.'
        setEntriesSafe((prev) =>
          prev.map((e) =>
            e.id === entryId ? { ...e, status: 'error', error: message } : e
          )
        )
      } finally {
        loadingIdsRef.current.delete(entryId)
      }
    },
    [setEntriesSafe]
  )

  // File d'attente automatique : traite les entrées « À analyser » une par
  // une dès que le fournisseur est configuré et que l'analyse auto est active.
  useEffect(() => {
    if (!configLoaded) return
    if (!config.configured || !config.autoExplain) return
    if (queueBusyRef.current) return
    const next = entries.find((e) => e.status === 'pending')
    if (!next) return

    queueBusyRef.current = true
    ;(async () => {
      try {
        await explainEntry(next)
      } finally {
        queueBusyRef.current = false
        setQueueTick((tick) => tick + 1)
      }
    })()
  }, [entries, config.configured, config.autoExplain, configLoaded, explainEntry, queueTick])

  // ─── Actions configuration ────────────────────────────────────────────
  const openKeyForm = (providerId) => {
    const provider = providerId || configRef.current.provider || FALLBACK_PROVIDER
    setSetupProvider(provider)
    setShowKeyForm(true)
    setShowKey(false)
    setKeyDraft('')
    setKeyStatus(null)
    setOllamaModels([])
    const current = configRef.current
    setOllamaUrlDraft(current.providers?.ollama?.baseUrl || 'http://localhost:11434')
    setOllamaModelDraft(current.providers?.ollama?.model || FALLBACK_MODELS.ollama)
  }

  const closeKeyForm = () => {
    setShowKeyForm(false)
    setKeyDraft('')
    setShowKey(false)
    setKeyStatus(null)
    setOllamaModels([])
  }

  const handleSaveProvider = async () => {
    const api = getGroqApi()
    if (!api) {
      setKeyStatus({ type: 'error', text: "L'API d'explication n'est pas disponible dans cet environnement." })
      return
    }
    const provider = setupProvider

    if (provider === 'ollama') {
      const baseUrl = ollamaUrlDraft.trim() || 'http://localhost:11434'
      let model = ollamaModelDraft.trim() || FALLBACK_MODELS.ollama
      setKeyBusy(true)
      setKeyStatus({ type: 'info', text: 'Connexion à Ollama…' })
      try {
        let test = null
        try {
          test = await api.testKey(baseUrl, 'ollama')
        } catch (err) {
          test = { ok: false, error: (err && err.message) || 'Connexion impossible.' }
        }
        if (test && !test.ok && !isNetworkIssue(test.error)) {
          setKeyStatus({ type: 'error', text: test.error || 'Connexion à Ollama impossible.' })
          return
        }
        let note = ''
        if (test && test.ok) {
          const models = test.models || []
          setOllamaModels(models)
          if (models.length > 0) {
            const found = models.some((m) => m === model || m === `${model}:latest` || m.startsWith(`${model}:`))
            if (!found) {
              const replacement = models[0]
              note = `Le modèle « ${model} » n'est pas installé : « ${replacement} » sera utilisé.`
              model = replacement
            }
          }
        }
        const saved = await api.saveKey('', 'ollama')
        if (!saved || !saved.ok) {
          setKeyStatus({ type: 'error', text: (saved && saved.error) || "Impossible d'enregistrer la configuration." })
          return
        }
        applyConfig(saved.config)
        const baseRes = await api.setBaseUrl(baseUrl)
        if (baseRes && baseRes.ok && baseRes.config) applyConfig(baseRes.config)
        const modelRes = await api.setModel(model, 'ollama')
        if (modelRes && modelRes.ok && modelRes.config) applyConfig(modelRes.config)

        setShowKeyForm(false)
        setKeyDraft('')
        setShowKey(false)
        setKeyStatus(null)
        if (note) {
          setHeaderStatus({ type: 'info', text: note })
        } else if (test && test.ok) {
          setAvailableModels(test.models || [])
          setModelsProvider('ollama')
          setHeaderStatus({ type: 'success', text: 'Ollama connecté et configuré' })
          if (ollamaModels.length === 0 && test.models?.length) setOllamaModels(test.models)
        } else {
          setHeaderStatus({ type: 'info', text: 'Configuration Ollama enregistrée (serveur injoignable pour le moment).' })
        }
      } catch (err) {
        setKeyStatus({ type: 'error', text: (err && err.message) || "Impossible d'enregistrer la configuration." })
      } finally {
        setKeyBusy(false)
      }
      return
    }

    const key = normalizeKey(keyDraft)
    if (!key) {
      setKeyStatus({ type: 'error', text: `Veuillez saisir votre clé API ${PROVIDER_LABEL[provider] || ''}.` })
      return
    }
    setKeyBusy(true)
    setKeyStatus({ type: 'info', text: 'Vérification de la clé auprès du fournisseur…' })
    try {
      let test = null
      try {
        test = await api.testKey(key, provider)
      } catch (err) {
        test = { ok: false, error: (err && err.message) || 'Vérification impossible.' }
      }
      if (test && !test.ok && !isNetworkIssue(test.error)) {
        // Clé manifestement refusée : on ne l'enregistre pas.
        setKeyStatus({ type: 'error', text: (test && test.error) || 'Clé refusée par le fournisseur.' })
        return
      }
      const saved = await api.saveKey(key, provider)
      if (!saved || !saved.ok) {
        setKeyStatus({ type: 'error', text: (saved && saved.error) || "Impossible d'enregistrer la clé." })
        return
      }
      applyConfig(saved.config)
      if (test && test.ok) {
        setAvailableModels(test.models || [])
        setModelsProvider(provider)
        setShowKeyForm(false)
        setKeyDraft('')
        setShowKey(false)
        setKeyStatus(null)
        setHeaderStatus({ type: 'success', text: 'Clé enregistrée et validée' })
      } else {
        setShowKeyForm(false)
        setKeyDraft('')
        setShowKey(false)
        setKeyStatus(null)
        setHeaderStatus({ type: 'info', text: 'Clé enregistrée (vérification impossible hors ligne).' })
      }
    } catch (err) {
      setKeyStatus({ type: 'error', text: (err && err.message) || "Impossible d'enregistrer la clé." })
    } finally {
      setKeyBusy(false)
    }
  }

  const handleTestDraft = async () => {
    const api = getGroqApi()
    if (!api) return
    const provider = setupProvider
    setKeyBusy(true)
    try {
      if (provider === 'ollama') {
        const baseUrl = ollamaUrlDraft.trim() || 'http://localhost:11434'
        setKeyStatus({ type: 'info', text: 'Connexion à Ollama…' })
        const test = await api.testKey(baseUrl, 'ollama')
        if (test && test.ok) {
          const models = test.models || []
          setOllamaModels(models)
          setKeyStatus({
            type: 'success',
            text: models.length > 0
              ? `Ollama accessible — ${models.length} modèle(s) détecté(s).`
              : 'Ollama accessible, mais aucun modèle installé (ollama pull llama3.2).',
          })
        } else {
          setKeyStatus({ type: 'error', text: (test && test.error) || 'Connexion à Ollama impossible.' })
        }
        return
      }
      const key = normalizeKey(keyDraft)
      if (!key) {
        setKeyStatus({ type: 'error', text: 'Saisissez d’abord votre clé API.' })
        return
      }
      setKeyStatus({ type: 'info', text: 'Test de la clé auprès du fournisseur…' })
      try {
        const test = await api.testKey(key, provider)
        if (test && test.ok) {
          setAvailableModels(test.models || [])
          setModelsProvider(provider)
          setKeyStatus({ type: 'success', text: 'Clé API valide' })
        } else {
          setKeyStatus({ type: 'error', text: (test && test.error) || 'Clé refusée par le fournisseur.' })
        }
      } catch (err) {
        setKeyStatus({ type: 'error', text: (err && err.message) || 'Test impossible.' })
      }
    } finally {
      setKeyBusy(false)
    }
  }

  const handleTestStoredProvider = async () => {
    const api = getGroqApi()
    if (!api) return
    const provider = configRef.current.provider
    setHeaderBusy(true)
    setHeaderStatus({ type: 'info', text: 'Test en cours…' })
    try {
      const args = provider === 'ollama'
        ? [configRef.current.providers?.ollama?.baseUrl || 'http://localhost:11434', 'ollama']
        : [undefined, provider]
      const test = await api.testKey(...args)
      if (test && test.ok) {
        setAvailableModels(test.models || [])
        setModelsProvider(provider)
        const count = (test.models || []).length
        setHeaderStatus({
          type: 'success',
          text: provider === 'ollama'
            ? `Ollama accessible (${count} modèle(s))`
            : count > 0
            ? `Clé valide (${count} modèles disponibles)`
            : 'Clé valide',
        })
      } else {
        setHeaderStatus({ type: 'error', text: (test && test.error) || 'Test échoué.' })
      }
    } catch (err) {
      setHeaderStatus({ type: 'error', text: (err && err.message) || 'Test impossible.' })
    } finally {
      setHeaderBusy(false)
    }
  }

  const handleClearKey = async () => {
    const provider = configRef.current.provider
    if (provider === 'ollama') return
    const label = PROVIDER_LABEL[provider] || 'Groq'
    const confirmed = window.confirm(
      `Effacer la clé API ${label} enregistrée sur cet ordinateur ?\n\n` +
        'Les erreurs déjà expliquées restent affichées, mais l’analyse automatique ' +
        'sera désactivée jusqu’à la saisie d’une nouvelle clé.'
    )
    if (!confirmed) return
    const api = getGroqApi()
    if (!api) return
    setHeaderBusy(true)
    try {
      const result = await api.clearKey(provider)
      if (result && result.ok && result.config) {
        applyConfig(result.config)
        closeKeyForm()
        setHeaderStatus(null)
        setAvailableModels([])
        setModelsProvider(null)
      } else {
        setHeaderStatus({ type: 'error', text: (result && result.error) || "Impossible d'effacer la clé." })
      }
    } catch (err) {
      setHeaderStatus({ type: 'error', text: (err && err.message) || "Impossible d'effacer la clé." })
    } finally {
      setHeaderBusy(false)
    }
  }

  const handleProviderChange = async (event) => {
    const provider = event.target.value
    const api = getGroqApi()
    if (!api || !provider || provider === configRef.current.provider) return
    setHeaderBusy(true)
    setHeaderStatus(null)
    try {
      const result = await api.setProvider(provider)
      if (result && result.ok && result.config) {
        applyConfig(result.config)
        setAvailableModels([])
        setModelsProvider(null)
        const next = result.config
        setOllamaUrlDraft(next.providers?.ollama?.baseUrl || 'http://localhost:11434')
        setOllamaModelDraft(next.providers?.ollama?.model || FALLBACK_MODELS.ollama)
        if (!next.configured) {
          openKeyForm(provider)
        } else {
          try {
            const test = await api.testKey(undefined, provider)
            if (test && test.ok) {
              setAvailableModels(test.models || [])
              setModelsProvider(provider)
            }
          } catch {
            // Ignore.
          }
        }
      } else if (result && result.error) {
        setHeaderStatus({ type: 'error', text: result.error })
      }
    } catch (err) {
      setHeaderStatus({ type: 'error', text: (err && err.message) || 'Impossible de changer de fournisseur.' })
    } finally {
      setHeaderBusy(false)
    }
  }

  const handleModelChange = async (event) => {
    const model = event.target.value
    if (!model) return
    const api = getGroqApi()
    if (!api) return
    const previous = configRef.current
    applyConfig({ ...previous, model })
    setHeaderStatus(null)
    try {
      const result = await api.setModel(model, previous.provider)
      if (result && result.ok && result.config) {
        applyConfig(result.config)
      } else {
        applyConfig(previous)
        if (result && result.error) setHeaderStatus({ type: 'error', text: result.error })
      }
    } catch (err) {
      applyConfig(previous)
      setHeaderStatus({ type: 'error', text: (err && err.message) || 'Impossible de changer de modèle.' })
    }
  }

  const handleLanguageChange = async (event) => {
    const language = event.target.value
    const api = getGroqApi()
    if (!api) return
    const previous = configRef.current
    applyConfig({ ...previous, language })
    try {
      const result = await api.setLanguage(language)
      if (result && result.ok && result.config) {
        applyConfig(result.config)
      } else {
        applyConfig(previous)
        if (result && result.error) setHeaderStatus({ type: 'error', text: result.error })
      }
    } catch (err) {
      applyConfig(previous)
      setHeaderStatus({ type: 'error', text: (err && err.message) || 'Impossible de modifier la langue.' })
    }
  }

  const handleAutoExplainChange = async (enabled) => {
    const api = getGroqApi()
    if (!api) return
    const previous = configRef.current
    applyConfig({ ...previous, autoExplain: enabled })
    try {
      const result = await api.setAutoExplain(enabled)
      if (result && result.ok && result.config) {
        applyConfig(result.config)
      } else {
        applyConfig(previous)
        if (result && result.error) setHeaderStatus({ type: 'error', text: result.error })
      }
    } catch (err) {
      applyConfig(previous)
      setHeaderStatus({ type: 'error', text: (err && err.message) || 'Impossible de modifier ce réglage.' })
    }
  }

  // ─── Actions sur les entrées ──────────────────────────────────────────
  const handleClearEntries = useCallback(() => {
    watcherRef.current?.clear()
    loadingIdsRef.current.clear()
    setCopiedId(null)
    setTerminalFilter('all')
    setEntriesSafe([])
  }, [setEntriesSafe])

  const handleRemoveEntry = useCallback(
    (entryId) => {
      setCopiedId((current) => (current === entryId ? null : current))
      setEntriesSafe((prev) => prev.filter((e) => e.id !== entryId))
    },
    [setEntriesSafe]
  )

  const toggleResolved = useCallback(
    (entryId) => {
      setEntriesSafe((prev) =>
        prev.map((e) => (e.id === entryId ? { ...e, resolved: !e.resolved } : e))
      )
    },
    [setEntriesSafe]
  )

  const toggleDetails = useCallback(
    (entryId) => {
      setEntriesSafe((prev) =>
        prev.map((e) => (e.id === entryId ? { ...e, detailsOpen: !e.detailsOpen } : e))
      )
    },
    [setEntriesSafe]
  )

  const handleCopyEntry = useCallback(async (entry) => {
    const text = entry.explanation || entry.errorText || ''
    const ok = await copyToClipboard(text)
    if (!ok) return
    setCopiedId(entry.id)
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    copiedTimerRef.current = setTimeout(() => {
      setCopiedId((current) => (current === entry.id ? null : current))
    }, 1600)
  }, [])

  const handleFixWithSkjCode = useCallback((entry) => {
    const prompt = buildSkjCodePrompt(entry)
    if (!prompt) return
    window.dispatchEvent(new CustomEvent('skj:send-to-skjcode', { detail: { text: prompt } }))
  }, [])

  // ─── Listes dérivées ──────────────────────────────────────────────────
  const provider = config.provider || FALLBACK_PROVIDER
  const providerInfo = PROVIDERS.find((p) => p.id === provider) || PROVIDERS[0]

  const terminalFilters = useMemo(() => {
    const map = new Map()
    for (const e of entries) {
      if (!map.has(e.terminalId)) map.set(e.terminalId, e.terminalLabel || e.terminalId)
    }
    return Array.from(map, ([id, label]) => ({ id, label }))
  }, [entries])

  useEffect(() => {
    if (terminalFilter !== 'all' && !terminalFilters.some((t) => t.id === terminalFilter)) {
      setTerminalFilter('all')
    }
  }, [terminalFilter, terminalFilters])

  const visibleEntries = useMemo(
    () => (terminalFilter === 'all' ? entries : entries.filter((e) => e.terminalId === terminalFilter)),
    [entries, terminalFilter]
  )

  const modelOptions = useMemo(() => {
    const options = new Map()
    for (const model of RECOMMENDED_MODELS[provider] || []) options.set(model.id, model.label)
    if (modelsProvider === provider) {
      for (const id of availableModels) {
        if (!id || options.has(id) || UNUSABLE_MODEL_PATTERN.test(id)) continue
        options.set(id, id)
      }
    }
    if (config.model && !options.has(config.model)) {
      options.set(config.model, config.model)
    }
    return Array.from(options, ([id, label]) => ({ id, label }))
  }, [availableModels, modelsProvider, config.model, provider])

  const setupInfo = PROVIDERS.find((p) => p.id === setupProvider) || PROVIDERS[0]
  const setupProviderConfig = config.providers?.[setupProvider] || null

  // ─── Rendu ────────────────────────────────────────────────────────────
  if (!configLoaded) {
    return (
      <div className="error-explainer">
        <div className="ee-loading">Chargement de la configuration…</div>
      </div>
    )
  }

  const needsSetup = !config.configured || showKeyForm

  if (needsSetup) {
    return (
      <div className="error-explainer">
        <div className="ee-setup-scroll">
          <div className="ee-setup-card">
            <div className="ee-setup-title">
              <span className="ee-spark"><Icon name="sparkle" size={14} strokeWidth={1.5} /></span>{' '}
              {config.configured
                ? 'Modifier la configuration IA'
                : 'Configurez votre assistant d’erreurs'}
            </div>
            <p className="ee-setup-text muted">
              Explication automatique des erreurs du terminal. Votre clé reste stockée localement et
              chiffrée ; les secrets détectés dans les sorties sont masqués avant l’envoi.
            </p>

            <div className="ee-provider-tabs" role="tablist" aria-label="Fournisseur IA">
              {PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={setupProvider === p.id}
                  className={`ee-provider-tab ${setupProvider === p.id ? 'active' : ''}`}
                  onClick={() => {
                    setSetupProvider(p.id)
                    setKeyDraft('')
                    setKeyStatus(null)
                    setShowKey(false)
                    setOllamaModels([])
                    setOllamaUrlDraft(config.providers?.ollama?.baseUrl || 'http://localhost:11434')
                    setOllamaModelDraft(config.providers?.ollama?.model || FALLBACK_MODELS.ollama)
                  }}
                  disabled={keyBusy}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {setupInfo.cloud ? (
              <>
                <div className="ee-field-row">
                  <label className="ee-label" htmlFor="ee-key-input">
                    Clé API {PROVIDER_LABEL[setupProvider]}
                    {setupProviderConfig?.configured && setupProviderConfig?.maskedKey ? (
                      <span className="ee-current-key"> — actuelle : {setupProviderConfig.maskedKey}</span>
                    ) : null}
                  </label>
                  <button
                    type="button"
                    className="ee-link-btn"
                    onClick={() => openExternal(setupInfo.docsUrl)}
                  >
                    Obtenir une clé sur {setupInfo.docsUrl.replace(/^https?:\/\//, '')}
                    <Icon name="openExternal" size={11} strokeWidth={1.5} />
                  </button>
                </div>

                <div className="ee-key-input-wrap">
                  <input
                    id="ee-key-input"
                    className="ee-input"
                    type={showKey ? 'text' : 'password'}
                    value={keyDraft}
                    onChange={(event) => setKeyDraft(event.target.value)}
                    placeholder={setupInfo.keyPlaceholder || 'Clé API'}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    disabled={keyBusy}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !keyBusy) handleSaveProvider()
                    }}
                  />
                  <button
                    type="button"
                    className="ee-input-toggle"
                    onClick={() => setShowKey((value) => !value)}
                    title={showKey ? 'Masquer la clé' : 'Afficher la clé'}
                  >
                    {showKey ? 'Masquer' : 'Afficher'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="ee-setup-text muted ee-ollama-note">
                  Ollama doit être démarré sur votre machine (<code>ollama serve</code>). Aucune clé API
                  n’est requise : tout reste en local.
                </p>
                <div className="ee-ollama-fields">
                  <div className="ee-ollama-field">
                    <label className="ee-label" htmlFor="ee-ollama-url">Adresse d’Ollama</label>
                    <input
                      id="ee-ollama-url"
                      className="ee-input ee-input-boxed"
                      type="text"
                      value={ollamaUrlDraft}
                      onChange={(e) => setOllamaUrlDraft(e.target.value)}
                      placeholder="http://localhost:11434"
                      spellCheck={false}
                      disabled={keyBusy}
                    />
                  </div>
                  <div className="ee-ollama-field">
                    <label className="ee-label" htmlFor="ee-ollama-model">Modèle</label>
                    {ollamaModels.length > 0 ? (
                      <select
                        id="ee-ollama-model"
                        className="ee-input ee-input-boxed"
                        value={ollamaModelDraft}
                        onChange={(e) => setOllamaModelDraft(e.target.value)}
                        disabled={keyBusy}
                      >
                        {!ollamaModels.includes(ollamaModelDraft) && (
                          <option value={ollamaModelDraft}>{ollamaModelDraft}</option>
                        )}
                        {ollamaModels.map((m) => (
                          <option key={m} value={m}>{m}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id="ee-ollama-model"
                        className="ee-input ee-input-boxed"
                        type="text"
                        value={ollamaModelDraft}
                        onChange={(e) => setOllamaModelDraft(e.target.value)}
                        placeholder="llama3.2"
                        spellCheck={false}
                        disabled={keyBusy}
                      />
                    )}
                  </div>
                </div>
              </>
            )}

            <div className="ee-form-actions">
              <button
                type="button"
                className="ee-btn primary"
                onClick={handleSaveProvider}
                disabled={keyBusy || (setupInfo.cloud && !keyDraft.trim())}
              >
                {keyBusy ? 'Veuillez patienter…' : setupInfo.cloud ? 'Enregistrer la clé' : 'Enregistrer la configuration'}
              </button>
              <button
                type="button"
                className="ee-btn"
                onClick={handleTestDraft}
                disabled={keyBusy || (setupInfo.cloud && !keyDraft.trim())}
              >
                {setupInfo.cloud ? 'Tester la clé' : 'Tester la connexion'}
              </button>
              {config.configured && (
                <button
                  type="button"
                  className="ee-btn ghost"
                  onClick={closeKeyForm}
                  disabled={keyBusy}
                >
                  Annuler
                </button>
              )}
            </div>

            {keyStatus && (
              <div className={`ee-status ${keyStatus.type}`} role="status">
                {keyStatus.text}
              </div>
            )}

            {!config.configured && entries.length > 0 && (
              <div className="ee-pending-hint">
                {entries.length === 1
                  ? '1 erreur a été détectée dans le terminal.'
                  : `${entries.length} erreurs ont été détectées dans le terminal.`}{' '}
                Enregistrez votre configuration pour lancer leur explication automatique.
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="error-explainer">
      <div className="ee-toolbar">
        <div className="ee-toolbar-left">
          <span
            className={`ee-dot ${
              headerStatus && headerStatus.type === 'error' ? 'offline' : 'online'
            }`}
          />
          <select
            className="ee-provider-select"
            value={provider}
            onChange={handleProviderChange}
            title="Fournisseur IA utilisé pour expliquer les erreurs"
            aria-label="Fournisseur IA"
            disabled={headerBusy}
          >
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
          <span className="ee-conn" title="Clé API enregistrée localement">
            {provider === 'ollama' ? (
              <span className="ee-key-mask">{config.providers?.ollama?.baseUrl || 'local'}</span>
            ) : (
              <span className="ee-key-mask">{config.maskedKey || '••••'}</span>
            )}
          </span>
          <select
            className="ee-model-select"
            value={config.model}
            onChange={handleModelChange}
            title="Modèle utilisé pour expliquer les erreurs"
            aria-label="Modèle IA"
          >
            {modelOptions.map((model) => (
              <option key={model.id} value={model.id}>
                {model.label}
              </option>
            ))}
          </select>
          <select
            className="ee-lang-select"
            value={config.language || 'fr'}
            onChange={handleLanguageChange}
            title="Langue des explications"
            aria-label="Langue des explications"
          >
            {LANGUAGES.map((lang) => (
              <option key={lang.id} value={lang.id} title={lang.title}>{lang.label}</option>
            ))}
          </select>
          <label
            className="ee-auto-toggle"
            title="Expliquer automatiquement les nouvelles erreurs du terminal"
          >
            <input
              type="checkbox"
              checked={config.autoExplain}
              onChange={(event) => handleAutoExplainChange(event.target.checked)}
            />
            <span>Analyse auto</span>
          </label>
        </div>

        <div className="ee-toolbar-right">
          {headerStatus && (
            <span
              className={`ee-status-inline ${headerStatus.type}`}
              title={headerStatus.text}
            >
              {headerStatus.text}
            </span>
          )}
          <button
            type="button"
            className="ee-btn small"
            onClick={handleTestStoredProvider}
            disabled={headerBusy}
            title="Vérifier la configuration et récupérer les modèles disponibles"
          >
            {headerBusy ? 'Test…' : 'Tester'}
          </button>
          <button
            type="button"
            className="ee-btn small"
            onClick={() => openKeyForm(provider)}
            disabled={headerBusy}
          >
            {provider === 'ollama' ? 'Configurer' : 'Changer la clé'}
          </button>
          {provider !== 'ollama' && (
            <button
              type="button"
              className="ee-btn small danger"
              onClick={handleClearKey}
              disabled={headerBusy}
            >
              Effacer la clé
            </button>
          )}
          <button
            type="button"
            className="ee-btn small"
            onClick={handleClearEntries}
            disabled={entries.length === 0}
          >
            Effacer les erreurs
          </button>
        </div>
      </div>

      {!config.autoExplain && (
        <div className="ee-notice">
          L’analyse automatique est désactivée : cliquez sur « Expliquer » sur une erreur pour
          l’envoyer à {PROVIDER_LABEL[provider] || provider}.
        </div>
      )}

      {entries.length > 0 && (
        <div className="ee-list-bar">
          <span className="ee-list-count">
            {unresolvedCount === 0
              ? 'Toutes les erreurs sont résolues'
              : `${unresolvedCount} erreur${unresolvedCount > 1 ? 's' : ''} à traiter`}
            {entries.length > unresolvedCount ? ` · ${entries.length - unresolvedCount} résolue${entries.length - unresolvedCount > 1 ? 's' : ''}` : ''}
          </span>
          {terminalFilters.length > 1 && (
            <label className="ee-filter">
              <span>Terminal</span>
              <select
                value={terminalFilter}
                onChange={(e) => setTerminalFilter(e.target.value)}
                aria-label="Filtrer par terminal"
              >
                <option value="all">Tous</option>
                {terminalFilters.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

      <div className="ee-list">
        {visibleEntries.length === 0 ? (
          <div className="ee-empty">
            <div className="ee-empty-icon"><Icon name="sparkle" size={22} strokeWidth={1.3} /></div>
            <div className="ee-empty-title">Aucune erreur détectée pour le moment</div>
            <p>
              Les erreurs qui apparaissent dans vos terminaux (Node.js, Python, PowerShell,
              build, tests, npm, git…) sont capturées automatiquement puis traduites et
              expliquées par {PROVIDER_LABEL[provider] || provider}.
            </p>
          </div>
        ) : (
          visibleEntries.map((entry) => (
            <div
              key={entry.id}
              className={`ee-card status-${entry.status} ${entry.resolved ? 'resolved' : ''}`}
            >
              <div className="ee-card-head">
                <div className="ee-card-meta">
                  <span className="ee-card-icon">
                    <Icon name={entry.resolved ? 'check' : 'warning'} size={13} strokeWidth={1.6} />
                  </span>
                  <span className="ee-card-time">{formatTime(entry.time)}</span>
                  <span className="ee-card-term" title={`Terminal : ${entry.terminalLabel}`}>
                    {entry.terminalLabel}
                  </span>
                  <span className={`ee-card-badge ${entry.resolved ? 'resolved' : entry.status}`}>
                    {statusBadge(entry)}
                  </span>
                </div>
                <div className="ee-card-actions">
                  {entry.status === 'pending' && (
                    <button
                      type="button"
                      className="ee-btn small primary"
                      onClick={() => explainEntry(entry)}
                      disabled={!config.configured}
                    >
                      {config.configured ? 'Expliquer' : 'Clé requise'}
                    </button>
                  )}
                  {entry.status === 'error' && (
                    <button
                      type="button"
                      className="ee-btn small"
                      onClick={() => explainEntry(entry)}
                      disabled={!config.configured}
                    >
                      Réessayer
                    </button>
                  )}
                  {entry.status === 'done' && entry.explanation && (
                    <>
                      <button
                        type="button"
                        className="ee-btn small accent"
                        onClick={() => handleFixWithSkjCode(entry)}
                        title="Envoyer l'erreur et l'analyse à SKJ Code pour corriger le projet"
                      >
                        Corriger avec SKJ Code
                      </button>
                      <button
                        type="button"
                        className="ee-btn small"
                        onClick={() => handleCopyEntry(entry)}
                        title="Copier l’explication"
                      >
                        {copiedId === entry.id ? 'Copié' : 'Copier'}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className={`ee-icon-btn ee-resolve-btn ${entry.resolved ? 'active' : ''}`}
                    onClick={() => toggleResolved(entry.id)}
                    title={entry.resolved ? 'Marquer comme non résolue' : 'Marquer comme résolue'}
                    aria-label={entry.resolved ? 'Marquer comme non résolue' : 'Marquer comme résolue'}
                  >
                    <Icon name="check" size={13} strokeWidth={1.8} />
                  </button>
                  <button
                    type="button"
                    className="ee-icon-btn"
                    onClick={() => handleRemoveEntry(entry.id)}
                    title="Supprimer cette erreur"
                    aria-label="Supprimer cette erreur"
                  >
                    <Icon name="close" size={12} strokeWidth={1.6} />
                  </button>
                </div>
              </div>

              <div className="ee-card-body">
                <div className="ee-raw" title="Sortie brute détectée dans le terminal">
                  <pre>{entry.errorText}</pre>
                </div>
                <div className="ee-analysis">
                  {entry.status === 'pending' && (
                    <div className="ee-analysis-pending">
                      {!config.configured
                        ? 'Configurez votre fournisseur IA pour expliquer cette erreur.'
                        : config.autoExplain
                        ? 'En attente d’analyse…'
                        : 'Analyse automatique désactivée. Cliquez sur « Expliquer » pour lancer l’analyse.'}
                    </div>
                  )}
                  {entry.status === 'loading' && (
                    <div className="ee-analysis-loading">
                      <span className="ee-spinner" /> {PROVIDER_LABEL[provider] || provider} analyse l’erreur…
                    </div>
                  )}
                  {entry.status === 'error' && (
                    <div className="ee-analysis-error">
                      <div className="ee-error-title">
                        Impossible d’obtenir l’explication
                      </div>
                      <div className="ee-error-text">
                        {entry.error || 'Erreur inconnue.'}
                      </div>
                    </div>
                  )}
                  {entry.status === 'done' && (
                    <>
                      {entry.hasSummary && entry.summary && (
                        <div className="ee-summary">
                          <span className="ee-summary-label">En bref</span>
                          <span>{entry.summary}</span>
                        </div>
                      )}
                      {entry.hasSummary && entry.details && (
                        <button
                          type="button"
                          className="ee-details-toggle"
                          onClick={() => toggleDetails(entry.id)}
                          aria-expanded={!!entry.detailsOpen}
                        >
                          <Icon name={entry.detailsOpen ? 'chevronDown' : 'chevronRight'} size={12} strokeWidth={1.7} />
                          {entry.detailsOpen ? 'Masquer les détails' : 'Afficher les détails'}
                        </button>
                      )}
                      {(!entry.hasSummary || entry.detailsOpen) && (
                        <div className="ee-markdown">
                          <ReactMarkdown components={MARKDOWN_COMPONENTS}>
                            {entry.hasSummary ? entry.details : entry.explanation}
                          </ReactMarkdown>
                        </div>
                      )}
                      <div className="ee-model-used">
                        Analysé par {entry.modelUsed || config.model}
                        {entry.providerUsed ? ` · ${PROVIDER_LABEL[entry.providerUsed] || entry.providerUsed}` : ''}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
