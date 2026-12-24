const { execFile } = require('child_process');
const util = require('util');

const execFileAsync = util.promisify(execFile);

const MAX_BUFFER = 10 * 1024 * 1024;

/**
 * Run a git command safely (no shell interpolation).
 * Resolves with stdout, rejects with a normalised error.
 */
async function runGit(cwd, args) {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      maxBuffer: MAX_BUFFER,
      windowsHide: true,
    });
    return { ok: true, stdout: stdout || '', stderr: stderr || '' };
  } catch (err) {
    return {
      ok: false,
      stdout: err.stdout || '',
      stderr: err.stderr || '',
      error: (err.stderr || err.message || 'git command failed').trim(),
    };
  }
}

function parseStatusLine(line) {
  const index = line[0];
  const worktree = line[1];
  let filePath = line.slice(3);

  // Renames/copies look like: "R  old -> new"
  let originalPath = null;
  const arrow = filePath.indexOf(' -> ');
  if (arrow !== -1) {
    originalPath = filePath.slice(0, arrow);
    filePath = filePath.slice(arrow + 4);
  }

  const untracked = index === '?' && worktree === '?';
  const ignored = index === '!' && worktree === '!';
  const staged = !untracked && !ignored && index !== ' ' && index !== '?';
  const hasWorktreeChange = !untracked && !ignored && worktree !== ' ' && worktree !== '?';

  let kind = 'modified';
  const isConflict =
    index === 'U' ||
    worktree === 'U' ||
    (index === 'A' && worktree === 'A') ||
    (index === 'D' && worktree === 'D');
  if (untracked) kind = 'untracked';
  else if (ignored) kind = 'ignored';
  else if (isConflict) kind = 'conflicted';
  else if (index === 'A' || worktree === 'A') kind = 'added';
  else if (index === 'D' || worktree === 'D') kind = 'deleted';
  else if (index === 'R') kind = 'renamed';
  else if (index === 'C') kind = 'copied';
  else if (index === 'M' || worktree === 'M') kind = 'modified';

  return {
    path: filePath,
    originalPath,
    index,
    worktree,
    staged,
    unstaged: untracked || hasWorktreeChange,
    untracked,
    kind,
  };
}

class GitService {
  /** Is `projectRoot` inside a git work tree? */
  async isGitRepo(projectRoot) {
    if (!projectRoot) return false;
    const res = await runGit(projectRoot, ['rev-parse', '--is-inside-work-tree']);
    return res.ok && res.stdout.trim() === 'true';
  }

  /** Full status: branch, ahead/behind, parsed file list. */
  async getStatus(projectRoot) {
    const inside = await this.isGitRepo(projectRoot);
    if (!inside) {
      return { success: true, isRepo: false, files: [], staged: [], unstaged: [] };
    }

    const [statusRes, branchRes, aheadRes] = await Promise.all([
      runGit(projectRoot, ['status', '--porcelain=v1']),
      runGit(projectRoot, ['rev-parse', '--abbrev-ref', 'HEAD']),
      runGit(projectRoot, ['rev-list', '--left-right', '--count', 'HEAD...@{upstream}']),
    ]);

    if (!statusRes.ok) {
      return { success: false, error: statusRes.error };
    }

    const lines = statusRes.stdout.split('\n').filter((l) => l.trim() !== '');
    const files = lines.map(parseStatusLine);

    let ahead = 0;
    let behind = 0;
    if (aheadRes.ok) {
      const parts = aheadRes.stdout.trim().split(/\s+/);
      ahead = parseInt(parts[0], 10) || 0;
      behind = parseInt(parts[1], 10) || 0;
    }

    const branch = branchRes.ok ? branchRes.stdout.trim() : '';

    return {
      success: true,
      isRepo: true,
      branch,
      ahead,
      behind,
      files,
      staged: files.filter((f) => f.staged),
      unstaged: files.filter((f) => f.unstaged),
      untracked: files.filter((f) => f.untracked),
      total: files.length,
    };
  }

