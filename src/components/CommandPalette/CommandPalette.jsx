import React, { useEffect, useMemo, useRef, useState } from 'react'
import { commandService, formatKeybinding } from '../../services/commandService'
import Icon from '../common/Icon'
import './CommandPalette.css'

function fuzzyScore(text, query) {
  if (!query) return 0
  const source = text.toLowerCase()
  const needle = query.toLowerCase()
  let index = 0
  let score = 0
  let streak = 0

  for (const char of needle) {
    const found = source.indexOf(char, index)
    if (found === -1) return -1
    if (found === index) {
      streak += 1
      score += 2 + streak
    } else {
      streak = 0
      score += 1
      score -= Math.min(found - index, 5) * 0.1
    }
    index = found + 1
  }
  return score
}

export default function CommandPalette({ isOpen, onClose }) {
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef(null)

  const commands = useMemo(() => {
    if (!isOpen) return []
    const all = commandService.getCommands()
    if (!query.trim()) return all
    return all
      .map(command => ({
        command,
        score: fuzzyScore(`${command.category} ${command.title} ${command.id}`, query),
      }))
      .filter(item => item.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 200)
      .map(item => item.command)
  }, [isOpen, query])

  useEffect(() => {
    if (!isOpen) return
    setQuery('')
    setSelectedIndex(0)
    const timer = setTimeout(() => inputRef.current?.focus(), 30)
    return () => clearTimeout(timer)
  }, [isOpen])

  useEffect(() => {
    setSelectedIndex(0)
  }, [query])

  if (!isOpen) return null

  const runCommand = (command) => {
    if (!command) return
    onClose()
    // Let the palette close before running, so dialogs open cleanly.
    setTimeout(() => commandService.execute(command.id), 0)
  }

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex(index => Math.min(index + 1, commands.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex(index => Math.max(index - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      runCommand(commands[selectedIndex])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  }

  return (
    <div className="cmdpalette-overlay" onClick={onClose}>
      <div
        className="cmdpalette-modal fade-in"
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
      >
        <div className="cmdpalette-input-wrap">
          <span className="cmdpalette-icon"><Icon name="search" size={16} /></span>
          <input
            ref={inputRef}
            className="cmdpalette-input selectable"
            type="text"
            placeholder="Type a command…"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            autoComplete="off"
            spellCheck={false}
            aria-label="Search commands"
          />
          <kbd className="cmdpalette-esc">Esc</kbd>
        </div>

        <div className="cmdpalette-results" role="listbox">
          {commands.length === 0 && (
            <div className="cmdpalette-empty">No matching command.</div>
          )}
          {commands.map((command, index) => (
            <div
              key={command.id}
              className={`cmdpalette-item ${index === selectedIndex ? 'selected' : ''}`}
              onMouseEnter={() => setSelectedIndex(index)}
              onClick={() => runCommand(command)}
              role="option"
              aria-selected={index === selectedIndex}
            >
              <div className="cmdpalette-item-main">
                <span className="cmdpalette-category">{command.category}</span>
                <span className="cmdpalette-title">{command.title}</span>
              </div>
              {command.keybinding && (
                <span className="cmdpalette-keybinding">
                  {formatKeybinding(command.keybinding)}
                </span>
              )}
            </div>
          ))}
        </div>

        <div className="cmdpalette-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> naviguer</span>
          <span><kbd>Entrée</kbd> exécuter</span>
          <span><kbd>Échap</kbd> fermer</span>
        </div>
      </div>
    </div>
  )
}
