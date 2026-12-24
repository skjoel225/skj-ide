import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Icon from '../common/Icon';
import FileTypeIcon from '../common/FileTypeIcon';
import './SearchPane.css';

const api = window.electronAPI;

export default function SearchPane({ projectRoot, roots = [], onOpenFile, onFilesChanged }) {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [showGlobs, setShowGlobs] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [regex, setRegex] = useState(false);
  const [include, setInclude] = useState('');
  const [exclude, setExclude] = useState('');
  const [results, setResults] = useState([]);
  const [truncated, setTruncated] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null);

  const options = useMemo(
    () => ({ caseSensitive, wholeWord, regex, include, exclude, maxResults: 2000 }),
    [caseSensitive, wholeWord, regex, include, exclude]
  );

  // Search every root of the workspace (multi-root support).
  const searchRoots = useMemo(() => {
    const list = Array.isArray(roots) && roots.length ? roots : (projectRoot ? [projectRoot] : []);
    return Array.from(new Set(list.filter(Boolean)));
  }, [roots, projectRoot]);

  const runSearch = useCallback(async () => {
    if (!query.trim() || searchRoots.length === 0) {
      setResults([]);
      setTruncated(false);
      setError(null);
      return;
    }
    setIsSearching(true);
    setError(null);
    try {
      const responses = await Promise.all(
        searchRoots.map((root) => api.fs.search(root, query, options))
      );
      setResults(responses.flatMap((res) => res.results || []));
      setTruncated(responses.some((res) => res.truncated));
    } catch (err) {
      setError(err.message);
      setResults([]);
    } finally {
      setIsSearching(false);
    }
  }, [query, searchRoots, options]);

  useEffect(() => {
    const timer = setTimeout(runSearch, 350);
    return () => clearTimeout(timer);
  }, [runSearch]);

  const groupedResults = useMemo(() => {
    const groups = {};
    for (const match of results) {
      if (!groups[match.path]) groups[match.path] = [];
      groups[match.path].push(match);
    }
    return groups;
  }, [results]);

  const getRelativePath = (fullPath, fallback) => {
    if (fallback) return fallback;
    if (searchRoots.length === 0) return fullPath;
    for (const root of searchRoots) {
      if (fullPath.toLowerCase().startsWith(root.toLowerCase())) {
        let rel = fullPath.substring(root.length);
        if (rel.startsWith('/') || rel.startsWith('\\')) rel = rel.substring(1);
        return rel;
      }
    }
    return fullPath;
  };

  const handleReplaceAll = async () => {
    if (!query.trim() || searchRoots.length === 0) return;
    const fileCount = Object.keys(groupedResults).length;
    if (fileCount === 0) return;
    const confirmed = window.confirm(
      `Remplacer toutes les occurrences dans ${fileCount} fichier(s) ?\n\n"${query}" → "${replacement}"`
    );
    if (!confirmed) return;

    setInfo('Remplacement en cours…');
    try {
      let totalReplacements = 0;
      const changedFiles = new Set();
      for (const root of searchRoots) {
        const res = await api.fs.replace(root, query, replacement, options);
        if (!res.success) {
          setError(res.error || 'Replace failed.');
          setInfo(null);
          return;
        }
        totalReplacements += res.totalReplacements || 0;
        for (const f of res.filesChanged || []) changedFiles.add(f);
      }
      setInfo(
        `${totalReplacements} occurrence(s) remplacée(s) dans ${changedFiles.size} fichier(s).`
      );
      if (onFilesChanged) onFilesChanged();
      await runSearch();
    } catch (err) {
      setError(err.message);
      setInfo(null);
    }
  };

  const renderMatch = (match) => {
    const line = match.content || '';
    const start = Math.max(0, (match.column || 1) - 1);
    const end = start + (match.match ? match.match.length : 0);
    if (!match.match || end > line.length) return line.trim();
    return (
      <>
        {line.slice(0, start)}
        <mark className="search-highlight">{line.slice(start, end)}</mark>
        {line.slice(end)}
      </>
    );
  };

  return (
    <div className="search-pane">
      <div className="search-pane-header">
        <span>SEARCH</span>
      </div>
      <div className="search-pane-body">
        <div className="search-form">
          <div className="search-input-row">
            <button
              className={`search-toggle ${showReplace ? 'active' : ''}`}
              title="Toggle replace"
              onClick={() => setShowReplace((v) => !v)}
            >
              <Icon name={showReplace ? 'chevronDown' : 'chevronRight'} size={12} strokeWidth={1.7} />
            </button>
            <input
              type="text"
              placeholder="Search in files..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="search-input"
              disabled={searchRoots.length === 0}
              title={searchRoots.length === 0 ? 'Open a folder first' : 'Type to search'}
            />
            <div className="search-toggles">
              <button
                className={`search-flag ${caseSensitive ? 'active' : ''}`}
                title="Match Case"
                onClick={() => setCaseSensitive((v) => !v)}
              >
                Aa
              </button>
              <button
                className={`search-flag ${wholeWord ? 'active' : ''}`}
                title="Match Whole Word"
                onClick={() => setWholeWord((v) => !v)}
              >
                ab
              </button>
              <button
                className={`search-flag ${regex ? 'active' : ''}`}
                title="Use Regular Expression"
                onClick={() => setRegex((v) => !v)}
              >
                .*
              </button>
              <button
                className={`search-flag ${showGlobs ? 'active' : ''}`}
                title="Include / exclude files"
                onClick={() => setShowGlobs((v) => !v)}
              >
                …
              </button>
            </div>
          </div>

          {showReplace && (
            <div className="search-input-row search-replace-row">
              <span className="search-replace-spacer" />
              <input
                type="text"
                placeholder="Replace with..."
                value={replacement}
                onChange={(e) => setReplacement(e.target.value)}
                className="search-input"
                disabled={searchRoots.length === 0}
              />
              <button
                className="search-replace-btn"
                title="Replace All"
                onClick={handleReplaceAll}
                disabled={searchRoots.length === 0 || results.length === 0}
              >
                Replace All
              </button>
            </div>
          )}

          {showGlobs && (
            <div className="search-globs">
              <input
                type="text"
                placeholder="files to include (e.g. src/**, *.js)"
                value={include}
                onChange={(e) => setInclude(e.target.value)}
                className="search-input"
              />
              <input
                type="text"
                placeholder="files to exclude (e.g. dist/**, *.min.js)"
                value={exclude}
                onChange={(e) => setExclude(e.target.value)}
                className="search-input"
              />
            </div>
          )}

          <div className="search-summary">
            {isSearching && <span>Searching…</span>}
            {!isSearching && query.trim() && (
              <span>
                {results.length} result{results.length !== 1 ? 's' : ''} in{' '}
                {Object.keys(groupedResults).length} file
                {Object.keys(groupedResults).length !== 1 ? 's' : ''}
                {truncated ? ' (truncated)' : ''}
              </span>
            )}
            {info && <span className="search-info">{info}</span>}
            {error && <span className="search-error">{error}</span>}
          </div>
        </div>

        <div className="search-results">
          {!isSearching && query.trim() && results.length === 0 && !error && (
            <div className="search-status">No results found.</div>
          )}

          {Object.keys(groupedResults).map((filePath) => (
            <div key={filePath} className="search-file-group">
              <div
                className="search-file-path"
                onClick={() => onOpenFile(filePath)}
                title={filePath}
              >
                <FileTypeIcon name={filePath.split(/[\\/]/).pop()} size={14} />
                <span className="search-file-name truncate">
                  {getRelativePath(filePath, groupedResults[filePath][0]?.relativePath)}
                </span>
                <span className="search-file-count">{groupedResults[filePath].length}</span>
              </div>
              <div className="search-matches">
                {groupedResults[filePath].map((match, i) => (
                  <div
                    key={`${match.line}-${match.column}-${i}`}
                    className="search-match"
                    onClick={() => onOpenFile(filePath, match.line)}
                    title={`Line ${match.line}, column ${match.column}`}
                  >
                    <span className="search-match-line">{match.line}</span>
                    <span className="search-match-content">{renderMatch(match)}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