  /** Stage one or more paths. */
  async stage(projectRoot, paths) {
    const list = Array.isArray(paths) ? paths : [paths];
    if (list.length === 0) return { success: true };
    const res = await runGit(projectRoot, ['add', '--', ...list]);
    return res.ok ? { success: true } : { success: false, error: res.error };
  }

  /** Unstage one or more paths (restore index entry from HEAD). */
  async unstage(projectRoot, paths) {
    const list = Array.isArray(paths) ? paths : [paths];
    if (list.length === 0) return { success: true };
    let res = await runGit(projectRoot, ['reset', 'HEAD', '--', ...list]);
    if (!res.ok) {
      // No commits yet: remove from the index instead.
      res = await runGit(projectRoot, ['rm', '--cached', '--', ...list]);
    }
    return res.ok ? { success: true } : { success: false, error: res.error };
  }

  async stageAll(projectRoot) {
    const res = await runGit(projectRoot, ['add', '-A']);
    return res.ok ? { success: true } : { success: false, error: res.error };
  }

  async unstageAll(projectRoot) {
    let res = await runGit(projectRoot, ['reset', 'HEAD']);
    if (!res.ok) res = await runGit(projectRoot, ['rm', '--cached', '-r', '.']);
    return res.ok ? { success: true } : { success: false, error: res.error };
  }

  /** Commit staged changes. `message` is passed as an argument (no shell). */
  async commit(projectRoot, message, { amend = false } = {}) {
    if (!message || !message.trim()) {
      return { success: false, error: 'Commit message is empty.' };
    }
    const args = ['commit', '-m', message];
    if (amend) args.push('--amend');
    const res = await runGit(projectRoot, args);
    return res.ok
      ? { success: true, output: res.stdout.trim() }
      : { success: false, error: res.error };
  }

  /** Diff for a single file, or the whole work tree. `staged` diffs the index. */
  async getDiff(projectRoot, filePath = '', { staged = false } = {}) {
    const args = ['diff', '--no-color'];
    if (staged) args.push('--cached');
    if (filePath) args.push('--', filePath);

    let res = await runGit(projectRoot, args);
    if (!res.ok) return { success: false, error: res.error };

    // Untracked files have no diff: synthesize one against /dev/null.
    if (!res.stdout && filePath) {
      const fs = require('fs');
      const path = require('path');
      try {
        const abs = path.isAbsolute(filePath) ? filePath : path.join(projectRoot, filePath);
        const content = fs.readFileSync(abs, 'utf8');
        const lines = content.split('\n').map((l) => `+${l}`);
        res = { stdout: `--- /dev/null\n+++ b/${filePath}\n${lines.join('\n')}` };
      } catch {
        /* ignore unreadable files */
      }
    }

    return { success: true, diff: res.stdout || '' };
  }

  /** Content of a file at a given revision (default HEAD). Used for diffs. */
  async getFileAtRevision(projectRoot, filePath, rev = 'HEAD') {
    const res = await runGit(projectRoot, ['show', `${rev}:${filePath.replace(/\\/g, '/')}`]);
    if (!res.ok) return { success: false, error: res.error, content: '' };
    return { success: true, content: res.stdout };
  }

