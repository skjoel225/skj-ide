import React, { useEffect, useRef, useState } from 'react'
import { getLanguageLabel } from '../../utils/languageDetector'
import Icon from '../common/Icon'
import FileTypeIcon from '../common/FileTypeIcon'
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

  const errorCount = problems.filter((p) => p.severity === 8).length
  const warningCount = problems.filter((p) => p.severity === 4).length

  return (
    <div className="statusbar" role="status" aria-label="Status bar" ref={rootRef}>
      <div className="statusbar-left">
        <span className="statusbar-item statusbar-network" title={isOnline ? 'Online' : 'Offline'}>
          <span className={`statusbar-online-dot ${isOnline ? 'online' : 'offline'}`} />
          <span>{isOnline ? 'Online' : 'Offline'}</span>
        </span>

        {activeFile ? (
          <span className="statusbar-item statusbar-file" title={activeFile}>
            <FileTypeIcon name={activeFile.split(/[\\/]/).pop()} size={13} />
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
            <span className="sb-error">
              <Icon name="error" size={12} strokeWidth={1.6} /> {errorCount}
            </span>
            <span className="sb-warning">
              <Icon name="warning" size={12} strokeWidth={1.6} /> {warningCount}
            </span>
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
                    <span className="statusbar-dropdown-check">
                      {enc === encoding ? <Icon name="check" size={12} /> : null}
                    </span>
                    {enc}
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
                    <span className="statusbar-dropdown-check">
                      {item.value === eol ? <Icon name="check" size={12} /> : null}
                    </span>
                    {item.label}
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
