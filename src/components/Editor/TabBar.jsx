import React, { useRef, useMemo, useState } from 'react'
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

export default function TabBar({ tabs, activeTab, onSelect, onClose, onReorder }) {
  const scrollRef = useRef(null)
  const [dragPath, setDragPath] = useState(null)
  const [dropTarget, setDropTarget] = useState(null) // { path, side: 'before' | 'after' }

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

  const handleDragStart = (e, path) => {
    setDragPath(path)
    try {
      e.dataTransfer.setData('text/plain', path)
      e.dataTransfer.effectAllowed = 'move'
    } catch {
      // Ignore.
    }
  }

  const handleDragOver = (e, path) => {
    if (!dragPath || dragPath === path) return
    e.preventDefault()
    try {
      e.dataTransfer.dropEffect = 'move'
    } catch {
      // Ignore.
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const side = e.clientX < rect.left + rect.width / 2 ? 'before' : 'after'
    setDropTarget((prev) => {
      if (prev && prev.path === path && prev.side === side) return prev
      return { path, side }
    })
  }

  const handleDrop = (e, path) => {
    e.preventDefault()
    e.stopPropagation()
    const source = dragPath
    const target = dropTarget
    setDragPath(null)
    setDropTarget(null)
    if (!source || !path || source === path) return
    const side = target && target.path === path ? target.side : 'before'
    onReorder?.(source, path, side)
  }

  const handleDragEnd = () => {
    setDragPath(null)
    setDropTarget(null)
  }

  return (
    <div className="tabbar" role="tablist" aria-label="Open files">
      <div className="tabbar-scroll" ref={scrollRef} onWheel={handleWheel}>
        {tabs.map((tab) => {
          const name = tab.name || basename(tab.path)
          const isActive = tab.path === activeTab
          const isExtension = tab.type === 'extension' || String(tab.path).startsWith('extension:')
          const isCompare = tab.type === 'compare' || String(tab.path).startsWith('compare:')
          const isDropBefore = dropTarget && dropTarget.path === tab.path && dropTarget.side === 'before'
          const isDropAfter = dropTarget && dropTarget.path === tab.path && dropTarget.side === 'after'
          return (
            <div
              key={tab.path}
              className={`tab ${isActive ? 'active' : ''} ${tab.isDirty ? 'dirty' : ''} ${
                dragPath === tab.path ? 'dragging' : ''
              } ${isDropBefore ? 'drop-before' : ''} ${isDropAfter ? 'drop-after' : ''}`}
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelect(tab.path)}
              title={tab.path}
              draggable
              onDragStart={(e) => handleDragStart(e, tab.path)}
              onDragOver={(e) => handleDragOver(e, tab.path)}
              onDrop={(e) => handleDrop(e, tab.path)}
              onDragEnd={handleDragEnd}
            >
              {isCompare ? (
                <span className="tab-ext-icon"><Icon name="diff" size={13} strokeWidth={1.4} /></span>
              ) : isExtension ? (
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
