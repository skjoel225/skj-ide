const { autoUpdater } = require('electron-updater');
const { app, ipcMain } = require('electron');

class UpdateManager {
  constructor() {
    this.mainWindow = null;

    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;

    // Events
    autoUpdater.on('checking-for-update', () => {
      this.notify('update:checking');
    });

    autoUpdater.on('update-available', (info) => {
      this.notify('update:available', info);
    });

    autoUpdater.on('update-not-available', (info) => {
      this.notify('update:not-available', info);
    });

    autoUpdater.on('error', (err) => {
      this.notify('update:error', err.message);
    });

    autoUpdater.on('download-progress', (progressObj) => {
      this.notify('update:progress', progressObj);
    });

    autoUpdater.on('update-downloaded', (info) => {
      this.notify('update:downloaded', info);
    });

    // IPC Handlers
    ipcMain.handle('update:check', () => {
      return autoUpdater.checkForUpdates();
    });

    ipcMain.handle('update:download', () => {
      return autoUpdater.downloadUpdate();
    });

    ipcMain.handle('update:install', () => {
      autoUpdater.quitAndInstall(false, true);
    });
  }

  setMainWindow(window) {
    this.mainWindow = window;
  }

  // Check for updates automatically once the app starts (packaged builds only).
  // A first check runs shortly after launch, then every 4 hours.
  start() {
    if (!app.isPackaged) return;
    if (this.started) return;
    this.started = true;

    const runCheck = () => {
      autoUpdater.checkForUpdatesAndNotify().catch((err) => {
        this.notify('update:error', err && err.message ? err.message : String(err));
      });
    };

    this.startupTimer = setTimeout(runCheck, 5000);
    this.periodicTimer = setInterval(runCheck, 4 * 60 * 60 * 1000);

    if (this.startupTimer.unref) this.startupTimer.unref();
    if (this.periodicTimer.unref) this.periodicTimer.unref();
  }

  notify(channel, data) {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send(channel, data);
    }
  }
}

module.exports = new UpdateManager();
