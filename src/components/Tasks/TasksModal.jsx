import React, { useEffect, useMemo, useRef, useState } from 'react'
import { taskService } from '../../services/taskService'
import Icon from '../common/Icon'
import './TasksModal.css'

export default function TasksModal({ projectRoot, onClose }) {
  const [tasks, setTasks] = useState([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef(null)
  const listRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    taskService.getTasks(projectRoot)
      .then((list) => { if (!cancelled) setTasks(list) })
      .catch(() => { if (!cancelled) setTasks([]) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [projectRoot])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return tasks
    return tasks.filter((t) =>
      t.label.toLowerCase().includes(q) || (t.detail || '').toLowerCase().includes(q)
    )
  }, [tasks, query])

  useEffect(() => {
    setSelected(0)
  }, [query])

  const run = (task) => {
    if (!task) return
    taskService.runTask(task)
    onClose()
  }

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelected((s) => Math.min(filtered.length - 1, s + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelected((s) => Math.max(0, s - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(filtered[selected])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  }

  useEffect(() => {
    const el = listRef.current?.querySelector('.tasks-item.selected')
    if (el) el.scrollIntoView({ block: 'nearest' })
  }, [selected])

  return (
    <div className="tasks-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="tasks-modal" role="dialog" aria-label="Run Task">
        <div className="tasks-header">
          <span className="tasks-title">Run Task</span>
          <input
            ref={inputRef}
            className="tasks-input"
            placeholder="Select a task to run…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <button className="tasks-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="tasks-list" ref={listRef}>
          {loading && <div className="tasks-empty">Loading tasks…</div>}
          {!loading && filtered.length === 0 && (
            <div className="tasks-empty">
              No tasks found. Add npm scripts to package.json or a .vscode/tasks.json file.
            </div>
          )}
          {!loading && filtered.map((task, i) => (
            <button
              key={task.id}
              className={`tasks-item ${i === selected ? 'selected' : ''}`}
              onMouseEnter={() => setSelected(i)}
              onClick={() => run(task)}
            >
              <span className="tasks-item-icon"><Icon name={task.type === 'npm' ? 'package' : 'settings'} size={14} strokeWidth={1.4} /></span>
              <span className="tasks-item-body">
                <span className="tasks-item-label">{task.label}</span>
                {task.detail && <span className="tasks-item-detail">{task.detail}</span>}
              </span>
              <span className="tasks-item-group">{task.group}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
