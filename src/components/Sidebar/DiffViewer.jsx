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

export default function DiffViewer({ projectRoot, filePath, staged, onClose }) {
  const [original, setOriginal] = useState('');
  const [modified, setModified] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const isLight =
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-theme') === 'light';

  useEffect(() => {
    let cancelled = false;

    async function load() {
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

        if (cancelled) return;
        setOriginal(orig.success ? orig.content : '');
        setModified(mod.success ? mod.content : '');
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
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

  return (
    <div className="diffviewer-overlay" onClick={onClose}>
      <div className="diffviewer-modal" onClick={(e) => e.stopPropagation()}>
        <div className="diffviewer-header">
          <div className="diffviewer-title">
            <span className="diffviewer-label">{staged ? 'Staged' : 'Working Tree'}</span>
            <span className="diffviewer-path" title={filePath}>{filePath}</span>
          </div>
          <button className="diffviewer-close" onClick={onClose} aria-label="Close"><Icon name="close" size={14} /></button>
        </div>
        <div className="diffviewer-body">
          {loading && <div className="diffviewer-status">Loading diff…</div>}
          {error && <div className="diffviewer-status error">{error}</div>}
          {!loading && !error && (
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
          )}
        </div>
      </div>
    </div>
  );
}
