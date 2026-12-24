import React, { useEffect, useState } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import { detectLanguage } from '../../utils/languageDetector';
import Icon from '../common/Icon';
import './DiffViewer.css';

const api = window.electronAPI;

function toAbsolute(root, rel) {
  const sep = root.includes('\\') ? '\\' : '/';
  const cleanRoot = root.replace(/[\\/]+$/, '');
  const cleanRel = rel.replace(/^[\\/]+/, '').replace(/[\\/]+/g, sep);
  return `${cleanRoot}${sep}${cleanRel}`;
}

function parsePatch(diffText) {
  const lines = String(diffText || '').split('\n');
  const firstHunk = lines.findIndex((l) => l.startsWith('@@'));
  if (firstHunk === -1) return { header: '', hunks: [] };
  const header = lines.slice(0, firstHunk).join('\n');
  const hunks = [];
  let current = null;
  for (let i = firstHunk; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('@@')) {
      if (current) hunks.push(current.join('\n').replace(/\n+$/, ''));
      current = [line];
    } else if (current) {
      current.push(line);
    }
  }
  if (current) hunks.push(current.join('\n').replace(/\n+$/, ''));
  return { header, hunks };
}

export default function DiffViewer({ projectRoot, filePath, staged, onClose, onChanged }) {
  const [original, setOriginal] = useState('');
  const [modified, setModified] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [patch, setPatch] = useState({ header: '', hunks: [] });
  const [hunkBusy, setHunkBusy] = useState(-1);

  const isLight =
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-theme') === 'light';

  const load = async (isCancelled = () => false) => {
    setLoading(true);
    setError(null);
    try {
      // Original side is always the committed version (HEAD).
      const orig = await api.git.showFile(projectRoot, filePath, 'HEAD');
      let mod;
      if (staged) {
        // Staged diff compares HEAD with the index.
        mod = await api.git.showFile(projectRoot, filePath, ':0');
      } else {
        // Unstaged diff compares HEAD with the working tree.
        const abs = toAbsolute(projectRoot, filePath);
        const file = await api.fs.readFile(abs);
        mod = { success: true, content: file.content ?? '' };
      }
      const diffRes = await api.git.diff(projectRoot, filePath, { staged });
      if (isCancelled()) return;
      setOriginal(orig.success ? orig.content : '');
      setModified(mod.success ? mod.content : '');
      setPatch(diffRes && diffRes.success ? parsePatch(diffRes.diff) : { header: '', hunks: [] });
    } catch (err) {
      if (!isCancelled()) setError(err.message);
    } finally {
      if (!isCancelled()) setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    load(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [projectRoot, filePath, staged]);

  useEffect(() => {
    const handleEscape = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  const handleHunk = async (index) => {
    if (!api.git.stagePatch || hunkBusy !== -1) return;
    const patchText = `${patch.header}\n${patch.hunks[index]}\n`;
    setHunkBusy(index);
    setError(null);
    try {
      const res = await api.git.stagePatch(projectRoot, patchText, { reverse: !!staged });
      if (!res || !res.success) {
        setError((res && res.error) || 'Impossible d’appliquer ce bloc.');
        return;
      }
      await load();
      if (typeof onChanged === 'function') onChanged();
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setHunkBusy(-1);
    }
  };

  return (
    <div className="diffviewer-overlay" onClick={onClose}>
      <div className="diffviewer-modal" onClick={(e) => e.stopPropagation()}>
        <div className="diffviewer-header">
          <div className="diffviewer-title">
            <span className="diffviewer-label">{staged ? 'Indexé' : 'Arbre de travail'}</span>
            <span className="diffviewer-path" title={filePath}>{filePath}</span>
          </div>
          <button className="diffviewer-close" onClick={onClose} aria-label="Fermer"><Icon name="close" size={14} /></button>
        </div>
        <div className="diffviewer-body">
          {loading && <div className="diffviewer-status">Chargement du diff…</div>}
          {error && <div className="diffviewer-status error">{error}</div>}
          {!loading && (
            <div className="diffviewer-split">
              <div className="diffviewer-editor">
                <DiffEditor
                  original={original}
                  modified={modified}
                  language={detectLanguage(filePath)}
                  theme={isLight ? 'light' : 'vs-dark'}
                  options={{
                    readOnly: true,
                    renderSideBySide: true,
                    minimap: { enabled: false },
                    scrollBeyondLastLine: false,
                    automaticLayout: true,
                    fontSize: 13,
                    fontFamily: "'JetBrains Mono', 'Cascadia Code', monospace",
                    renderOverviewRuler: false,
                  }}
                />
              </div>
              {patch.hunks.length > 0 && (
                <div className="diffviewer-hunks">
                  <div className="diffviewer-hunks-head">
                    <span>Blocs de modifications ({patch.hunks.length})</span>
                    <span className="diffviewer-hunks-hint">
                      {staged ? 'Désindexer un bloc' : 'Indexer un bloc'}
                    </span>
                  </div>
                  <div className="diffviewer-hunks-list">
                    {patch.hunks.map((hunk, index) => (
                      <div className="diff-hunk" key={index}>
                        <pre className="diff-hunk-body">
                          {hunk.split('\n').slice(0, 12).map((line, idx) => (
                            <span
                              key={idx}
                              className={
                                line.startsWith('@@')
                                  ? 'hunk-at'
                                  : line.startsWith('+')
                                  ? 'hunk-add'
                                  : line.startsWith('-')
                                  ? 'hunk-del'
                                  : ''
                              }
                            >
                              {line}{'\n'}
                            </span>
                          ))}
                        </pre>
                        <button
                          type="button"
                          className="diff-hunk-btn"
                          onClick={() => handleHunk(index)}
                          disabled={hunkBusy !== -1}
                        >
                          {hunkBusy === index
                            ? 'Application…'
                            : staged
                            ? 'Désindexer ce bloc'
                            : 'Indexer ce bloc'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
