import { settingsService } from './settingsService'

/**
 * Affiche une notification système (Windows / macOS / Linux) si l'option
 * « Notifications Windows » est activée dans les paramètres.
 */
export function notifyDesktop(title, body = '') {
  try {
    if (settingsService.get('desktopNotifications') === false) return
    if (!window.electronAPI?.notifications?.show) return
    window.electronAPI.notifications.show({ title, body: String(body || '').slice(0, 400) })
  } catch {
    // Notification best-effort : ne jamais casser l'application.
  }
}

export default notifyDesktop
