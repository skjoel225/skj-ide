const { ipcMain } = require('electron');
const fs = require('fs/promises');
const path = require('path');
const migrationManager = require('../migration/migrationManager');

// Restore the files saved by a migration checkpoint (.skj/checkpoints/<id>).
async function rollbackCheckpoint(checkpointId, projectRoot) {
  if (!checkpointId || !projectRoot) {
    throw new Error('Checkpoint ou dossier de projet manquant.');
  }
  const cpDir = path.join(projectRoot, '.skj', 'checkpoints', String(checkpointId));
  const metadata = JSON.parse(await fs.readFile(path.join(cpDir, 'metadata.json'), 'utf8'));
  const files = metadata.files || [];
  for (const file of files) {
    const backupPath = path.join(cpDir, file.backup);
    const targetPath = path.join(projectRoot, file.original);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.copyFile(backupPath, targetPath);
  }
  return { success: true, restored: files.length };
}

function registerMigrationHandlers() {
  ipcMain.handle('migration:rollback', async (_, checkpointId, projectRoot) => {
    return await rollbackCheckpoint(checkpointId, projectRoot);
  });

  ipcMain.handle('migration:detect', async () => {
    return await migrationManager.detectVSCode();
  });

  ipcMain.handle('migration:analyze', async (event, installationId) => {
    return await migrationManager.analyzeVSCode(installationId);
  });

  ipcMain.handle('migration:execute', async (event, analysis, workspace) => {
    return await migrationManager.executeMigration(analysis, workspace);
  });

  ipcMain.handle('migration:history', async () => {
    return migrationManager.getMigrationHistory();
  });
}

module.exports = { registerMigrationHandlers };
