import React, { useRef, useMemo } from 'react'
import { basename } from '../../utils/pathUtils'
import { detectLanguage } from '../../utils/languageDetector'
import { actionRegistry } from '../../services/actionRegistry'
import Icon from '../common/Icon'
import FileTypeIcon from '../common/FileTypeIcon'
import './TabBar.css'

const ACTION_ICONS = {
  'code.execInTerminal': 'play',
  'html.preview': 'openExternal',
}

export default function TabBar({ tabs, activeTab, onSelect, onClose }) {
  const scrollRef = useRef(null)

  const handleWheel = (e) => {
    if (scrollRef.current) {
      scrollRef.current.scrollLeft += e.deltaY
    }
  }

  // Determine actions based on active tab language
  const activeActions = useMemo(() => {
    if (!activeTab) return []

    // Check if it's an extension or normal file
    if (activeTab.startsWith('extension:')) return []

    const langId = detectLanguage(activeTab)
    return actionRegistry.getActionsForMenu('editor/title', { resourceLangId: langId })
  }, [activeTab])

  const actionContext = { filePath: activeTab }

  return (
    <div className="tabbar" role="tablist" aria-label="Open files">
      <div className="tabbar-scroll" ref={scrollRef} onWheel={handleWheel}>
        {tabs.map((tab) => {
          const name = tab.name || basename(tab.path)
          const isActive = tab.path === activeTab
          const isExtension = tab.type === 'extension' || String(tab.path).startsWith('extension:')
          return (
            <div
              key={tab.path}
              className={`tab ${isActive ? 'active' : ''} ${tab.isDirty ? 'dirty' : ''}`}
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelect(tab.path)}
              title={tab.path}
            >
              {isExtension ? (
                <span className="tab-ext-icon"><Icon name="extensions" size={14} strokeWidth={1.4} /></span>
              ) : (
                <FileTypeIcon name={name} size={14} />
              )}
              <span className="tab-name truncate">{name}</span>
              {tab.isDirty && (
                <span className="tab-dirty-dot" title="Unsaved changes" aria-label="Modified" />
              )}
              <button
                className="tab-close"
                onClick={(e) => { e.stopPropagation(); onClose(tab.path) }}
                title="Close tab"
                aria-label={`Close ${name}`}
              >
                <Icon name="close" size={12} strokeWidth={1.5} />
              </button>
            </div>
          )
        })}
      </div>
      <div className="tabbar-actions">
        {activeActions.map((action) => (
          <button
            key={action.command}
            className="editor-action-btn"
            title={action.title}
            onClick={() => actionRegistry.executeCommand(action.command, actionContext)}
          >
            <Icon name={ACTION_ICONS[action.command] || 'play'} size={15} strokeWidth={1.5} />
          </button>
        ))}
      </div>
    </div>
  )
}
