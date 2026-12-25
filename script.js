(() => {
  const REPO = 'skjoel225/skj-ide'
  const FALLBACK = {
    version: '1.6.2',
    date: '2026-12-25T14:00:00.000Z',
    url: 'https://github.com/skjoel225/skj-ide/releases/download/v1.6.2/SKJ-IDE-Setup-1.6.2.exe',
    notes: `
      <ul>
        <li>Explorateur : un simple clic ouvre immédiatement un fichier, sans double-clic ni clics répétés.</li>
        <li>Correctif images : JPG, PNG, GIF, WebP, SVG, BMP, ICO et AVIF s’ouvrent dans un aperçu intégré avec zoom, ajustement et taille réelle.</li>
        <li>Les clics rapides ne créent plus de doublons d’onglets ; lecture des images asynchrone et plus fluide.</li>
        <li>Collaboration miroir : dossier, terminal, agent SKJ Code et images de l’hôte visibles en direct, pointeurs de tous les participants sur toute la fenêtre.</li>
      </ul>`,
  }

  const $ = (id) => document.getElementById(id)
  const downloadBtn = $('download-btn')
  const downloadBtnBottom = $('download-btn-bottom')
  const versionInfo = $('version-info')
  const releaseTitle = $('release-title')
  const releaseDate = $('release-date')
  const releaseNotes = $('release-notes')
  const releaseNotesLink = $('release-notes-link')
  const footerVersion = $('footer-version')

  function detectOS() {
    const ua = window.navigator.userAgent.toLowerCase()
    if (ua.includes('win')) return 'Windows'
    if (ua.includes('mac')) return 'MacOS'
    if (ua.includes('linux')) return 'Linux'
    return 'votre système'
  }

  function escapeHtml(text) {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  function inlineFormat(text) {
    return escapeHtml(text)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
  }

  // Rendu Markdown très léger des notes de version GitHub (titres, listes, gras, code).
  function renderMarkdown(markdown) {
    const lines = String(markdown || '').replace(/\r/g, '').split('\n')
    const html = []
    let inList = false
    const closeList = () => {
      if (inList) { html.push('</ul>'); inList = false }
    }
    for (const raw of lines) {
      const line = raw.trim()
      if (!line) { closeList(); continue }
      if (/^#{1,4}\s+/.test(line)) {
        closeList()
        html.push(`<h4>${inlineFormat(line.replace(/^#{1,4}\s+/, ''))}</h4>`)
      } else if (/^[-*]\s+/.test(line)) {
        if (!inList) { html.push('<ul>'); inList = true }
        html.push(`<li>${inlineFormat(line.replace(/^[-*]\s+/, ''))}</li>`)
      } else {
        closeList()
        html.push(`<p>${inlineFormat(line)}</p>`)
      }
    }
    closeList()
    return html.join('')
  }

  function formatDate(iso) {
    if (!iso) return ''
    try {
      return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
    } catch {
      return ''
    }
  }

  let currentDownloadUrl = FALLBACK.url
  let currentVersion = FALLBACK.version

  function applyRelease({ version, date, url, notesHtml, htmlUrl }) {
    currentVersion = version
    currentDownloadUrl = url
    const os = detectOS()
    downloadBtn.href = url
    downloadBtnBottom.href = url
    if (os === 'Windows') {
      versionInfo.textContent = `Version ${version} • Windows 10/11`
      downloadBtn.querySelector('.text').textContent = 'Télécharger pour Windows'
    } else {
      versionInfo.textContent = `Version ${version} • Vous semblez être sur ${os}, seul Windows est pris en charge pour le moment`
      downloadBtn.querySelector('.text').textContent = 'Télécharger pour Windows'
    }
    releaseTitle.textContent = `Dernière Release : v${version}`
    releaseDate.textContent = formatDate(date) || 'date inconnue'
    if (notesHtml) releaseNotes.innerHTML = notesHtml
    if (htmlUrl) releaseNotesLink.href = htmlUrl
    footerVersion.textContent = version
  }

  function applyFallback() {
    applyRelease({
      version: FALLBACK.version,
      date: FALLBACK.date,
      url: FALLBACK.url,
      notesHtml: FALLBACK.notes,
      htmlUrl: `https://github.com/${REPO}/releases/latest`,
    })
  }

  async function loadLatestRelease() {
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest?ts=${Date.now()}`, {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store',
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const release = await res.json()
      const tag = String(release.tag_name || '').trim()
      const version = tag.replace(/^v/i, '')
      const assets = Array.isArray(release.assets) ? release.assets : []
      const exe = assets.find((a) => /^SKJ[- ]?IDE[- ]?Setup[- ].*\.exe$/i.test(a.name)) || assets.find((a) => /\.exe$/i.test(a.name))
      if (!version || !exe || !exe.browser_download_url) throw new Error('Release sans installateur')
      applyRelease({
        version,
        date: release.published_at || release.created_at,
        url: exe.browser_download_url,
        notesHtml: release.body ? renderMarkdown(release.body) : null,
        htmlUrl: release.html_url || `https://github.com/${REPO}/releases/latest`,
      })
    } catch (err) {
      // Repli sur la dernière version connue si l'API GitHub est indisponible.
      console.warn('SKJ IDE: impossible de charger la dernière release, utilisation du lien de secours.', err)
      applyFallback()
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const y = $('year')
    if (y) y.textContent = String(new Date().getFullYear())
    applyFallback()
    loadLatestRelease()

    // Retour visuel au clic sur le bouton de téléchargement.
    ;[downloadBtn, downloadBtnBottom].forEach((btn) => {
      if (!btn) return
      btn.addEventListener('click', () => {
        const label = btn === downloadBtn ? btn.querySelector('.text') : btn
        if (!label) return
        const original = label.textContent
        label.textContent = 'Téléchargement en cours…'
        setTimeout(() => { label.textContent = original }, 3500)
      })
    })
  })
})()
