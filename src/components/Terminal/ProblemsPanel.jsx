import React, { useMemo } from 'react';
import './ProblemsPanel.css';

const SEVERITY = {
  8: { icon: '✖', label: 'Error', className: 'sev-error' },
  4: { icon: '⚠', label: 'Warning', className: 'sev-warning' },
  2: { icon: 'ℹ', label: 'Info', className: 'sev-info' },
  1: { icon: '○', label: 'Hint', className: 'sev-hint' },
};

function relative(projectRoot, filePath) {
  if (!projectRoot || !filePath) return filePath;
  const normalizedRoot = projectRoot.replace(/\\/g, '/').replace(/\/$/, '');
  const normalized = filePath.replace(/\\/g, '/');
  // Windows paths are case-insensitive (Monaco lowercases the drive letter).
  if (normalized.toLowerCase().startsWith(normalizedRoot.toLowerCase() + '/')) {
    return normalized.slice(normalizedRoot.length + 1);
  }
  return normalized;
}

export default function ProblemsPanel({ problems = [], projectRoot, onOpenFile }) {
  const { grouped, counts } = useMemo(() => {
    const groups = {};
    const tally = { error: 0, warning: 0, info: 0, hint: 0 };
    for (const p of problems) {
      if (!groups[p.path]) groups[p.path] = [];
      groups[p.path].push(p);
      if (p.severity === 8) tally.error++;
      else if (p.severity === 4) tally.warning++;
      else if (p.severity === 2) tally.info++;
      else tally.hint++;
    }
    for (const path of Object.keys(groups)) {
      groups[path].sort((a, b) => b.severity - a.severity || a.line - b.line);
    }
    return { grouped: groups, counts: tally };
  }, [problems]);

  const paths = Object.keys(grouped);

  if (problems.length === 0) {
    return (
      <div className="problems-panel">
        <div className="problems-empty">No problems have been detected in the workspace.</div>
      </div>
    );
  }

  return (
    <div className="problems-panel">
      <div className="problems-summary">
        <span className="sev-error">✖ {counts.error}</span>
        <span className="sev-warning">⚠ {counts.warning}</span>
        <span className="sev-info">ℹ {counts.info}</span>
        {counts.hint > 0 && <span className="sev-hint">○ {counts.hint}</span>}
      </div>
      <div className="problems-list">
        {paths.map((path) => (
          <div key={path} className="problems-file-group">
            <div className="problems-file-header" title={path}>
              📄 {relative(projectRoot, path)}
              <span className="problems-file-count">{grouped[path].length}</span>
            </div>
            {grouped[path].map((p, i) => {
              const sev = SEVERITY[p.severity] || SEVERITY[2];
              return (
                <div
                  key={`${p.line}-${p.column}-${i}`}
                  className="problems-row"
                  onClick={() => onOpenFile && onOpenFile(path, p.line)}
                  title={`${sev.label}${p.source ? ` (${p.source})` : ''}: ${p.message}`}
                >
                  <span className={`problems-icon ${sev.className}`}>{sev.icon}</span>
                  <span className="problems-message">{p.message}</span>
                  {p.source && <span className="problems-source">[{p.source}]</span>}
                  <span className="problems-location">
                    Ln {p.line}, Col {p.column}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
