/**
 * errorDetection.js
 * Détection des erreurs dans la sortie brute des terminaux (PTY).
 *
 * Le flux PTY contient des séquences ANSI, des retours chariot (barres de
 * progression), des morceaux de lignes... Ce module nettoie la sortie,
 * repère les lignes qui ressemblent à des erreurs et regroupe chaque rafale
 * d'erreurs (message + pile d'appels / détails) en un seul bloc envoyé à Groq.
 */

const DEFAULT_OPTIONS = {
  debounceMs: 1400,
  maxContextLines: 6,
  maxBurstLines: 80,
  maxChars: 6000,
  dedupeWindowMs: 45000,
}

// ─── Nettoyage ANSI / contrôle ──────────────────────────────────────────
export function stripAnsi(input) {
  if (!input) return ''
  return String(input)
    // OSC: ESC ] ... BEL ou ESC \
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')
    // DCS / PM / APC
    .replace(/\u001b[P^_][\s\S]*?(?:\u001b\\|$)/g, '')
    // CSI: ESC [ ... lettre finale
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    // Sélecteur de jeu de caractères: ESC ( B
    .replace(/\u001b[()][0-9A-Za-z]/g, '')
    // Autres séquences ESC à 2 caractères
    .replace(/\u001b[@-Z\\-_]/g, '')
    // Caractères de contrôle (on garde \t, \n, \r)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
}

/**
 * Nettoie une ligne brute : retire les séquences ANSI et, si la ligne utilise
 * des retours chariot (barre de progression, réécriture), ne garde que le
 * dernier segment visible non vide.
 */
export function cleanTerminalLine(rawLine) {
  const text = stripAnsi(String(rawLine ?? ''))
  const segments = text.split(/\r+/).map((segment) => segment.replace(/[ \t]+$/g, ''))
  for (let i = segments.length - 1; i >= 0; i--) {
    if (segments[i].trim()) return segments[i]
  }
  return ''
}

