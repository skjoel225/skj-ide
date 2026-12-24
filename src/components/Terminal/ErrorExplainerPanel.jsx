import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { terminalService } from '../../services/terminalService'
import { TerminalErrorWatcher } from './errorDetection'
import Icon from '../common/Icon'
import './ErrorExplainerPanel.css'

const MAX_ENTRIES = 20
const FALLBACK_MODEL = 'openai/gpt-oss-120b'

const RECOMMENDED_MODELS = [
  { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B — recommandé (précis)' },
  { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B — rapide' },
  { id: 'qwen/qwen3.8-27b', label: 'Qwen 3.8 27B' },
]

const UNUSABLE_MODEL_PATTERN = /whisper|tts|orpheus|prompt-guard|safeguard|playai|guard/i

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
  return /Impossible de joindre l'API Groq|n'a pas répondu à temps|network|fetch failed|timeout/i.test(
    String(message || '')
  )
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

export default function ErrorExplainerPanel({ projectRoot, terminals = [], onEntryCountChange }) {
  // ─── Configuration Groq ───────────────────────────────────────────────
  const [config, setConfig] = useState({
    configured: false,
    maskedKey: '',
    model: FALLBACK_MODEL,
    autoExplain: true,
  })
  const [configLoaded, setConfigLoaded] = useState(false)
  const configRef = useRef(config)
  const applyConfig = useCallback((next) => {
    if (!next) return
    configRef.current = next
    setConfig(next)
  }, [])

  // ─── Formulaire de clé ────────────────────────────────────────────────
  const [showKeyForm, setShowKeyForm] = useState(false)
  const [keyDraft, setKeyDraft] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [keyBusy, setKeyBusy] = useState(false)
  const [keyStatus, setKeyStatus] = useState(null)
  const [headerStatus, setHeaderStatus] = useState(null)
  const [headerBusy, setHeaderBusy] = useState(false)
  const [availableModels, setAvailableModels] = useState([])

  // ─── Erreurs détectées / explications ─────────────────────────────────
  const [entries, setEntries] = useState([])
  const entriesRef = useRef(entries)
  const [queueTick, setQueueTick] = useState(0)
  const queueBusyRef = useRef(false)
  const loadingIdsRef = useRef(new Set())
  const entryCounterRef = useRef(0)
  const [copiedId, setCopiedId] = useState(null)
  const copiedTimerRef = useRef(null)

  // ─── Refs pour le watcher (évite les fermetures obsolètes) ────────────
  const terminalIdsRef = useRef(new Set(terminals.map((t) => t.id)))
  const terminalLabelsRef = useRef(new Map(terminals.map((t) => [t.id, t.label || t.id])))
  const projectRootRef = useRef(projectRoot)
  const watcherRef = useRef(null)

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
        error: '',
        modelUsed: '',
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

  // ─── Badge de l'onglet ────────────────────────────────────────────────
  useEffect(() => {
    if (typeof onEntryCountChange === 'function') {
      onEntryCountChange(entries.length)
    }
  }, [entries.length, onEntryCountChange])

  // ─── Envoi d'une erreur à Groq ────────────────────────────────────────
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
              ? { ...e, status: 'error', error: "L'API Groq n'est pas disponible dans cet environnement." }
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
          setEntriesSafe((prev) =>
            prev.map((e) =>
              e.id === entryId
                ? {
                    ...e,
                    status: 'done',
                    explanation,
                    error: '',
                    modelUsed: result.model || configRef.current.model || '',
                  }
                : e
            )
          )
        } else {
          const message =
            (result && result.error) || "L'appel à Groq a échoué."
          setEntriesSafe((prev) =>
            prev.map((e) =>
              e.id === entryId ? { ...e, status: 'error', error: message } : e
            )
          )
        }
      } catch (err) {
        const message =
          (err && err.message) || 'Impossible de contacter Groq. Réessayez.'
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
  // une dès qu'une clé Groq est configurée et que l'analyse auto est active.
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
  const handleSaveKey = async () => {
    const key = normalizeKey(keyDraft)
    if (!key) {
      setKeyStatus({ type: 'error', text: 'Veuillez saisir votre clé API Groq.' })
      return
    }
    const api = getGroqApi()
    if (!api) {
      setKeyStatus({ type: 'error', text: "L'API Groq n'est pas disponible dans cet environnement." })
      return
    }
    setKeyBusy(true)
    setKeyStatus({ type: 'info', text: 'Vérification de la clé auprès de Groq…' })
    try {
      let test = null
      try {
        test = await api.testKey(key)
      } catch (err) {
        test = {
          ok: false,
          error: (err && err.message) || 'Vérification impossible.',
          networkIssue: true,
        }
      }

      if (test && !test.ok && !isNetworkIssue(test.error)) {
        // Clé manifestement refusée par Groq : on ne l'enregistre pas.
        setKeyStatus({
          type: 'error',
          text: (test && test.error) || 'Clé refusée par Groq.',
        })
        return
      }

      const saved = await api.saveKey(key)
      if (!saved || !saved.ok) {
        setKeyStatus({
          type: 'error',
          text: (saved && saved.error) || "Impossible d'enregistrer la clé.",
        })
        return
      }
      applyConfig(saved.config)

      if (test && test.ok) {
        setAvailableModels(test.models || [])
        setShowKeyForm(false)
        setKeyDraft('')
        setShowKey(false)
        setKeyStatus(null)
        setHeaderStatus({ type: 'success', text: 'Clé enregistrée et validée' })
      } else {
        // Serveur Groq injoignable : on garde la clé et on prévient l'utilisateur.
        setShowKeyForm(false)
        setKeyDraft('')
        setShowKey(false)
        setKeyStatus(null)
        setHeaderStatus({
          type: 'info',
          text: 'Clé enregistrée (vérification impossible hors ligne).',
        })
      }
    } catch (err) {
      setKeyStatus({
        type: 'error',
        text: (err && err.message) || "Impossible d'enregistrer la clé.",
      })
    } finally {
      setKeyBusy(false)
    }
  }

  const handleTestDraftKey = async () => {
    const key = normalizeKey(keyDraft)
    if (!key) {
      setKeyStatus({ type: 'error', text: 'Saisissez d’abord votre clé API Groq.' })
      return
    }
    const api = getGroqApi()
    if (!api) return
    setKeyBusy(true)
    setKeyStatus({ type: 'info', text: 'Test de la clé auprès de Groq…' })
    try {
      const test = await api.testKey(key)
      if (test && test.ok) {
        setAvailableModels(test.models || [])
        setKeyStatus({ type: 'success', text: 'Clé API valide' })
      } else {
        setKeyStatus({
          type: 'error',
          text: (test && test.error) || 'Clé refusée par Groq.',
        })
      }
    } catch (err) {
      setKeyStatus({
        type: 'error',
        text: (err && err.message) || 'Test impossible.',
      })
    } finally {
      setKeyBusy(false)
    }
  }

  const handleTestStoredKey = async () => {
    const api = getGroqApi()
    if (!api) return
    setHeaderBusy(true)
    setHeaderStatus({ type: 'info', text: 'Test en cours…' })
    try {
      const test = await api.testKey()
      if (test && test.ok) {
        setAvailableModels(test.models || [])
        const count = (test.models || []).length
        setHeaderStatus({
          type: 'success',
          text: count > 0 ? `Clé valide (${count} modèles disponibles)` : 'Clé valide',
        })
      } else {
        setHeaderStatus({
          type: 'error',
          text: (test && test.error) || 'Clé refusée par Groq.',
        })
      }
    } catch (err) {
      setHeaderStatus({
        type: 'error',
        text: (err && err.message) || 'Test impossible.',
      })
    } finally {
      setHeaderBusy(false)
    }
  }

  const handleClearKey = async () => {
    const confirmed = window.confirm(
      'Effacer la clé API Groq enregistrée sur cet ordinateur ?\n\n' +
        'Les erreurs déjà expliquées restent affichées, mais l’analyse automatique ' +
        'sera désactivée jusqu’à la saisie d’une nouvelle clé.'
    )
    if (!confirmed) return
    const api = getGroqApi()
    if (!api) return
    setHeaderBusy(true)
    try {
      const result = await api.clearKey()
      if (result && result.ok && result.config) {
        applyConfig(result.config)
        setShowKeyForm(false)
        setKeyDraft('')
        setShowKey(false)
        setKeyStatus(null)
        setHeaderStatus(null)
        setAvailableModels([])
      } else {
        setHeaderStatus({
          type: 'error',
          text: (result && result.error) || "Impossible d'effacer la clé.",
        })
      }
    } catch (err) {
      setHeaderStatus({
        type: 'error',
        text: (err && err.message) || "Impossible d'effacer la clé.",
      })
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
      const result = await api.setModel(model)
      if (result && result.ok && result.config) {
        applyConfig(result.config)
      } else {
        applyConfig(previous)
        if (result && result.error) {
          setHeaderStatus({ type: 'error', text: result.error })
        }
      }
    } catch (err) {
      applyConfig(previous)
      setHeaderStatus({
        type: 'error',
        text: (err && err.message) || 'Impossible de changer de modèle.',
      })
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
        if (result && result.error) {
          setHeaderStatus({ type: 'error', text: result.error })
        }
      }
    } catch (err) {
      applyConfig(previous)
      setHeaderStatus({
        type: 'error',
        text: (err && err.message) || 'Impossible de modifier ce réglage.',
      })
    }
  }

  // ─── Actions sur les entrées ──────────────────────────────────────────
  const handleClearEntries = useCallback(() => {
    watcherRef.current?.clear()
    loadingIdsRef.current.clear()
    setCopiedId(null)
    setEntriesSafe([])
  }, [setEntriesSafe])

  const handleRemoveEntry = useCallback(
    (entryId) => {
      setCopiedId((current) => (current === entryId ? null : current))
      setEntriesSafe((prev) => prev.filter((e) => e.id !== entryId))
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

  const modelOptions = useMemo(() => {
    const options = new Map()
    for (const model of RECOMMENDED_MODELS) options.set(model.id, model.label)
    for (const id of availableModels) {
      if (!id || options.has(id) || UNUSABLE_MODEL_PATTERN.test(id)) continue
      options.set(id, id)
    }
    if (config.model && !options.has(config.model)) {
      options.set(config.model, config.model)
    }
    return Array.from(options, ([id, label]) => ({ id, label }))
  }, [availableModels, config.model])

  // ─── Rendu ────────────────────────────────────────────────────────────
  if (!configLoaded) {
    return (
      <div className="error-explainer">
        <div className="ee-loading">Chargement de la configuration Groq…</div>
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
                ? 'Modifier votre clé API Groq'
                : 'Configurez votre clé API Groq'}
            </div>
            <p className="ee-setup-text">
              Les erreurs du terminal sont traduites et expliquées en français par{' '}
              <strong>Groq</strong>.
            </p>
            <p className="ee-setup-text muted">
              Votre clé personnelle est stockée localement et chiffrée sur cet ordinateur.
            </p>

            <div className="ee-field-row">
              <label className="ee-label" htmlFor="ee-key-input">
                Clé API Groq
              </label>
              <button
                type="button"
                className="ee-link-btn"
                onClick={() => openExternal('https://console.groq.com/keys')}
              >
                Obtenir une clé sur console.groq.com/keys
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
                placeholder="gsk_..."
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                disabled={keyBusy}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !keyBusy) handleSaveKey()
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

            <div className="ee-form-actions">
              <button
                type="button"
                className="ee-btn primary"
                onClick={handleSaveKey}
                disabled={keyBusy || !keyDraft.trim()}
              >
                {keyBusy ? 'Veuillez patienter…' : 'Enregistrer la clé'}
              </button>
              <button
                type="button"
                className="ee-btn"
                onClick={handleTestDraftKey}
                disabled={keyBusy || !keyDraft.trim()}
              >
                Tester la clé
              </button>
              {config.configured && (
                <button
                  type="button"
                  className="ee-btn ghost"
                  onClick={() => {
                    setShowKeyForm(false)
                    setKeyDraft('')
                    setShowKey(false)
                    setKeyStatus(null)
                  }}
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
                Enregistrez votre clé pour lancer leur explication automatique.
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
          <span className="ee-conn" title="Clé API Groq enregistrée localement">
            Groq connecté <span className="ee-key-mask">{config.maskedKey}</span>
          </span>
          <select
            className="ee-model-select"
            value={config.model}
            onChange={handleModelChange}
            title="Modèle Groq utilisé pour expliquer les erreurs"
            aria-label="Modèle Groq"
          >
            {modelOptions.map((model) => (
              <option key={model.id} value={model.id}>
                {model.label}
              </option>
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
            onClick={handleTestStoredKey}
            disabled={headerBusy}
            title="Vérifier la clé et récupérer les modèles disponibles"
          >
            {headerBusy ? 'Test…' : 'Tester'}
          </button>
          <button
            type="button"
            className="ee-btn small"
            onClick={() => {
              setShowKeyForm(true)
              setShowKey(false)
              setKeyDraft('')
              setKeyStatus(null)
            }}
            disabled={headerBusy}
          >
            Changer la clé
          </button>
          <button
            type="button"
            className="ee-btn small danger"
            onClick={handleClearKey}
            disabled={headerBusy}
          >
            Effacer la clé
          </button>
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
          l’envoyer à Groq.
        </div>
      )}

      <div className="ee-list">
        {entries.length === 0 ? (
          <div className="ee-empty">
            <div className="ee-empty-icon"><Icon name="sparkle" size={22} strokeWidth={1.3} /></div>
            <div className="ee-empty-title">Aucune erreur détectée pour le moment</div>
            <p>
              Les erreurs qui apparaissent dans vos terminaux (Node.js, Python, PowerShell,
              build, tests, npm, git…) sont capturées automatiquement puis traduites et
              expliquées en français par Groq.
            </p>
          </div>
        ) : (
          entries.map((entry) => (
            <div key={entry.id} className={`ee-card status-${entry.status}`}>
              <div className="ee-card-head">
                <div className="ee-card-meta">
                  <span className="ee-card-icon"><Icon name="warning" size={13} strokeWidth={1.6} /></span>
                  <span className="ee-card-time">{formatTime(entry.time)}</span>
                  <span className="ee-card-term" title={`Terminal : ${entry.terminalLabel}`}>
                    {entry.terminalLabel}
                  </span>
                  <span className={`ee-card-badge ${entry.status}`}>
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
                      {config.configured ? 'Expliquer' : 'Clé Groq requise'}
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
                    <button
                      type="button"
                      className="ee-btn small"
                      onClick={() => handleCopyEntry(entry)}
                      title="Copier l’explication"
                    >
                      {copiedId === entry.id ? 'Copié' : 'Copier'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="ee-icon-btn"
                    onClick={() => handleRemoveEntry(entry.id)}
                    title="Supprimer cette erreur"
                    aria-label="Supprimer cette erreur"
                  >
                    ×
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
                        ? 'Configurez votre clé API Groq pour expliquer cette erreur.'
                        : config.autoExplain
                        ? 'En attente d’analyse par Groq…'
                        : 'Analyse automatique désactivée. Cliquez sur « Expliquer » pour lancer l’analyse.'}
                    </div>
                  )}
                  {entry.status === 'loading' && (
                    <div className="ee-analysis-loading">
                      <span className="ee-spinner" /> Groq analyse l’erreur…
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
                      <div className="ee-markdown">
                        <ReactMarkdown components={MARKDOWN_COMPONENTS}>
                          {entry.explanation}
                        </ReactMarkdown>
                      </div>
                      {entry.modelUsed && (
                        <div className="ee-model-used">
                          Analysé par {entry.modelUsed}
                        </div>
                      )}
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