  /** Recent commits. */
  async getLog(projectRoot, limit = 30) {
    const res = await runGit(projectRoot, [
      'log',
      `--max-count=${limit}`,
      '--pretty=format:%H%x1f%h%x1f%an%x1f%ar%x1f%s',
    ]);
    if (!res.ok) {
      // Empty repository (no commits yet) is not an error for the UI.
      return { success: true, commits: [] };
    }
    const commits = res.stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [hash, short, author, date, subject] = line.split('\x1f');
        return { hash, short, author, date, subject };
      });
    return { success: true, commits };
  }

  /** List local branches. */
  async getBranches(projectRoot) {
    const [listRes, headRes] = await Promise.all([
      runGit(projectRoot, ['branch', '--format=%(refname:short)']),
      runGit(projectRoot, ['rev-parse', '--abbrev-ref', 'HEAD']),
    ]);
    if (!listRes.ok) return { success: false, error: listRes.error };
    const current = headRes.ok ? headRes.stdout.trim() : '';
    const branches = listRes.stdout
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((name) => ({ name, current: name === current }));
    return { success: true, branches };
  }

  async checkout(projectRoot, branch, { create = false } = {}) {
    const args = create ? ['checkout', '-b', branch] : ['checkout', branch];
    const res = await runGit(projectRoot, args);
    return res.ok
      ? { success: true, output: (res.stdout + res.stderr).trim() }
      : { success: false, error: res.error };
  }

  async init(projectRoot) {
    const res = await runGit(projectRoot, ['init']);
    return res.ok ? { success: true } : { success: false, error: res.error };
  }

  /** Pull / push / fetch helpers (best effort, no auth prompts). */
  async pull(projectRoot) {
    const res = await runGit(projectRoot, ['pull', '--ff-only']);
    return res.ok
      ? { success: true, output: (res.stdout + res.stderr).trim() }
      : { success: false, error: res.error };
  }

  async push(projectRoot) {
    const res = await runGit(projectRoot, ['push']);
    return res.ok
      ? { success: true, output: (res.stdout + res.stderr).trim() }
      : { success: false, error: res.error };
  }

  async fetch(projectRoot) {
    const res = await runGit(projectRoot, ['fetch', '--all']);
    return res.ok ? { success: true } : { success: false, error: res.error };
  }

  /** Apply a single-hunk patch to the index (stage) or reverse it (unstage). */
  async stagePatch(projectRoot, patchText, { reverse = false } = {}) {
    if (!patchText || !String(patchText).trim()) {
      return { success: false, error: 'Bloc de modifications vide.' };
    }
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const tmp = path.join(
      os.tmpdir(),
      `skj-patch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.patch`
    );
    try {
      fs.writeFileSync(tmp, String(patchText).endsWith('\n') ? patchText : `${patchText}\n`, 'utf8');
      const args = ['apply', '--cached', '--whitespace=nowarn'];
      if (reverse) args.push('--reverse');
      args.push(tmp);
      const res = await runGit(projectRoot, args);
      return res.ok ? { success: true } : { success: false, error: res.error };
    } catch (err) {
      return { success: false, error: err.message };
    } finally {
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    }
  }

  /** ASCII commit graph for all branches. */
  async getGraph(projectRoot, limit = 80) {
    const res = await runGit(projectRoot, [
      'log',
      `--max-count=${limit}`,
      '--graph',
      '--all',
      '--decorate=short',
      '--oneline',
    ]);
    if (!res.ok) return { success: true, graph: '' };
    return { success: true, graph: res.stdout };
  }

  async getTags(projectRoot) {
    const res = await runGit(projectRoot, ['tag', '--list', '--sort=-creatordate']);
    if (!res.ok) return { success: true, tags: [] };
    return { success: true, tags: res.stdout.split('\n').map((l) => l.trim()).filter(Boolean) };
  }

  async createTag(projectRoot, name) {
    const clean = String(name || '').trim();
    if (!clean) return { success: false, error: 'Nom de tag manquant.' };
    const res = await runGit(projectRoot, ['tag', clean]);
    return res.ok ? { success: true } : { success: false, error: res.error };
  }

  async deleteTag(projectRoot, name) {
    const res = await runGit(projectRoot, ['tag', '-d', String(name || '')]);
    return res.ok ? { success: true } : { success: false, error: res.error };
  }

  async stashPush(projectRoot, message = '') {
    const args = ['stash', 'push', '-u'];
    if (String(message || '').trim()) args.push('-m', String(message).trim());
    const res = await runGit(projectRoot, args);
    return res.ok
      ? { success: true, output: (res.stdout + res.stderr).trim() }
      : { success: false, error: res.error };
  }

  async stashList(projectRoot) {
    const res = await runGit(projectRoot, ['stash', 'list', '--pretty=format:%gd%x1f%gs%x1f%cr']);
    if (!res.ok) return { success: true, stashes: [] };
    const stashes = res.stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [ref, message, date] = line.split('\x1f');
        return { ref: (ref || '').trim(), message: (message || '').trim(), date: (date || '').trim() };
      });
    return { success: true, stashes };
  }

  async stashPop(projectRoot, ref = 'stash@{0}') {
    const res = await runGit(projectRoot, ['stash', 'pop', ref]);
    return res.ok
      ? { success: true, output: (res.stdout + res.stderr).trim() }
      : { success: false, error: res.error };
  }

  async stashDrop(projectRoot, ref = 'stash@{0}') {
    const res = await runGit(projectRoot, ['stash', 'drop', ref]);
    return res.ok ? { success: true } : { success: false, error: res.error };
  }

  async resolveConflict(projectRoot, filePath, strategy = 'ours') {
    const flag = strategy === 'theirs' ? '--theirs' : '--ours';
    const checkoutRes = await runGit(projectRoot, ['checkout', flag, '--', filePath]);
    if (!checkoutRes.ok) return { success: false, error: checkoutRes.error };
    const addRes = await runGit(projectRoot, ['add', '--', filePath]);
    return addRes.ok ? { success: true } : { success: false, error: addRes.error };
  }

  /** Blame ligne par ligne pour l'affichage inline dans l'éditeur. */
  async blame(projectRoot, filePath) {
    const res = await runGit(projectRoot, ['blame', '--line-porcelain', '--', filePath]);
    if (!res.ok) return { success: false, error: res.error, lines: [] };
    const lines = [];
    let current = null;
    for (const raw of res.stdout.split('\n')) {
      if (!raw) continue;
      if (raw.startsWith('\t')) {
        if (current) {
          lines.push(current);
          current = null;
        }
        continue;
      }
      const header = /^([0-9a-f]{40})\s+\d+\s+(\d+)(?:\s+\d+)?$/.exec(raw);
      if (header) {
        if (current) lines.push(current);
        current = {
          hash: header[1].slice(0, 8),
          line: Number(header[2]),
          author: '',
          time: 0,
          summary: '',
        };
        continue;
      }
      if (!current) continue;
      if (raw.startsWith('author ')) current.author = raw.slice(7);
      else if (raw.startsWith('author-time ')) current.time = Number(raw.slice(12)) * 1000;
      else if (raw.startsWith('summary ')) current.summary = raw.slice(8);
    }
    if (current) lines.push(current);
    return { success: true, lines };
  }

  /** Remote GitHub d'origine (owner/repo). */
  async getGithubRepo(projectRoot) {
    const res = await runGit(projectRoot, ['remote', 'get-url', 'origin']);
    if (!res.ok) return { success: false, error: 'Aucun remote « origin » configuré.' };
    const url = res.stdout.trim();
    const match = /github\.com[:/]([^/]+)\/([^/\s]+?)(?:\.git)?$/i.exec(url);
    if (!match) return { success: false, error: 'Le remote origin n’est pas un dépôt GitHub.', remote: url };
    return { success: true, remote: url, owner: match[1], repo: match[2], fullName: `${match[1]}/${match[2]}` };
  }

  /** Clone a remote repository into a sub-folder of parentDir. */
  async clone(url, parentDir) {
    const cleanUrl = String(url || '').trim();
    if (!cleanUrl) return { success: false, error: "L'adresse du dépôt est manquante." };
    const targetParent = String(parentDir || '').trim();
    if (!targetParent) return { success: false, error: 'Choisissez un dossier de destination.' };
    const name =
      cleanUrl
        .replace(/[\\/]+$/, '')
        .split(/[\\/:]/)
        .pop()
        .replace(/\.git$/i, '') || 'depot';
    const res = await runGit(targetParent, ['clone', '--', cleanUrl, name]);
    if (!res.ok) return { success: false, error: res.error || 'Clonage impossible.' };
    const path = require('path');
    return { success: true, path: path.join(targetParent, name), output: (res.stdout + res.stderr).trim() };
  }
}

module.exports = new GitService();