// ─── Motifs d'erreur ────────────────────────────────────────────────────
// Motifs "forts" : très peu de faux positifs.
const STRONG_PATTERNS = [
  // JavaScript / Node.js
  /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|EvalError|URIError|AggregateError|AssertionError)\b\s*:/,
  /^\s*(?:Uncaught|UnhandledPromiseRejection|Unhandled 'error' event|Unhandled error event|Error)\b[^\n]*:/,
  /\b(?:Cannot find module|MODULE_NOT_FOUND|ERR_MODULE_NOT_FOUND|ERR_REQUIRE_ESM|ERR_INVALID_ARG_TYPE|ERR_INVALID_ARG_VALUE|ERR_DLOPEN_FAILED|ERR_UNHANDLED_REJECTION)\b/,
  /\b(?:ENOENT|EACCES|EPERM|ECONNREFUSED|ECONNRESET|EADDRINUSE|ETIMEDOUT|ENOTFOUND|EISDIR|ENOTDIR|EMFILE|ENOSPC)\b/,
  /^\s*at\s+.+?(?:\(.*:\d+:\d+\)|:\d+:\d+)\s*$/,
  // Python / Java / .NET / Ruby / PHP
  /^\s*Traceback \(most recent call last\):/,
  /^\s*(?:[A-Za-z_][\w.]*(?:Error|Exception|Exit))\s*:\s+\S/,
  /^\s*Exception in thread\b/,
  /^\s*Caused by:\s+\S/,
  /^\s*(?:System\.)?[A-Za-z_][\w.]*Exception\s*:/,
  /^\s*fatal:\s+\S/i,
  // Compilateurs / outils de build
  /^\s*error\s*(?:\[[^\]]+\]|\([^)]*\))?\s*:\s*\S/i,
  /^\s*error\s+[A-Z]{1,4}\d{2,5}\s*:/,
  /^\s*error\s*\[E\d+\]\s*:/i,
  /\berror TS\d+\s*:/,
  /^\s*\[(?:ERROR|FATAL|ERREUR)\]/i,
  /^\s*ERROR\s+in\s+\S/,
  /^\s*error during (?:build|dev|start|render|transform)\b/i,
  /^\s*(?:Échec|Echec|Erreur|Erreurs)\b/,
  /\b(?:Build|Compilation|Compile|Bundle|Deploy|Installation)\s+(?:failed|error|failure)\b/i,
  /^\s*FAIL(?:ED|URE)?\b/i,
  /^\s*FAILURE:/,
  /undefined reference to\b/,
  /\bld returned \d+ exit status\b/,
  /^\s*make(?:\[\d+\])?: \*\*\*.*\bError\b/,
  // npm / yarn / pnpm
  /^\s*npm (?:ERR!|error)\b/i,
  /^\s*(?:yarn|pnpm)\b.*\bERR[_!]?\b/i,
  /^\s*ERR[_!]P?!/,
  // Outils CLI divers
  /^\s*panic:\s+\S/,
  /^Error response from daemon\b/i,
  /^error during connect\b/i,
  /^curl:\s*\(\d+\)/i,
  /^ssh:.*(?:Connection refused|Could not resolve|Permission denied)/i,
  /^\s*(?:Segmentation fault|core dumped|Bus error|Aborted \(core dumped\))(?=\s|$|[.,;:!?])/i,
  // Windows / PowerShell / cmd (EN + FR)
  /n'est pas reconnu(?: en tant que commande| comme nom de cmdlet| comme nom d'application)/i,
  /is not recognized as an internal or external command/i,
  /\b(?:Le terme|The term)\s+['"`]?.+['"`]?\s+(?:n'est pas reconnu|is not recognized)/i,
  /^\s*(?:CategoryInfo|FullyQualifiedErrorId)\s*:\s*/,
  /^\s*(?:Get|Set|New|Remove|Start|Stop|Add|Test|Invoke|Out|Write|Select|Where|ForEach|Copy|Move|Rename|Clear|Install|Update|Import|Export|Join|Split|ConvertTo|ConvertFrom|Measure|Compare|Resolve|Restart|Wait|Format|Sort|Group|Tee)-[A-Za-z]+\s*:\s*\S/,
  /^\s*(?:Au caractère|At line):\s*/i,
  /^\s*Impossible de (?:trouver|charger|démarrer|accéder|supprimer|créer|ouvrir|résoudre|joindre)\b/i,
  /^\s*(?:Accès refusé|Access is denied|Permission denied|No such file or directory|Command not found|command not found)(?=\s|$|[.,;:!?])/i,
  /^\s*(?:bash|sh|zsh):\s*(?:.*:\s*)?(?:command not found|No such file or directory|Permission denied)/i,
  /^\s*Unhandled (?:exception|Exception)\b/,
  /Process exited with (?:code|status) [1-9]\d*/i,
  /\bEXIT_CODE_[1-9]\d*\b/,
  // Marqueurs d'échec explicites en début de ligne
  /^\s*(?:ERREUR|Error|ERROR|Échec|Echec|ECHEC|Failed|FAILED|Exception)\b\s*[:\-–]/,
  /^\s*Échec\b/i,
]

// Motif "faible" : mot générique d'erreur, avec exclusions pour éviter les
// noms de fichiers/identifiants (error.ts, ErrorBoundary, error-handler...).
const WEAK_PATTERN =
  /(?<![A-Za-z0-9_/\\-])(?:errors?|erreurs?|exceptions?|failures?|failed|fatal|panic|échecs?|échoué|echec|échec)(?![A-Za-z0-9_/\\-])(?!\.[A-Za-z0-9])/i

// Lignes qui indiquent explicitement l'absence d'erreur.
const BENIGN_PATTERNS = [
  /\b(?:0|aucune?|no|zero|sans|without)\s+(?:errors?|erreurs?|failures?|échecs?|exceptions?)\b/i,
  /\b(?:errors?|erreurs?|failures?|échecs?)\s*[:=]\s*0\b/i,
  /,\s*0\s+(?:failed|errors?|erreurs?)\b/i,
  /^\s*(?:\/\/|\/\*|<!--)/,
]

