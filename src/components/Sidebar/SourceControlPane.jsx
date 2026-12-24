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

const AUTH_ERROR_PATTERN =
  /authentication failed|could not read username|could not read password|permission denied|terminal prompts disabled|password authentication was removed|support for password authentication|http basic: access denied|403 forbidden|401 unauthorized|repository not found|invalid username or token|access denied/i;

function FileRow({ file, actionLabel, actionTitle, onAction, onOpen, onDiff, onResolve }) {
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
        {file.kind === 'conflicted' && onResolve && (
          <>
            <button className="sc-file-btn text" title="Garder ma version (ours)" onClick={() => onResolve('ours')}>Mien</button>
            <button className="sc-file-btn text" title="Garder la version entrante (theirs)" onClick={() => onResolve('theirs')}>Leur</button>
          </>
        )}
        <button className="sc-file-btn" title="Open changes (diff)" onClick={onDiff}>
          <Icon name="diff" size={12} />
        </button>
        <button className="sc-file-btn" title={actionTitle} onClick={onAction}>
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
  const [tab, setTab] = useState('changes'); // changes | history | branches
  const [commits, setCommits] = useState([]);
  const [graphOpen, setGraphOpen] = useState(false);
  const [graph, setGraph] = useState('');
  const [tags, setTags] = useState([]);
  const [newTag, setNewTag] = useState('');
  const [stashes, setStashes] = useState([]);
  const [stashMessage, setStashMessage] = useState('');
  const [authGuide, setAuthGuide] = useState(null); // { action: 'pull'|'push', error }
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
        const [b, t, s] = await Promise.all([
          api.git.branches(projectRoot),
          api.git.tags ? api.git.tags(projectRoot) : Promise.resolve(null),
          api.git.stashList ? api.git.stashList(projectRoot) : Promise.resolve(null),
        ]);
        if (b && b.success) setBranches(b.branches || []);
        if (t && t.success) setTags(t.tags || []);
        if (s && s.success) setStashes(s.stashes || []);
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

  const loadHistory = useCallback(async () => {
    if (!projectRoot) return;
    try {
      const res = await api.git.log(projectRoot, 60);
      if (res && res.success) setCommits(res.commits || []);
    } catch {
      // Ignore.
    }
  }, [projectRoot]);

  const loadGraph = useCallback(async () => {
    if (!projectRoot || !api.git.graph) return;
    try {
      const res = await api.git.graph(projectRoot, 80);
      if (res && res.success) setGraph(res.graph || '');
    } catch {
      // Ignore.
    }
  }, [projectRoot]);

  useEffect(() => {
    if (tab === 'history') loadHistory();
  }, [tab, loadHistory, status?.branch]);

  useEffect(() => {
    if (tab === 'history' && graphOpen) loadGraph();
  }, [tab, graphOpen, loadGraph]);

  const flash = (text) => {
    setInfo(text);
    setTimeout(() => setInfo(null), 2800);
  };

  const handleInit = async () => {
    const res = await api.git.init(projectRoot);
    if (res.success) {
      flash('Dépôt Git initialisé.');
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
      setError('Veuillez saisir un message de commit.');
      return;
    }
    setLoading(true);
    const res = await api.git.commit(projectRoot, message.trim());
    setLoading(false);
    if (res.success) {
      setMessage('');
      flash('Modifications commitées.');
      refresh();
      if (tab === 'history') loadHistory();
    } else {
      setError(res.error);
    }
  };

  const handleCheckout = async (branch) => {
    setShowBranches(false);
    const res = await api.git.checkout(projectRoot, branch);
    if (res.success) {
      flash(`Basculé sur ${branch}.`);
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
      flash(`Branche ${name} créée.`);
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
      setAuthGuide(null);
      flash(res.output || `${action} effectué.`);
      refresh();
    } else {
      const errText = res.error || '';
      if (AUTH_ERROR_PATTERN.test(errText)) {
        setAuthGuide({ action, error: errText });
      } else {
        setError(errText);
      }
    }
  };

  // ─── Stash ────────────────────────────────────────────────────────
  const handleStashPush = async () => {
    if (!api.git.stashPush) return;
    const res = await api.git.stashPush(projectRoot, stashMessage.trim());
    if (res.success) {
      setStashMessage('');
      flash('Modifications mises de côté (stash).');
      refresh();
    } else {
      setError(res.error);
    }
  };

  const handleStashPop = async (ref) => {
    const res = await api.git.stashPop(projectRoot, ref);
    if (res.success) {
      flash('Stash appliqué.');
      refresh();
    } else {
      setError(res.error);
    }
  };

  const handleStashDrop = async (ref) => {
    const res = await api.git.stashDrop(projectRoot, ref);
    if (res.success) refresh();
    else setError(res.error);
  };

  // ─── Tags ─────────────────────────────────────────────────────────
  const handleCreateTag = async () => {
    const name = newTag.trim();
    if (!name) return;
    const res = await api.git.createTag(projectRoot, name);
    if (res.success) {
      setNewTag('');
      flash(`Tag ${name} créé.`);
      refresh();
    } else {
      setError(res.error);
    }
  };

  const handleDeleteTag = async (name) => {
    const res = await api.git.deleteTag(projectRoot, name);
    if (res.success) refresh();
    else setError(res.error);
  };

  // ─── Conflits ─────────────────────────────────────────────────────
  const handleResolveConflict = async (filePath, strategy) => {
    const res = await api.git.resolveConflict(projectRoot, filePath, strategy);
    if (res.success) {
      flash(`Conflit résolu (${strategy === 'ours' ? 'ma version' : 'version entrante'}).`);
      refresh();
    } else {
      setError(res.error);
    }
  };

  const openGitHub = () => {
    window.dispatchEvent(new Event('skj:show-github'));
  };

  const openExternal = (url) => {
    try { api.shell.openExternal(url); } catch { /* ignore */ }
  };

  const openCredentialManager = () => {
    try {
      if (api.shell.openCredentialManager) api.shell.openCredentialManager();
      else openExternal('https://docs.github.com/fr/get-started/git-basics/caching-your-github-credentials-in-git');
    } catch {
      // Ignore.
    }
  };

  if (!projectRoot) {
    return (
      <div className="sc-pane">
        <div className="sc-pane-header"><span>SOURCE CONTROL</span></div>
        <div className="sc-empty">Ouvrez un dossier pour utiliser le contrôle de source.</div>
      </div>
    );
  }

  const isRepo = status && status.isRepo;
  const staged = status?.staged || [];
  const changes = status?.unstaged || [];
  const conflictCount = [...staged, ...changes].filter((f) => f.kind === 'conflicted').length;

  return (
    <div className="sc-pane">
      <div className="sc-pane-header">
        <span>SOURCE CONTROL</span>
        <div className="sc-header-actions">
          {isRepo && (
            <button className="sc-icon-btn" title="GitHub : issues et pull requests" onClick={openGitHub}>
              <Icon name="github" size={13} />
            </button>
          )}
          <button className="sc-icon-btn" title="Actualiser" onClick={refresh}>
            <Icon name="refresh" size={13} />
          </button>
        </div>
      </div>

      <div className="sc-pane-body">
        {!isRepo && !loading && (
          <div className="sc-not-repo">
            <p>Ce dossier n’est pas un dépôt Git.</p>
            <button className="sc-primary-btn" onClick={handleInit}>
              Initialiser le dépôt
            </button>
          </div>
        )}

        {isRepo && (
          <>
            <div className="sc-branch-bar">
              <button
                className="sc-branch-btn"
                onClick={() => setShowBranches((v) => !v)}
                title="Branche actuelle — cliquer pour changer"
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
                <div className="sc-branch-menu-title">Changer de branche</div>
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
                    placeholder="nom-de-la-branche"
                    value={newBranch}
                    onChange={(e) => setNewBranch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleCreateBranch()}
                  />
                  <button className="sc-primary-btn small" onClick={handleCreateBranch}>
                    Créer
                  </button>
                </div>
              </div>
            )}

            <div className="sc-tabs">
              <button className={`sc-tab ${tab === 'changes' ? 'active' : ''}`} onClick={() => setTab('changes')}>
                Modifications
                {(staged.length + changes.length) > 0 && <span className="sc-tab-count">{staged.length + changes.length}</span>}
              </button>
              <button className={`sc-tab ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
                Historique
              </button>
              <button className={`sc-tab ${tab === 'branches' ? 'active' : ''}`} onClick={() => setTab('branches')}>
                Branches
              </button>
            </div>

            {error && (
              <div className="sc-error" onClick={() => setError(null)} title="Cliquer pour fermer">
                {error}
              </div>
            )}
            {info && <div className="sc-info">{info}</div>}

            {tab === 'changes' && (
              <>
                {conflictCount > 0 && (
                  <div className="sc-conflict-banner">
                    {conflictCount} conflit{conflictCount > 1 ? 's' : ''} à résoudre — choisissez « Mien » ou « Leur » puis commitez.
                  </div>
                )}

                <div className="sc-commit-box">
                  <textarea
                    ref={textareaRef}
                    className="sc-commit-input"
                    placeholder="Message (Ctrl+Entrée pour commiter)"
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

                <div className="sc-stash-area">
                  <div className="sc-stash-input-row">
                    <input
                      type="text"
                      className="sc-stash-input"
                      placeholder="Message de stash (optionnel)"
                      value={stashMessage}
                      onChange={(e) => setStashMessage(e.target.value)}
                    />
                    <button
                      className="sc-secondary-btn"
                      onClick={handleStashPush}
                      disabled={staged.length + changes.length === 0}
                      title="Mettre les modifications de côté"
                    >
                      <Icon name="stash" size={12} strokeWidth={1.5} /> Stash
                    </button>
                  </div>
                  {stashes.map((s) => (
                    <div className="sc-stash-item" key={s.ref}>
                      <span className="sc-stash-ref">{s.ref}</span>
                      <span className="sc-stash-msg truncate" title={s.message}>{s.message}</span>
                      <button className="sc-file-btn" title="Appliquer le stash (pop)" onClick={() => handleStashPop(s.ref)}>↩</button>
                      <button className="sc-file-btn" title="Supprimer le stash" onClick={() => handleStashDrop(s.ref)}><Icon name="trash" size={11} /></button>
                    </div>
                  ))}
                </div>

                <div className="sc-lists">
                  <div className="sc-section">
                    <div className="sc-section-header">
                      <span>Indexé <span className="sc-count">{staged.length}</span></span>
                      {staged.length > 0 && (
                        <button className="sc-icon-btn" title="Tout désindexer" onClick={handleUnstageAll}>−</button>
                      )}
                    </div>
                    {staged.map((file) => (
                      <FileRow
                        key={`s-${file.path}`}
                        file={file}
                        actionLabel="−"
                        actionTitle="Désindexer"
                        onAction={() => handleUnstage([file.path])}
                        onOpen={() => onOpenFile(file.path)}
                        onDiff={() => setDiffTarget({ filePath: file.path, staged: true })}
                        onResolve={(strategy) => handleResolveConflict(file.path, strategy)}
                      />
                    ))}
                  </div>

                  <div className="sc-section">
                    <div className="sc-section-header">
                      <span>Modifications <span className="sc-count">{changes.length}</span></span>
                      {changes.length > 0 && (
                        <button className="sc-icon-btn" title="Tout indexer" onClick={handleStageAll}>+</button>
                      )}
                    </div>
                    {changes.map((file) => (
                      <FileRow
                        key={`c-${file.path}`}
                        file={file}
                        actionLabel="+"
                        actionTitle="Indexer"
                        onAction={() => handleStage([file.path])}
                        onOpen={() => onOpenFile(file.path)}
                        onDiff={() => setDiffTarget({ filePath: file.path, staged: false })}
                        onResolve={(strategy) => handleResolveConflict(file.path, strategy)}
                      />
                    ))}
                    {changes.length === 0 && staged.length === 0 && (
                      <div className="sc-empty-small">Aucune modification — arbre de travail propre.</div>
                    )}
                  </div>
                </div>
              </>
            )}

            {tab === 'history' && (
              <div className="sc-history">
                <div className="sc-history-toolbar">
                  <span>{commits.length} commit{commits.length > 1 ? 's' : ''}</span>
                  <button className={`sc-secondary-btn ${graphOpen ? 'active' : ''}`} onClick={() => setGraphOpen((v) => !v)}>
                    <Icon name="gitBranch" size={12} strokeWidth={1.5} /> Graphe des branches
                  </button>
                </div>
                {graphOpen && (
                  <pre className="sc-graph">{graph || 'Chargement du graphe…'}</pre>
                )}
                {commits.length === 0 && !graphOpen && (
                  <div className="sc-empty-small">Aucun commit pour le moment.</div>
                )}
                <div className="sc-commits">
                  {commits.map((c) => (
                    <div className="sc-commit" key={c.hash} title={c.hash}>
                      <span className="sc-commit-hash">{c.short}</span>
                      <span className="sc-commit-main">
                        <span className="sc-commit-subject">{c.subject}</span>
                        <span className="sc-commit-meta">{c.author} · {c.date}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'branches' && (
              <div className="sc-branches-view">
                <div className="sc-subsection-title">Branches locales</div>
                <div className="sc-branch-list sc-branch-list-static">
                  {branches.map((b) => (
                    <button
                      key={b.name}
                      className={`sc-branch-item ${b.current ? 'current' : ''}`}
                      onClick={() => handleCheckout(b.name)}
                      disabled={b.current}
                      title={b.current ? 'Branche actuelle' : `Basculer sur ${b.name}`}
                    >
                      {b.current ? <Icon name="check" size={12} strokeWidth={1.7} /> : null}
                      <span className="truncate">{b.name}</span>
                    </button>
                  ))}
                </div>
                <div className="sc-new-branch">
                  <input
                    type="text"
                    placeholder="nouvelle-branche"
                    value={newBranch}
                    onChange={(e) => setNewBranch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleCreateBranch()}
                  />
                  <button className="sc-primary-btn small" onClick={handleCreateBranch}>Créer</button>
                </div>

                <div className="sc-subsection-title">Tags</div>
                {tags.length === 0 && <div className="sc-empty-small">Aucun tag.</div>}
                <div className="sc-tags-list">
                  {tags.map((tag) => (
                    <div className="sc-tag-item" key={tag}>
                      <span className="sc-tag-icon"><Icon name="tag" size={12} strokeWidth={1.5} /></span>
                      <span className="sc-tag-name truncate">{tag}</span>
                      <button className="sc-file-btn" title={`Supprimer le tag ${tag}`} onClick={() => handleDeleteTag(tag)}>
                        <Icon name="trash" size={11} />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="sc-new-branch">
                  <input
                    type="text"
                    placeholder="nom-du-tag"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleCreateTag()}
                  />
                  <button className="sc-primary-btn small" onClick={handleCreateTag} disabled={!newTag.trim()}>
                    Créer le tag
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {diffTarget && (
        <DiffViewer
          projectRoot={projectRoot}
          filePath={diffTarget.filePath}
          staged={diffTarget.staged}
          onClose={() => setDiffTarget(null)}
          onChanged={refresh}
        />
      )}

      {authGuide && (
        <div className="sc-auth-overlay" onClick={() => setAuthGuide(null)}>
          <div className="sc-auth-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Authentification Git">
            <div className="sc-auth-title">Authentification Git requise</div>
            <p className="sc-auth-text">
              Le {authGuide.action === 'push' ? 'push' : 'pull'} a échoué car GitHub demande une authentification.
              Configurez un jeton d’accès personnel (PAT) ou Git Credential Manager :
            </p>
            <ol className="sc-auth-steps">
              <li>Créez un jeton sur <button className="sc-auth-link" onClick={() => openExternal('https://github.com/settings/tokens')}>github.com/settings/tokens</button> (droit <code>repo</code>).</li>
              <li>Au prochain push, saisissez votre nom d’utilisateur GitHub et le jeton comme mot de passe (Git Credential Manager l’enregistrera).</li>
              <li>Ou ouvrez le Gestionnaire d’identifiants Windows pour mettre à jour l’entrée <code>git:https://github.com</code>.</li>
            </ol>
            <pre className="sc-auth-error">{authGuide.error}</pre>
            <div className="sc-auth-actions">
              <button className="sc-secondary-btn" onClick={() => openExternal('https://github.com/settings/tokens')}>Ouvrir les jetons GitHub</button>
              <button className="sc-secondary-btn" onClick={openCredentialManager}>Gestionnaire d’identifiants</button>
              <button className="sc-primary-btn small" onClick={() => { const a = authGuide.action; setAuthGuide(null); handleSync(a); }}>Réessayer</button>
              <button className="sc-secondary-btn" onClick={() => setAuthGuide(null)}>Fermer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
