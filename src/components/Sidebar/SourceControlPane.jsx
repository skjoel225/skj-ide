import React, { useState, useEffect, useCallback, useRef } from 'react';
import DiffViewer from './DiffViewer';
import Icon from '../common/Icon';
import './SourceControlPane.css';

const api = window.electronAPI;

const STATUS_LETTER = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  conflicted: '!',
  untracked: 'U',
};

function FileRow({ file, actionLabel, actionTitle, onAction, onOpen, onDiff }) {
  return (
    <div className="sc-file-row">
      <span className={`sc-file-status status-${file.kind}`} title={file.kind}>
        {STATUS_LETTER[file.kind] || '•'}
      </span>
      <span
        className="sc-file-name"
        title={file.path}
        onClick={onOpen}
        onDoubleClick={onDiff}
      >
        {file.path}
      </span>
      <div className="sc-file-actions">
        <button
          className="sc-file-btn"
          title="Open changes (diff)"
          onClick={onDiff}
        >
          <Icon name="diff" size={12} />
        </button>
        <button
          className="sc-file-btn"
          title={actionTitle}
          onClick={onAction}
        >
          {actionLabel}
        </button>
      </div>
    </div>
  );
}

export default function SourceControlPane({ projectRoot, onOpenFile }) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null);
  const [branches, setBranches] = useState([]);
  const [showBranches, setShowBranches] = useState(false);
  const [newBranch, setNewBranch] = useState('');
  const [diffTarget, setDiffTarget] = useState(null); // { filePath, staged }
  const textareaRef = useRef(null);

  const refresh = useCallback(async () => {
    if (!projectRoot) {
      setStatus(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.git.status(projectRoot);
      setStatus(res);
      if (res && res.isRepo) {
        const b = await api.git.branches(projectRoot);
        if (b && b.success) setBranches(b.branches || []);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [projectRoot]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const flash = (text) => {
    setInfo(text);
    setTimeout(() => setInfo(null), 2500);
  };

  const handleInit = async () => {
    const res = await api.git.init(projectRoot);
    if (res.success) {
      flash('Repository initialized.');
      refresh();
    } else {
      setError(res.error);
    }
  };

  const handleStage = async (paths) => {
    const res = await api.git.stage(projectRoot, paths);
    if (res.success) refresh();
    else setError(res.error);
  };

  const handleUnstage = async (paths) => {
    const res = await api.git.unstage(projectRoot, paths);
    if (res.success) refresh();
    else setError(res.error);
  };

  const handleStageAll = async () => {
    const res = await api.git.stageAll(projectRoot);
    if (res.success) refresh();
    else setError(res.error);
  };

  const handleUnstageAll = async () => {
    const res = await api.git.unstageAll(projectRoot);
    if (res.success) refresh();
    else setError(res.error);
  };

  const handleCommit = async () => {
    if (!message.trim()) {
      setError('Please enter a commit message.');
      return;
    }
    setLoading(true);
    const res = await api.git.commit(projectRoot, message.trim());
    setLoading(false);
    if (res.success) {
      setMessage('');
      flash('Changes committed.');
      refresh();
    } else {
      setError(res.error);
    }
  };

  const handleCheckout = async (branch) => {
    setShowBranches(false);
    const res = await api.git.checkout(projectRoot, branch);
    if (res.success) {
      flash(`Switched to ${branch}.`);
      refresh();
    } else {
      setError(res.error);
    }
  };

  const handleCreateBranch = async () => {
    const name = newBranch.trim();
    if (!name) return;
    const res = await api.git.checkout(projectRoot, name, { create: true });
    if (res.success) {
      setNewBranch('');
      setShowBranches(false);
      flash(`Created branch ${name}.`);
      refresh();
    } else {
      setError(res.error);
    }
  };

  const handleSync = async (action) => {
    setLoading(true);
    setError(null);
    const res = await api.git[action](projectRoot);
    setLoading(false);
    if (res.success) {
      flash(res.output || `${action} done.`);
      refresh();
    } else {
      setError(res.error);
    }
  };

  if (!projectRoot) {
    return (
      <div className="sc-pane">
        <div className="sc-pane-header"><span>SOURCE CONTROL</span></div>
        <div className="sc-empty">Open a folder to use source control.</div>
      </div>
    );
  }

  const isRepo = status && status.isRepo;
  const staged = status?.staged || [];
  const changes = status?.unstaged || [];

  return (
    <div className="sc-pane">
      <div className="sc-pane-header">
        <span>SOURCE CONTROL</span>
        <div className="sc-header-actions">
          <button className="sc-icon-btn" title="Refresh" onClick={refresh}>⟳</button>
        </div>
      </div>

      <div className="sc-pane-body">
        {!isRepo && !loading && (
          <div className="sc-not-repo">
            <p>This folder is not a Git repository.</p>
            <button className="sc-primary-btn" onClick={handleInit}>
              Initialize Repository
            </button>
          </div>
        )}

        {isRepo && (
          <>
            <div className="sc-branch-bar">
              <button
                className="sc-branch-btn"
                onClick={() => setShowBranches((v) => !v)}
                title="Current branch — click to switch"
              >
                <span className="sc-branch-icon"><Icon name="gitBranch" size={13} strokeWidth={1.5} /></span>
                <span className="sc-branch-name">{status.branch || 'detached'}</span>
                {(status.ahead > 0 || status.behind > 0) && (
                  <span className="sc-sync-count">
                    {status.ahead > 0 && `↑${status.ahead}`}
                    {status.behind > 0 && ` ↓${status.behind}`}
                  </span>
                )}
              </button>
              <div className="sc-sync-actions">
                <button className="sc-icon-btn" title="Pull" onClick={() => handleSync('pull')}><Icon name="arrowDown" size={13} /></button>
                <button className="sc-icon-btn" title="Push" onClick={() => handleSync('push')}><Icon name="arrowUp" size={13} /></button>
              </div>
            </div>

            {showBranches && (
              <div className="sc-branch-menu">
                <div className="sc-branch-menu-title">Switch branch</div>
                <div className="sc-branch-list">
                  {branches.map((b) => (
                    <button
                      key={b.name}
                      className={`sc-branch-item ${b.current ? 'current' : ''}`}
                      onClick={() => handleCheckout(b.name)}
                    >
                      {b.current ? <Icon name="check" size={12} strokeWidth={1.7} /> : null}
                      <span className="truncate">{b.name}</span>
                    </button>
                  ))}
                </div>
                <div className="sc-new-branch">
                  <input
                    type="text"
                    placeholder="new-branch-name"
                    value={newBranch}
                    onChange={(e) => setNewBranch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleCreateBranch()}
                  />
                  <button className="sc-primary-btn small" onClick={handleCreateBranch}>
                    Create
                  </button>
                </div>
              </div>
            )}

            <div className="sc-commit-box">
              <textarea
                ref={textareaRef}
                className="sc-commit-input"
                placeholder="Message (Ctrl+Enter to commit)"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    handleCommit();
                  }
                }}
                rows={3}
              />
              <button
                className="sc-primary-btn"
                onClick={handleCommit}
                disabled={loading || !message.trim()}
              >
                Commit
              </button>
            </div>

            {error && (
              <div className="sc-error" onClick={() => setError(null)} title="Click to dismiss">
                {error}
              </div>
            )}
            {info && <div className="sc-info">{info}</div>}

            <div className="sc-lists">
              <div className="sc-section">
                <div className="sc-section-header">
                  <span>Staged Changes <span className="sc-count">{staged.length}</span></span>
                  {staged.length > 0 && (
                    <button className="sc-icon-btn" title="Unstage all" onClick={handleUnstageAll}>−</button>
                  )}
                </div>
                {staged.map((file) => (
                  <FileRow
                    key={`s-${file.path}`}
                    file={file}
                    actionLabel="−"
                    actionTitle="Unstage"
                    onAction={() => handleUnstage([file.path])}
                    onOpen={() => onOpenFile(file.path)}
                    onDiff={() => setDiffTarget({ filePath: file.path, staged: true })}
                  />
                ))}
              </div>

              <div className="sc-section">
                <div className="sc-section-header">
                  <span>Changes <span className="sc-count">{changes.length}</span></span>
                  {changes.length > 0 && (
                    <button className="sc-icon-btn" title="Stage all" onClick={handleStageAll}>+</button>
                  )}
                </div>
                {changes.map((file) => (
                  <FileRow
                    key={`c-${file.path}`}
                    file={file}
                    actionLabel="+"
                    actionTitle="Stage"
                    onAction={() => handleStage([file.path])}
                    onOpen={() => onOpenFile(file.path)}
                    onDiff={() => setDiffTarget({ filePath: file.path, staged: false })}
                  />
                ))}
                {changes.length === 0 && staged.length === 0 && (
                  <div className="sc-empty-small">No changes — working tree clean.</div>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {diffTarget && (
        <DiffViewer
          projectRoot={projectRoot}
          filePath={diffTarget.filePath}
          staged={diffTarget.staged}
          onClose={() => setDiffTarget(null)}
        />
      )}
    </div>
  );
}
