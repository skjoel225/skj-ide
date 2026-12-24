import React, { useState, useCallback } from 'react'
import { basename } from '../../utils/pathUtils'
import Icon from '../common/Icon'
import FileTypeIcon from '../common/FileTypeIcon'
import './FileTree.css'

const TREE_DRAG_MIME = 'application/x-skj-tree-path'

function normalize(p) {
  return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

// Single tree node (recursive)
function TreeNode({
  node,
  depth,
  selectedPath,
  onSelect,
  onOpen,
  onContextMenu,
  expandedPaths,
  onToggle,
  dragPath,
  dropTarget,
  onDragStartNode,
  onDragOverNode,
  onDropNode,
  onDragEndNode,
}) {
  const isExpanded = expandedPaths.has(node.path)
  const isSelected = selectedPath === node.path
  const isDropTarget = dropTarget === node.path

  const handleClick = (e) => {
    e.stopPropagation()
    onSelect(node.path)
    if (node.isDir) onToggle(node.path)
  }

  const handleDblClick = (e) => {
    e.stopPropagation()
    if (!node.isDir) onOpen(node)
  }

  const handleContextMenu = (e) => {
    e.preventDefault()
    e.stopPropagation()
    onSelect(node.path)
    onContextMenu(e, node)
  }

  const handleDragStart = (e) => {
    e.stopPropagation()
    try {
      e.dataTransfer.setData(TREE_DRAG_MIME, node.path)
      e.dataTransfer.setData('text/plain', node.path)
      e.dataTransfer.effectAllowed = 'move'
    } catch {
      // Ignore.
    }
    onDragStartNode?.(node.path)
  }

  const handleDragOver = (e) => {
    if (!node.isDir || !dragPath || dragPath === node.path) return
    const src = normalize(dragPath)
    const target = normalize(node.path)
    // Impossible de déplacer un dossier dans lui-même ou l'un de ses descendants.
    if (target === src || target.startsWith(src + '/')) return
    e.preventDefault()
    e.stopPropagation()
    try {
      e.dataTransfer.dropEffect = 'move'
    } catch {
      // Ignore.
    }
    onDragOverNode?.(node.path)
  }

  const handleDrop = (e) => {
    if (!node.isDir) return
    e.preventDefault()
    e.stopPropagation()
    let source = dragPath
    try {
      source = source || e.dataTransfer.getData(TREE_DRAG_MIME)
    } catch {
      // Ignore.
    }
    onDropNode?.(source, node.path)
  }

  return (
    <div className="tree-node-wrapper">
      <div
        className={`tree-node ${isSelected ? 'selected' : ''} ${node.isDir ? 'is-dir' : 'is-file'} ${
          dragPath === node.path ? 'dragging' : ''
        } ${isDropTarget ? 'drag-over' : ''}`}
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
        onClick={handleClick}
        onDoubleClick={handleDblClick}
        onContextMenu={handleContextMenu}
        draggable
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onDragEnd={() => onDragEndNode?.()}
        title={node.path}
        role="treeitem"
        aria-expanded={node.isDir ? isExpanded : undefined}
        aria-selected={isSelected}
      >
        {/* Expand/collapse arrow for directories */}
        {node.isDir ? (
          <span className={`tree-arrow ${isExpanded ? 'expanded' : ''}`}>
            <Icon name="chevronRight" size={11} strokeWidth={1.8} />
          </span>
        ) : (
          <span className="tree-arrow-spacer" />
        )}

        <FileTypeIcon
          name={node.name}
          isDir={node.isDir}
          isOpen={isExpanded}
          size={15}
          className="tree-icon"
        />
        <span className="tree-name truncate">{node.name}</span>
      </div>

      {/* Children (if directory and expanded) */}
      {node.isDir && isExpanded && node.children && (
        <div className="tree-children">
          {node.children.length === 0 ? (
            <div className="tree-empty" style={{ paddingLeft: `${(depth + 1) * 12 + 8}px` }}>
              Empty folder
            </div>
          ) : (
            node.children.map(child => (
              <TreeNode
                key={child.path}
                node={child}
                depth={depth + 1}
                selectedPath={selectedPath}
                onSelect={onSelect}
                onOpen={onOpen}
                onContextMenu={onContextMenu}
                expandedPaths={expandedPaths}
                onToggle={onToggle}
                dragPath={dragPath}
                dropTarget={dropTarget}
                onDragStartNode={onDragStartNode}
                onDragOverNode={onDragOverNode}
                onDropNode={onDropNode}
                onDragEndNode={onDragEndNode}
              />
            ))
          )}
        </div>
      )}
    </div>
  )
}

export default function FileTree({
  tree,
  selectedPath,
  onSelect,
  onOpen,
  onContextMenu,
  onRefresh,
  onMoveNode,
}) {
  const [expandedPaths, setExpandedPaths] = useState(new Set())
  const [dragPath, setDragPath] = useState(null)
  const [dropTarget, setDropTarget] = useState(null)

  const handleToggle = useCallback((path) => {
    setExpandedPaths(prev => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  const handleDragStartNode = useCallback((path) => {
    setDragPath(path)
  }, [])

  const handleDragOverNode = useCallback((path) => {
    setDropTarget(prev => (prev === path ? prev : path))
  }, [])

  const handleDragEndNode = useCallback(() => {
    setDragPath(null)
    setDropTarget(null)
  }, [])

  const handleDropNode = useCallback((sourcePath, targetDir) => {
    const source = sourcePath
    setDragPath(null)
    setDropTarget(null)
    if (!source || !targetDir || !onMoveNode) return
    const src = normalize(source)
    const target = normalize(targetDir)
    if (target === src || target.startsWith(src + '/')) return
    const name = basename(source)
    const parent = source.replace(/[\\/]+$/, '').split(/[\\/]/).slice(0, -1).join('/')
    if (normalize(parent) === target) return // déjà dans ce dossier
    const dest = `${targetDir.replace(/[\\/]+$/, '')}/${name}`
    onMoveNode(source, dest)
  }, [onMoveNode])

  if (!tree || tree.length === 0) {
    return (
      <div className="filetree-empty">
        <div className="filetree-empty-icon">
          <Icon name="folderOpen" size={26} strokeWidth={1.2} />
        </div>
        <div className="filetree-empty-text">No files</div>
      </div>
    )
  }

  return (
    <div className="filetree" role="tree">
      {tree.map(node => (
        <TreeNode
          key={node.path}
          node={node}
          depth={0}
          selectedPath={selectedPath}
          onSelect={onSelect}
          onOpen={onOpen}
          onContextMenu={onContextMenu}
          expandedPaths={expandedPaths}
          onToggle={handleToggle}
          dragPath={dragPath}
          dropTarget={dropTarget}
          onDragStartNode={handleDragStartNode}
          onDragOverNode={handleDragOverNode}
          onDropNode={handleDropNode}
          onDragEndNode={handleDragEndNode}
        />
      ))}
    </div>
  )
}
