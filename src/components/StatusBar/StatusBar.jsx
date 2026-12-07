import React, { useEffect, useRef, useState } from 'react'
import { getLanguageLabel } from '../../utils/languageDetector'
import './StatusBar.css'

const ENCODINGS = ['UTF-8', 'UTF-8 with BOM', 'UTF-16 LE']
const EOLS = [
  { value: 'LF', label: 'LF' },
  { value: 'CRLF', label: 'CRLF' },
]

export default function StatusBar({
  activeFile,
  cursorPosition,
  language,
  encoding,
  eol,
  onSetEncoding,
  onSetEol,
  indentation,
  problems = [],
  onShowProblems,
  isOnline = true,
}) {
  const [openMenu, setOpenMenu] = useState(null)
  const rootRef = useRef(null)

  useEffect(() => {
    if (!openMenu) return
    const handleClick = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpenMenu(null)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [openMenu])

  return (
    <div className="statusbar" role="status" aria-label="Status bar" ref={rootRef}>
      <div className="statusbar-left">
        <span className="statusbar-item statusbar-network" title={isOnline ? "Online" : "Offline"}>
          <span style={{ color: isOnline ? 'var(--text-color)' : '#e74c3c', marginRight: '4px' }}>●</span>
          {isOnline ? 'Online' : 'Offline'}
        </span>

        {activeFile ? (
          <span className="statusbar-item statusbar-file" title={activeFile}>
            <span className="statusbar-icon">📄</span>
            <span className="truncate">{activeFile.split(/[\\/]/).pop()}</span>
          </span>
        ) : (
          <span className="statusbar-item statusbar-brand">SKJ IDE</span>
        )}

        {problems.length > 0 && (
          <button
            className="statusbar-item statusbar-btn statusbar-problems"
            title="Show Problems"
            onClick={onShowProblems}
          >
            <span className="sb-error">✖ {problems.filter((p) => p.severity === 8).length}</span>
            <span className="sb-warning">⚠ {problems.filter((p) => p.severity === 4).length}</span>
          </button>
        )}
      </div>

      <div className="statusbar-right">
        {cursorPosition && (
          <span className="statusbar-item" title="Cursor position">
            Ln {cursorPosition.lineNumber}, Col {cursorPosition.column}
          </span>
        )}
        {language && (
          <span className="statusbar-item statusbar-lang" title="Language">
            {getLanguageLabel(language)}
          </span>
        )}

        {encoding && (
          <span className="statusbar-menu-wrap">
            <button
              className={`statusbar-item statusbar-btn ${openMenu === 'encoding' ? 'open' : ''}`}
              title="File encoding — click to change"
              disabled={!activeFile || !onSetEncoding}
              onClick={() => setOpenMenu(openMenu === 'encoding' ? null : 'encoding')}
            >
              {encoding}
            </button>
            {openMenu === 'encoding' && (
              <div className="statusbar-dropdown">
                {ENCODINGS.map((enc) => (
                  <button
                    key={enc}
                    className={`statusbar-dropdown-item ${enc === encoding ? 'current' : ''}`}
                    onClick={() => {
                      setOpenMenu(null)
                      if (enc !== encoding) onSetEncoding(enc)
                    }}
                  >
                    {enc === encoding ? '✓ ' : ''}{enc}
                  </button>
                ))}
              </div>
            )}
          </span>
        )}

        {eol && (
          <span className="statusbar-menu-wrap">
            <button
              className={`statusbar-item statusbar-btn ${openMenu === 'eol' ? 'open' : ''}`}
              title="End of line sequence — click to change"
              disabled={!activeFile || !onSetEol}
              onClick={() => setOpenMenu(openMenu === 'eol' ? null : 'eol')}
            >
              {eol}
            </button>
            {openMenu === 'eol' && (
              <div className="statusbar-dropdown">
                {EOLS.map((item) => (
                  <button
                    key={item.value}
                    className={`statusbar-dropdown-item ${item.value === eol ? 'current' : ''}`}
                    onClick={() => {
                      setOpenMenu(null)
                      if (item.value !== eol) onSetEol(item.value)
                    }}
                  >
                    {item.value === eol ? '✓ ' : ''}{item.label}
                  </button>
                ))}
              </div>
            )}
          </span>
        )}

        {indentation && (
          <span className="statusbar-item" title="Indentation">
            {indentation}
          </span>
        )}
      </div>
    </div>
  )
}
