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

  const wrap = (handler) => async (...args) => {
    try {
      return await handler(...args);
    } catch (err) {
      return { success: false, error: err.message };
    }
  };

  ipcMain.handle('git:stagePatch', wrap((_, projectRoot, patch, options) =>
    gitService.stagePatch(projectRoot, patch, options || {})));
  ipcMain.handle('git:graph', wrap((_, projectRoot, limit) => gitService.getGraph(projectRoot, limit)));
  ipcMain.handle('git:tags', wrap((_, projectRoot) => gitService.getTags(projectRoot)));
  ipcMain.handle('git:createTag', wrap((_, projectRoot, name) => gitService.createTag(projectRoot, name)));
  ipcMain.handle('git:deleteTag', wrap((_, projectRoot, name) => gitService.deleteTag(projectRoot, name)));
  ipcMain.handle('git:stashPush', wrap((_, projectRoot, message) => gitService.stashPush(projectRoot, message)));
  ipcMain.handle('git:stashList', wrap((_, projectRoot) => gitService.stashList(projectRoot)));
  ipcMain.handle('git:stashPop', wrap((_, projectRoot, ref) => gitService.stashPop(projectRoot, ref)));
  ipcMain.handle('git:stashDrop', wrap((_, projectRoot, ref) => gitService.stashDrop(projectRoot, ref)));
  ipcMain.handle('git:resolveConflict', wrap((_, projectRoot, filePath, strategy) =>
    gitService.resolveConflict(projectRoot, filePath, strategy)));
  ipcMain.handle('git:blame', wrap((_, projectRoot, filePath) => gitService.blame(projectRoot, filePath)));
  ipcMain.handle('git:githubRepo', wrap((_, projectRoot) => gitService.getGithubRepo(projectRoot)));

  // ─── GitHub (API publique) : issues & pull requests ─────────────────
  ipcMain.handle('github:list', async (_, projectRoot) => {
    try {
      const repo = await gitService.getGithubRepo(projectRoot);
      if (!repo.success) return repo;
      const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'skj-ide' };
      const [issuesRes, pullsRes] = await Promise.all([
        fetch(`https://api.github.com/repos/${repo.owner}/${repo.repo}/issues?state=open&per_page=30`, { headers }),
        fetch(`https://api.github.com/repos/${repo.owner}/${repo.repo}/pulls?state=open&per_page=30`, { headers }),
      ]);
      const issuesData = await issuesRes.json().catch(() => null);
      const pullsData = await pullsRes.json().catch(() => null);
      if (!issuesRes.ok && !pullsRes.ok) {
        const message = (issuesData && issuesData.message) || `Erreur GitHub (HTTP ${issuesRes.status}).`;
        return { success: false, error: message, repo };
      }
      const issues = Array.isArray(issuesData)
        ? issuesData.filter((it) => !it.pull_request).map((it) => ({
            number: it.number,
            title: it.title,
            state: it.state,
            user: it.user && it.user.login,
            url: it.html_url,
            created_at: it.created_at,
          }))
        : [];
      const pulls = Array.isArray(pullsData)
        ? pullsData.map((pr) => ({
            number: pr.number,
            title: pr.title,
            state: pr.state,
            user: pr.user && pr.user.login,
            url: pr.html_url,
            created_at: pr.created_at,
            head: pr.head && pr.head.ref,
            base: pr.base && pr.base.ref,
          }))
        : [];
      return { success: true, repo, issues, pulls };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });
}

module.exports = { registerGitHandlers };
