import React, { useState } from 'react'
import BrandMark from '../common/BrandMark'
import Icon from '../common/Icon'
import { TEMPLATES } from '../../services/templateService'
import './StartCenter.css'

function initials(name) {
  const clean = String(name || '?').replace(/[^A-Za-z0-9À-ÿ]/g, ' ').trim()
  const parts = clean.split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
}

function formatRecentDate(timestamp) {
  if (!timestamp) return ''
  try {
    return new Date(timestamp).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })
  } catch {
    return ''
  }
}

const SHORTCUTS = [
  { keys: ['Ctrl', 'Shift', 'P'], label: 'Palette de commandes' },
  { keys: ['Ctrl', 'P'], label: 'Ouvrir rapidement un fichier' },
  { keys: ['Ctrl', 'S'], label: 'Enregistrer' },
  { keys: ['Ctrl', '`'], label: 'Afficher / masquer le terminal' },
  { keys: ['Ctrl', 'J'], label: 'Afficher / masquer le panneau' },
]

export default function StartCenter({
  projectRoot,
  recentProjects = [],
  onNewFile,
  onOpenFile,
  onOpenFolder,
  onOpenRecent,
  onUseTemplate,
  onCloneRepo,
  onNewTerminal,
  onOpenWorkspaces,
}) {
  const [cloneOpen, setCloneOpen] = useState(false)
  const [cloneUrl, setCloneUrl] = useState('')
  const [cloneParent, setCloneParent] = useState('')
  const [cloneBusy, setCloneBusy] = useState(false)
  const [cloneError, setCloneError] = useState('')

  const openCloneDialog = () => {
    setCloneOpen(true)
    setCloneUrl('')
    setCloneError('')
    setCloneBusy(false)
  }

  const chooseCloneParent = async () => {
    try {
      const folder = await window.electronAPI?.dialog?.openFolder?.()
      if (folder) setCloneParent(folder)
    } catch {
      // Ignore.
    }
  }

  const submitClone = async () => {
    const url = cloneUrl.trim()
    if (!url) {
      setCloneError('Saisissez l’adresse du dépôt (https://… ou git@…).')
      return
    }
    if (!cloneParent) {
      setCloneError('Choisissez le dossier de destination.')
      return
    }
    if (typeof onCloneRepo !== 'function') return
    setCloneBusy(true)
    setCloneError('')
    try {
      const result = await onCloneRepo(url, cloneParent)
      if (result && result.ok) {
        setCloneOpen(false)
        setCloneUrl('')
        setCloneError('')
      } else {
        setCloneError((result && result.error) || 'Clonage impossible.')
      }
    } catch (err) {
      setCloneError((err && err.message) || 'Clonage impossible.')
    } finally {
      setCloneBusy(false)
    }
  }

  return (
    <div className="start-center">
      <div className="start-inner">
        <header className="start-header">
          <BrandMark size={38} className="start-logo" />
          <div>
            <h1>SKJ IDE</h1>
            <p>
              {projectRoot
                ? 'Choisissez un fichier dans l’Explorateur ou démarrez une nouvelle action.'
                : 'Ouvrez un dossier, créez un fichier ou clonez un dépôt pour commencer.'}
            </p>
          </div>
        </header>

        <div className="start-grid">
          <section className="start-card">
            <h2>Démarrer</h2>
            <div className="start-actions">
              <button type="button" className="start-action primary" onClick={onNewFile}>
                <Icon name="filePlus" size={15} strokeWidth={1.5} />
                <span>Nouveau fichier</span>
              </button>
              <button type="button" className="start-action" onClick={onOpenFile}>
                <Icon name="file" size={15} strokeWidth={1.5} />
                <span>Ouvrir un fichier…</span>
              </button>
              <button type="button" className="start-action" onClick={() => onOpenFolder?.()}>
                <Icon name="folderOpen" size={15} strokeWidth={1.5} />
                <span>Ouvrir un dossier…</span>
              </button>
              <button type="button" className="start-action" onClick={openCloneDialog}>
                <Icon name="gitBranch" size={15} strokeWidth={1.5} />
                <span>Cloner un dépôt Git…</span>
              </button>
              {typeof onNewTerminal === 'function' && (
                <button type="button" className="start-action" onClick={onNewTerminal}>
                  <Icon name="terminal" size={15} strokeWidth={1.5} />
                  <span>Nouveau terminal</span>
                </button>
              )}
              {typeof onOpenWorkspaces === 'function' && (
                <button type="button" className="start-action" onClick={onOpenWorkspaces}>
                  <Icon name="files" size={15} strokeWidth={1.5} />
                  <span>Espaces de travail…</span>
                </button>
              )}
            </div>
          </section>

          <section className="start-card">
            <h2>Modèles de démarrage</h2>
            <div className="start-templates">
              {TEMPLATES.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  className="start-template"
                  onClick={() => onUseTemplate?.(template.id)}
                  disabled={!projectRoot}
                  title={projectRoot ? `Créer les fichiers : ${template.description}` : 'Ouvrez d’abord un dossier de projet'}
                >
                  <span className="start-template-icon">
                    <Icon name="sparkle" size={14} strokeWidth={1.4} />
                  </span>
                  <span className="start-template-text">
                    <span className="start-template-name">{template.name}</span>
                    <span className="start-template-desc">{template.description}</span>
                  </span>
                </button>
              ))}
            </div>
            <p className="start-card-hint">
              {projectRoot
                ? 'Les fichiers existants ne sont jamais écrasés.'
                : 'Ouvrez un dossier pour utiliser un modèle.'}
            </p>
          </section>

          <section className="start-card start-recent">
            <h2>Projets récents</h2>
            {recentProjects.length === 0 ? (
              <div className="start-recent-empty">
                Aucun projet récent. Ouvrez un dossier pour le retrouver ici.
              </div>
            ) : (
              <div className="start-recent-list">
                {recentProjects.slice(0, 8).map((project) => (
                  <button
                    key={project.path}
                    type="button"
                    className={`recent-item ${projectRoot && project.path === projectRoot ? 'current' : ''}`}
                    onClick={() => onOpenRecent?.(project)}
                    title={project.path}
                  >
                    <span className="recent-thumb">{initials(project.name)}</span>
                    <span className="recent-info">
                      <span className="recent-name truncate">{project.name || project.path}</span>
                      <span className="recent-path truncate">{project.path}</span>
                    </span>
                    {project.at ? (
                      <span className="recent-date">{formatRecentDate(project.at)}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="start-shortcuts">
          {SHORTCUTS.map((shortcut, i) => (
            <div className="start-shortcut" key={i}>
              <span className="start-keys">
                {shortcut.keys.map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </span>
              <span>{shortcut.label}</span>
            </div>
          ))}
        </div>
      </div>

      {cloneOpen && (
        <div className="clone-overlay" onClick={() => { if (!cloneBusy) setCloneOpen(false) }}>
          <div
            className="clone-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Cloner un dépôt Git"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="clone-header">
              <h3><Icon name="gitBranch" size={15} strokeWidth={1.5} /> Cloner un dépôt Git</h3>
              <button type="button" className="clone-close" onClick={() => !cloneBusy && setCloneOpen(false)} aria-label="Fermer">
                <Icon name="close" size={13} />
              </button>
            </div>
            <div className="clone-body">
              <label className="clone-label" htmlFor="clone-url">Adresse du dépôt</label>
              <input
                id="clone-url"
                className="clone-input"
                type="text"
                value={cloneUrl}
                onChange={(e) => setCloneUrl(e.target.value)}
                placeholder="https://github.com/utilisateur/depot.git"
                spellCheck={false}
                autoFocus
                disabled={cloneBusy}
              />
              <label className="clone-label">Dossier de destination</label>
              <div className="clone-dest-row">
                <input
                  className="clone-input"
                  type="text"
                  value={cloneParent}
                  readOnly
                  placeholder="Choisissez un dossier…"
                  onClick={chooseCloneParent}
                />
                <button type="button" className="clone-btn" onClick={chooseCloneParent} disabled={cloneBusy}>
                  Parcourir…
                </button>
              </div>
              <p className="clone-note">
                Le dépôt sera cloné dans un sous-dossier portant le nom du dépôt, puis ouvert dans SKJ IDE.
              </p>
              {cloneError && <div className="clone-error">{cloneError}</div>}
            </div>
            <div className="clone-footer">
              <button type="button" className="clone-btn" onClick={() => setCloneOpen(false)} disabled={cloneBusy}>
                Annuler
              </button>
              <button type="button" className="clone-btn primary" onClick={submitClone} disabled={cloneBusy || !cloneUrl.trim() || !cloneParent}>
                {cloneBusy ? 'Clonage en cours…' : 'Cloner et ouvrir'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