// Ligne d'invite de commande avec la commande tapée (écho du shell).
const PROMPT_ECHO_PATTERN =
  /^\s*(?:PS(?:\s+[^>]*)?>|[A-Za-z]:\\[^>]*>|[\w.-]+@[\w.-]+[^$#]*[$#]|\$|>|❯|➜)\s+\S/

// Bruit de démarrage des shells : inutile de l'envoyer à Groq comme contexte.
const CONTEXT_NOISE_PATTERNS = [
  /^\s*(?:Windows PowerShell|PowerShell \d|Copyright \(C\)|Install the latest PowerShell|Installez la dernière version de PowerShell)/i,
  /^\s*(?:Microsoft Windows \[Version|\(c\) Microsoft Corporation)/i,
]

// Invite de commande seule (sans commande tapée) : inutile comme contexte.
const BARE_PROMPT_PATTERN =
  /^\s*(?:PS(?:\s+[^>]*)?>|[A-Za-z]:\\[^>]*>|[\w.-]+@[\w.-]+[^$#]*[$#]|\$|>|❯|➜)\s*$/

export function isContextNoise(line) {
  const text = String(line || '')
  if (CONTEXT_NOISE_PATTERNS.some((pattern) => pattern.test(text))) return true
  if (BARE_PROMPT_PATTERN.test(text)) return true
  return false
}

/**
 * Sélectionne les lignes de contexte précédant une erreur : on repart de la
 * dernière invite de commande (pour montrer la commande fautive) et on retire
 * le bruit de démarrage du shell.
 */
export function pickContextLines(rolling, maxLines) {
  const lines = Array.isArray(rolling) ? rolling.slice() : []
  let start = 0
  for (let i = lines.length - 1; i >= 0; i--) {
    if (PROMPT_ECHO_PATTERN.test(lines[i].trim())) {
      start = i
      break
    }
  }
  const context = lines
    .slice(start)
    .filter((line) => !isContextNoise(line) && line.trim())
  return maxLines > 0 ? context.slice(-maxLines) : []
}

export function isErrorLine(line) {
  const text = String(line || '').trim()
  if (!text) return false
  for (const pattern of STRONG_PATTERNS) {
    if (pattern.test(text)) return true
  }
  for (const pattern of BENIGN_PATTERNS) {
    if (pattern.test(text)) return false
  }
  if (PROMPT_ECHO_PATTERN.test(text)) return false
  return WEAK_PATTERN.test(text)
}

/**
 * Signature normalisée d'un bloc d'erreur pour éviter les doublons
 * (les nombres sont neutralisés : horodatages, numéros de ligne, ports...).
 */
export function makeSignature(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Lignes normalisées d'un bloc d'erreur (pour repérer un redessin partiel du
 * terminal, par exemple après un redimensionnement : la pile d'appels peut
 * être réémise sans l'en-tête ou avec des cadres tronqués).
 */
export function makeSignatureLines(text) {
  return String(text || '')
    .split('\n')
    .map((line) =>
      line
        .toLowerCase()
        .replace(/\d+/g, '#')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean)
}

function isPartialRedrawDuplicate(newLines, recentLines) {
  if (!newLines.length || !recentLines.length) return false
  const smaller = newLines.length <= recentLines.length ? newLines : recentLines
  if (smaller.length < 3) return false
  const recentSet = new Set(recentLines)
  const newSet = new Set(newLines)
  const otherSet = smaller === newLines ? recentSet : newSet
  let matched = 0
  let substantial = 0
  for (const line of new Set(smaller)) {
    if (otherSet.has(line)) {
      matched += 1
      if (line.length >= 12) substantial += 1
    }
  }
  const ratio = matched / new Set(smaller).size
  return substantial >= 3 && ratio >= 0.7
}

// ─── Surveillance par terminal ──────────────────────────────────────────
export class TerminalErrorWatcher {
  constructor(options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options }
    this.onError = typeof options.onError === 'function' ? options.onError : () => {}
    this.terminals = new Map()
    this.recent = new Map()
  }

  _state(id) {
    let state = this.terminals.get(id)
    if (!state) {
      state = {
        rawRemainder: '',
        rolling: [],
        burst: [],
        burstEndsAt: 0,
        timer: null,
        lastEmitAt: 0,
      }
      this.terminals.set(id, state)
    }
    return state
  }

  /**
   * Alimente le watcher avec un morceau de sortie PTY brut.
   */
  feed(id, chunk) {
    if (!id || !chunk) return
    const state = this._state(id)
    const raw = state.rawRemainder + String(chunk)
    const parts = raw.split(/\n/)
    state.rawRemainder = parts.pop() ?? ''
    // Sortie interminable sans retour à la ligne (spinner, progression...).
    if (state.rawRemainder.length > 8192) {
      state.rawRemainder = state.rawRemainder.slice(-4096)
    }
    for (const rawLine of parts) {
      this._handleLine(id, state, rawLine)
    }
  }

  _handleLine(id, state, rawLine) {
    const line = cleanTerminalLine(rawLine)
    if (!line.trim()) return

    const errorLine = isErrorLine(line)
    const inBurst = state.burst.length > 0

    if (inBurst) {
      state.burst.push(line)
      if (state.burst.length > this.options.maxBurstLines) {
        state.burst.shift()
      }
    }

    if (errorLine) {
      if (!inBurst) {
        state.burst = pickContextLines(state.rolling, this.options.maxContextLines)
        state.burst.push(line)
        if (state.burst.length > this.options.maxBurstLines) {
          state.burst = state.burst.slice(-this.options.maxBurstLines)
        }
      }
      state.burstEndsAt = Date.now() + this.options.debounceMs
      this._scheduleFlush(id, state)
    }

    if (!inBurst) {
      if (!isContextNoise(line)) {
        state.rolling.push(line)
        if (state.rolling.length > 20) state.rolling.shift()
      }
    }
  }

  _scheduleFlush(id, state) {
    if (state.timer) clearTimeout(state.timer)
    const delay = Math.max(0, state.burstEndsAt - Date.now())
    state.timer = setTimeout(() => {
      state.timer = null
      this._flush(id)
    }, delay)
  }

  _flush(id) {
    const state = this.terminals.get(id)
    if (!state) return
    if (state.timer) {
      clearTimeout(state.timer)
      state.timer = null
    }
    const lines = state.burst.slice()
    state.burst = []
    if (lines.length === 0) return

    while (lines.length && !lines[0].trim()) lines.shift()
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
    if (lines.length === 0) return

    let text = lines.join('\n')
    if (text.length > this.options.maxChars) {
      text =
        text.slice(0, this.options.maxChars).replace(/\s+$/, '') +
        '\n… (sortie tronquée)'
    }

    // Ne pas réinjecter les lignes de l'erreur précédente dans le contexte
    // de la prochaine rafale (sinon un doublon ne serait jamais reconnu).
    state.rolling = []

    const now = Date.now()
    const signature = makeSignature(text)
    const signatureLines = makeSignatureLines(text)
    if (this._isDuplicate(signature, signatureLines, now)) return
    this.recent.set(signature, { at: now, lines: signatureLines })
    this._pruneRecent(now)
    state.lastEmitAt = now

    try {
      this.onError({ terminalId: id, text, signature, detectedAt: now })
    } catch (err) {
      console.error('[TerminalErrorWatcher] onError callback failed:', err)
    }
  }

  _isDuplicate(signature, signatureLines, now) {
    for (const [recentSignature, info] of this.recent) {
      const timestamp = info && typeof info === 'object' ? info.at : info
      if (now - timestamp > this.options.dedupeWindowMs) continue
      if (recentSignature === signature) return true
      // Un doublon peut être plus court (sans la pile d'appels) ou plus long
      // (avec des lignes de contexte supplémentaires) que l'erreur d'origine.
      if (signature.length >= 24 && recentSignature.includes(signature)) return true
      if (recentSignature.length >= 24 && signature.includes(recentSignature)) return true
      // Redessin partiel du terminal (mêmes lignes réémises, en-tête ou cadre
      // de pile d'appels tronqué).
      if (info && Array.isArray(info.lines) && isPartialRedrawDuplicate(signatureLines, info.lines)) {
        return true
      }
    }
    return false
  }

  _pruneRecent(now) {
    if (this.recent.size <= 80) return
    for (const [signature, info] of this.recent) {
      const timestamp = info && typeof info === 'object' ? info.at : info
      if (now - timestamp > this.options.dedupeWindowMs) {
        this.recent.delete(signature)
      }
    }
  }

  /**
   * Force le traitement d'une éventuelle rafale en cours (utile aux tests).
   */
  flush(id) {
    this._flush(id)
  }

  /**
   * Réinitialise les tampons et l'historique de déduplication.
   */
  clear() {
    for (const state of this.terminals.values()) {
      if (state.timer) clearTimeout(state.timer)
    }
    this.terminals.clear()
    this.recent.clear()
  }

  dispose() {
    this.clear()
    this.onError = () => {}
  }
}
