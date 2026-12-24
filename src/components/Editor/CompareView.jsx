import React, { useState } from 'react'
import { DiffEditor } from '@monaco-editor/react'
import { detectLanguage } from '../../utils/languageDetector'
import Icon from '../common/Icon'
import './CompareView.css'

/**
 * Comparaison de deux fichiers (diff en lecture seule) ouverte comme un onglet.
 */
export default function CompareView({ compare, theme = 'dark', onClose }) {
  const [sideBySide, setSideBySide] = useState(true)
  const language = detectLanguage(compare?.leftPath || compare?.rightPath || '')
  const monacoTheme = theme === 'light' ? 'light' : 'vs-dark'

  return (
    <div className="compare-view">
      <div className="compare-header">
        <div className="compare-titles">
          <span className="compare-side">
            <span className="compare-tag">Original</span>
            <span className="compare-name truncate" title={compare?.leftPath}>{compare?.leftLabel || compare?.leftPath}</span>
          </span>
          <Icon name="chevronRight" size={12} />
          <span className="compare-side">
            <span className="compare-tag modified">Comparé</span>
            <span className="compare-name truncate" title={compare?.rightPath}>{compare?.rightLabel || compare?.rightPath}</span>
          </span>
        </div>
        <div className="compare-actions">
          <button
            type="button"
            className="compare-btn"
            onClick={() => setSideBySide((v) => !v)}
            title="Basculer entre la vue côte à côte et la vue en ligne"
          >
            {sideBySide ? 'Vue en ligne' : 'Vue côte à côte'}
          </button>
          <button
            type="button"
            className="compare-close"
            onClick={onClose}
            title="Fermer la comparaison"
            aria-label="Fermer la comparaison"
          >
            <Icon name="close" size={13} strokeWidth={1.6} />
          </button>
        </div>
      </div>
      <div className="compare-body">
        <DiffEditor
          original={compare?.leftContent ?? ''}
          modified={compare?.rightContent ?? ''}
          language={language}
          theme={monacoTheme}
          options={{
            readOnly: true,
            originalEditable: false,
            renderSideBySide: sideBySide,
            minimap: { enabled: false },
            fontSize: 13,
            scrollBeyondLastLine: false,
            automaticLayout: true,
            renderOverviewRuler: false,
            ignoreTrimWhitespace: false,
          }}
        />
      </div>
    </div>
  )
}
