const { ipcMain } = require('electron');
const gitService = require('../git/gitService');

function registerGitHandlers() {
  ipcMain.handle('git:isRepo', async (_, projectRoot) => {
    try {
      return await gitService.isGitRepo(projectRoot);
    } catch (err) {
      return false;
    }
  });

  ipcMain.handle('git:status', async (_, projectRoot) => {
    try {
      return await gitService.getStatus(projectRoot);
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('git:stage', async (_, projectRoot, paths) => {
    try {
      return await gitService.stage(projectRoot, paths);
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('git:unstage', async (_, projectRoot, paths) => {
    try {
      return await gitService.unstage(projectRoot, paths);
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('git:stageAll', async (_, projectRoot) => {
    try {
      return await gitService.stageAll(projectRoot);
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('git:unstageAll', async (_, projectRoot) => {
    try {
      return await gitService.unstageAll(projectRoot);
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('git:commit', async (_, projectRoot, message, options) => {
    try {
      return await gitService.commit(projectRoot, message, options || {});
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('git:diff', async (_, projectRoot, filePath, options) => {
    try {
      return await gitService.getDiff(projectRoot, filePath, options || {});
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('git:log', async (_, projectRoot, limit) => {
    try {
      return await gitService.getLog(projectRoot, limit);
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('git:showFile', async (_, projectRoot, filePath, rev) => {
    try {
      return await gitService.getFileAtRevision(projectRoot, filePath, rev || 'HEAD');
    } catch (err) {
      return { success: false, error: err.message, content: '' };
    }
  });

  ipcMain.handle('git:branches', async (_, projectRoot) => {
    try {
      return await gitService.getBranches(projectRoot);
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('git:checkout', async (_, projectRoot, branch, options) => {
    try {
      return await gitService.checkout(projectRoot, branch, options || {});
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('git:init', async (_, projectRoot) => {
    try {
      return await gitService.init(projectRoot);
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('git:pull', async (_, projectRoot) => {
    try {
      return await gitService.pull(projectRoot);
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('git:push', async (_, projectRoot) => {
    try {
      return await gitService.push(projectRoot);
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('git:fetch', async (_, projectRoot) => {
    try {
      return await gitService.fetch(projectRoot);
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('git:clone', async (_, url, parentDir) => {
    try {
      return await gitService.clone(url, parentDir);
    } catch (err) {
      return { success: false, error: err.message };
    }
  });
}

module.exports = { registerGitHandlers };
