import React, { useEffect, useMemo, useState } from 'react'
import { settingsService, DEFAULT_SETTINGS } from '../../services/settingsService'
import { commandService, comboFromEvent, formatKeybinding } from '../../services/commandService'
import MigrationSettings from './MigrationSettings'
import Icon from '../common/Icon'
import './SettingsModal.css'

const TABS = [
  { id: 'general', label: 'Général' },
  { id: 'editor', label: 'Éditeur' },
  { id: 'keybindings', label: 'Raccourcis' },
  { id: 'migration', label: 'Migration VS Code' },
]

function SettingRow({ label, description, children }) {
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        <div className="settings-row-label">{label}</div>
        {description && <div className="settings-row-description">{description}</div>}
      </div>
      <div className="settings-row-control">{children}</div>
    </div>
  )
}

export default function SettingsModal({ onClose, projectRoot }) {
  const [settings, setSettings] = useState(() => settingsService.getAll())
  const [activeTab, setActiveTab] = useState('general')
  const [recording, setRecording] = useState(null)
  const [keybindingsVersion, setKeybindingsVersion] = useState(0)
  const [recordError, setRecordError] = useState('')
  const [shellProfiles, setShellProfiles] = useState([])

  useEffect(() => settingsService.onChange(setSettings), [])

  useEffect(() => {
    let cancelled = false
    window.electronAPI?.terminal?.profiles?.()
      .then((list) => {
        if (cancelled) return
        setShellProfiles((list || []).filter((p) => p.id !== 'skjcode'))
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const handleEscape = (e) => {
      if (e.key === 'Escape' && !recording) onClose()
    }
    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [onClose, recording])

  // Capture key presses while recording a new shortcut.
  useEffect(() => {
    if (!recording) return
    const handler = (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        setRecording(null)
        setRecordError('')
        return
      }
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return

      const combo = comboFromEvent(e)
      const hasModifier = e.ctrlKey || e.metaKey || e.altKey
      const isFunctionKey = /^f\d{1,2}$/.test(e.key.toLowerCase())
      if (!hasModifier && !isFunctionKey) {
        setRecordError('Utilisez Ctrl, Alt ou une touche de fonction.')
        return
      }
      commandService.setUserKeybinding(recording, combo)
      setRecording(null)
      setRecordError('')
      setKeybindingsVersion(v => v + 1)
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [recording])

  const commands = useMemo(() => {
    void keybindingsVersion
    return commandService
      .getAllCommands()
      .sort((a, b) => {
        const category = a.category.localeCompare(b.category)
        return category !== 0 ? category : a.title.localeCompare(b.title)
      })
  }, [keybindingsVersion])

  const update = (key, value) => settingsService.set(key, value)

  return (
    <div className="settings-overlay" onClick={onClose}>
      <div
        className="settings-modal fade-in"
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Paramètres"
      >
        <div className="settings-header">
          <h2>Paramètres</h2>
          <button className="settings-close" onClick={onClose} aria-label="Fermer"><Icon name="close" size={14} /></button>
        </div>

        <div className="settings-body">
          <nav className="settings-nav">
            {TABS.map(tab => (
              <button
                key={tab.id}
                className={`settings-nav-item ${activeTab === tab.id ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div className="settings-content">
            {activeTab === 'general' && (
              <>
                <h3 className="settings-section-title">Apparence</h3>
                <SettingRow label="Thème" description="Thème de l'interface et de l'éditeur (Monaco synchronisé).">
                  <select value={settings.theme} onChange={e => update('theme', e.target.value)}>
                    <option value="dark">Dark</option>
                    <option value="light">Light</option>
                    <option value="synthwave">Synthwave</option>
                  </select>
                </SettingRow>
                <SettingRow label="Densité de l'interface" description="Compacte réduit la hauteur des barres, onglets et listes.">
                  <select
                    value={settings.uiDensity || 'comfortable'}
                    onChange={e => update('uiDensity', e.target.value)}
                  >
                    <option value="comfortable">Confortable</option>
                    <option value="compact">Compacte</option>
                  </select>
                </SettingRow>
                <SettingRow label="Taille de l'interface" description="Zoom global de la fenêtre (interface, éditeur et terminal).">
                  <select
                    value={Number(settings.uiZoom) || 100}
                    onChange={e => update('uiZoom', Number(e.target.value))}
                  >
                    <option value={90}>90 %</option>
                    <option value={100}>100 %</option>
                    <option value={110}>110 %</option>
                    <option value={125}>125 %</option>
                  </select>
                </SettingRow>

                <h3 className="settings-section-title">Fichiers</h3>
                <SettingRow label="Sauvegarde automatique" description="Sauvegarde les fichiers après une pause de frappe.">
                  <input
                    type="checkbox"
                    checked={!!settings.autoSave}
                    onChange={e => update('autoSave', e.target.checked)}
                  />
                </SettingRow>
                <SettingRow label="Délai d'auto-sauvegarde" description="En millisecondes.">
                  <input
                    type="number"
                    min={300}
                    step={100}
                    value={settings.autoSaveDelay}
                    onChange={e => update('autoSaveDelay', Math.max(300, Number(e.target.value) || 300))}
                  />
                </SettingRow>
                <SettingRow label="Confirmer avant suppression" description="Demande une confirmation avant de supprimer un fichier ou dossier.">
                  <input
                    type="checkbox"
                    checked={!!settings.confirmDelete}
                    onChange={e => update('confirmDelete', e.target.checked)}
                  />
                </SettingRow>

                <h3 className="settings-section-title">Terminal &amp; notifications</h3>
                <SettingRow label="Shell par défaut" description="Shell utilisé à l'ouverture d'un nouveau terminal.">
                  <select
                    value={settings.defaultShell || ''}
                    onChange={e => update('defaultShell', e.target.value)}
                  >
                    <option value="">Automatique (PowerShell)</option>
                    {shellProfiles.map(p => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                </SettingRow>
                <SettingRow label="Notifications Windows" description="Notification système à la fin d'une tâche ou lorsqu'une erreur est expliquée en arrière-plan.">
                  <input
                    type="checkbox"
                    checked={settings.desktopNotifications !== false}
                    onChange={e => update('desktopNotifications', e.target.checked)}
                  />
                </SettingRow>

                <div className="settings-actions">
                  <button className="settings-btn" onClick={() => settingsService.reset()}>
                    Réinitialiser les paramètres
                  </button>
                </div>
              </>
            )}

            {activeTab === 'editor' && (
              <>
                <h3 className="settings-section-title">Éditeur</h3>
                <SettingRow label="Taille de police" description="Taille du texte dans Monaco.">
                  <input
                    type="number"
                    min={8}
                    max={40}
                    value={settings.fontSize}
                    onChange={e => update('fontSize', Math.min(40, Math.max(8, Number(e.target.value) || 14)))}
                  />
                </SettingRow>
                <SettingRow label="Taille de tabulation" description="Nombre d'espaces par tabulation.">
                  <select value={settings.tabSize} onChange={e => update('tabSize', Number(e.target.value))}>
                    <option value={2}>2</option>
                    <option value={4}>4</option>
                    <option value={8}>8</option>
                  </select>
                </SettingRow>
                <SettingRow label="Retour à la ligne" description="Mode de word wrap.">
                  <select value={settings.wordWrap} onChange={e => update('wordWrap', e.target.value)}>
                    <option value="off">Désactivé</option>
                    <option value="on">Activé</option>
                    <option value="wordWrapColumn">Colonne</option>
                    <option value="bounded">Borné</option>
                  </select>
                </SettingRow>
                <SettingRow label="Mini-carte" description="Affiche la minimap à droite.">
                  <input
                    type="checkbox"
                    checked={!!settings.minimap}
                    onChange={e => update('minimap', e.target.checked)}
                  />
                </SettingRow>
                <SettingRow label="Afficher les espaces" description="Visibilité des espaces et tabulations.">
                  <select value={settings.renderWhitespace} onChange={e => update('renderWhitespace', e.target.value)}>
                    <option value="none">Aucun</option>
                    <option value="selection">Sélection</option>
                    <option value="all">Tous</option>
                  </select>
                </SettingRow>
                <SettingRow label="Formatage au collage" description="Formate automatiquement le code collé.">
                  <input
                    type="checkbox"
                    checked={!!settings.formatOnPaste}
                    onChange={e => update('formatOnPaste', e.target.checked)}
                  />
                </SettingRow>

                <div className="settings-actions">
                  <button
                    className="settings-btn"
                    onClick={() => settingsService.setMany({
                      fontSize: DEFAULT_SETTINGS.fontSize,
                      tabSize: DEFAULT_SETTINGS.tabSize,
                      wordWrap: DEFAULT_SETTINGS.wordWrap,
                      minimap: DEFAULT_SETTINGS.minimap,
                      renderWhitespace: DEFAULT_SETTINGS.renderWhitespace,
                      formatOnPaste: DEFAULT_SETTINGS.formatOnPaste,
                    })}
                  >
                    Réinitialiser l'éditeur
                  </button>
                </div>
              </>
            )}

            {activeTab === 'keybindings' && (
              <>
                <div className="settings-keybindings-header">
                  <div>
                    <h3 className="settings-section-title">Raccourcis clavier</h3>
                    <p className="settings-hint">
                      Cliquez sur « Modifier » puis appuyez sur la combinaison souhaitée.
                    </p>
                  </div>
                  <button
                    className="settings-btn"
                    onClick={() => {
                      commandService.resetUserKeybindings()
                      setKeybindingsVersion(v => v + 1)
                    }}
                  >
                    Tout réinitialiser
                  </button>
                </div>

                {recording && (
                  <div className="settings-recording">
                    Enregistrement pour <strong>{recording}</strong>… appuyez sur une combinaison
                    {recordError && <span className="settings-recording-error">{recordError}</span>}
                  </div>
                )}

                <div className="settings-keybindings-list">
                  {commands.map(command => (
                    <div key={command.id} className="settings-keybinding-row">
                      <div className="settings-keybinding-info">
                        <span className="settings-keybinding-title">{command.title}</span>
                        <span className="settings-keybinding-category">{command.category}</span>
                      </div>
                      <span className="settings-keybinding-value">
                        {formatKeybinding(command.keybinding) || '—'}
                      </span>
                      <button
                        className={`settings-btn ${recording === command.id ? 'active' : ''}`}
                        onClick={() => {
                          setRecording(command.id)
                          setRecordError('')
                        }}
                      >
                        {recording === command.id ? 'Écoute…' : 'Modifier'}
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}

            {activeTab === 'migration' && (
              <MigrationSettings projectRoot={projectRoot} />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
