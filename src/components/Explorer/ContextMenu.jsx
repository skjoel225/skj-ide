import React, { useEffect, useRef } from 'react'
import Icon from '../common/Icon'
import './ContextMenu.css'

const MENU_ITEMS_FILE = [
  { id: 'open', label: 'Open', icon: 'folderOpen' },
  { id: 'compare', label: "Comparer avec l'onglet actif", icon: 'diff' },
  { id: 'rename', label: 'Rename', icon: 'edit' },
  { id: 'delete', label: 'Delete', icon: 'trash', danger: true },
  { type: 'separator' },
  { id: 'copy-path', label: 'Copy Path', icon: 'copy' },
  { type: 'separator' },
  { id: 'new-file', label: 'New File', icon: 'filePlus' },
  { id: 'new-folder', label: 'New Folder', icon: 'folderPlus' },
]

const MENU_ITEMS_DIR = [
  { id: 'new-file', label: 'New File', icon: 'filePlus' },
  { id: 'new-folder', label: 'New Folder', icon: 'folderPlus' },
  { type: 'separator' },
  { id: 'rename', label: 'Rename', icon: 'edit' },
  { id: 'delete', label: 'Delete', icon: 'trash', danger: true },
  { type: 'separator' },
  { id: 'copy-path', label: 'Copy Path', icon: 'copy' },
  { id: 'refresh', label: 'Refresh', icon: 'refresh' },
]

export default function ContextMenu({ x, y, node, onAction, onClose }) {
  const menuRef = useRef(null)
  const items = node?.isDir ? MENU_ITEMS_DIR : MENU_ITEMS_FILE

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        onClose()
      }
    }
    const handleEsc = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', handleOutsideClick)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [onClose])

  // Adjust position if menu goes off-screen
  const style = { top: y, left: x }
  if (menuRef.current) {
    const rect = menuRef.current.getBoundingClientRect()
    if (x + rect.width > window.innerWidth) style.left = x - rect.width
    if (y + rect.height > window.innerHeight) style.top = y - rect.height
  }

  return (
    <div
      className="context-menu fade-in"
      style={style}
      ref={menuRef}
      role="menu"
      aria-label="File context menu"
    >
      {items.map((item, idx) => {
        if (item.type === 'separator') {
          return <div key={`sep-${idx}`} className="context-separator" role="separator" />
        }
        return (
          <button
            key={item.id}
            className={`context-item ${item.danger ? 'danger' : ''}`}
            onClick={() => { onAction(item.id, node); onClose() }}
            role="menuitem"
          >
            <span className="context-icon"><Icon name={item.icon} size={14} strokeWidth={1.4} /></span>
            <span>{item.label}</span>
          </button>
        )
      })}
    </div>
  )
}
