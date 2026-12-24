import React, { useEffect, useMemo, useRef, useState } from 'react'
import { basename } from '../../utils/pathUtils'
import Icon from '../common/Icon'
import './DebugPane.css'

const SCOPE_LABELS = {
  local: 'Locals',
  closure: 'Closure',
  global: 'Global',
  with: 'With',
  block: 'Block',
  module: 'Module',
  script: 'Script',
  catch: 'Catch',
}

export default function DebugPane({
  projectRoot,
  status,
  pausedReason,
  callFrames = [],
  output = [],
  configs = [],
  configName = '',
  onConfigChange,
  onStart,
  onStop,
  onResume,
  onPause,
  onStepOver,
  onStepInto,
  onStepOut,
  onOpenFrame,
  breakpoints = {},
  onRemoveBreakpoint,
  onEvaluate,
  onClearOutput,
  configError = '',
}) {
  const [scopeIndex, setScopeIndex] = useState(0)
  const [variables, setVariables] = useState([])
  const [loadingVariables, setLoadingVariables] = useState(false)
  const [expression, setExpression] = useState('')
  const outputRef = useRef(null)

  const topFrame = callFrames[0]
  const scopes = topFrame?.scopes || []

  useEffect(() => {
    setScopeIndex(0)
  }, [topFrame?.id])

  useEffect(() => {
    if (!topFrame || scopes.length === 0) {
      setVariables([])
      return
    }
    const scope = scopes[Math.min(scopeIndex, scopes.length - 1)]
    if (!scope?.objectId || !window.electronAPI?.debug?.properties) {
      setVariables([])
      return
    }
    let cancelled = false
    setLoadingVariables(true)
    window.electronAPI.debug
      .properties(scope.objectId)
      .then((props) => {
        if (!cancelled) setVariables(props || [])
      })
      .finally(() => {
        if (!cancelled) setLoadingVariables(false)
      })
    return () => {
      cancelled = true
    }
  }, [topFrame?.id, scopeIndex, scopes])

  useEffect(() => {
    if (outputRef.current) outputRef.current.scrollTop = outputRef.current.scrollHeight
  }, [output])

  const breakpointList = useMemo(() => {
    const rows = []
    for (const [filePath, lines] of Object.entries(breakpoints)) {
      for (const line of lines) rows.push({ filePath, line })
    }
    return rows.sort((a, b) => a.filePath.localeCompare(b.filePath) || a.line - b.line)
  }, [breakpoints])

  const submitExpression = (e) => {
    e.preventDefault()
    const value = expression.trim()
    if (!value) return
    setExpression('')
    onEvaluate?.(value, topFrame?.id)
  }

  const canStart = !!projectRoot && configs.length > 0 && status === 'idle'

  return (
    <div className="debug-pane">
      <div className="debug-header">
        <span>RUN AND DEBUG</span>
        {status !== 'idle' && (
          <span className={`debug-status-badge ${status}`}>{status}</span>
        )}
      </div>

      <div className="debug-pane-body">
        <div className="debug-start-row">
          <select
            className="debug-config-select"
            value={configName}
            onChange={(e) => onConfigChange?.(e.target.value)}
            disabled={status !== 'idle'}
            title="Launch configuration"
          >
            {configs.length === 0 && <option value="">No configuration</option>}
            {configs.map((c) => (
              <option key={c.name} value={c.name}>{c.name}</option>
            ))}
          </select>
          {status === 'idle' ? (
            <button className="debug-start-btn" onClick={onStart} disabled={!canStart} title="Start Debugging (F5)">
              <Icon name="play" size={10} /> Start
            </button>
          ) : (
            <button className="debug-stop-btn" onClick={onStop} title="Stop (Shift+F5)">
              <Icon name="stop" size={10} /> Stop
            </button>
          )}
        </div>

        {configs.length === 0 && (
          <div className="debug-hint">
            {configError || 'Add a .vscode/launch.json file with a Node.js configuration to start debugging.'}
          </div>
        )}

        {status !== 'idle' && (
          <div className="debug-controls">
            {status === 'paused' ? (
              <button onClick={onResume} title="Continue (F5)"><Icon name="play" size={12} /></button>
            ) : (
              <button onClick={onPause} title="Pause (F6)"><Icon name="pause" size={12} /></button>
            )}
            <button onClick={onStepOver} disabled={status !== 'paused'} title="Step Over (F10)"><Icon name="stepOver" size={13} /></button>
            <button onClick={onStepInto} disabled={status !== 'paused'} title="Step Into (F11)"><Icon name="stepInto" size={13} /></button>
            <button onClick={onStepOut} disabled={status !== 'paused'} title="Step Out (Shift+F11)"><Icon name="stepOut" size={13} /></button>
            <button onClick={onStop} title="Stop (Shift+F5)"><Icon name="stop" size={11} /></button>
          </div>
        )}

        {status === 'paused' && (
          <>
            <div className="debug-section-title">
              Call Stack
              {pausedReason && <span className="debug-reason">{pausedReason}</span>}
            </div>
            <div className="debug-callstack">
              {callFrames.length === 0 && <div className="debug-empty">No frames</div>}
              {callFrames.map((frame, index) => (
                <div
                  key={frame.id}
                  className={`debug-frame ${index === 0 ? 'active' : ''}`}
                  onClick={() => onOpenFrame?.(frame)}
                  title={`${frame.filePath}:${frame.line}`}
                >
                  <span className="debug-frame-fn">{frame.functionName}</span>
                  <span className="debug-frame-loc">
                    {frame.filePath ? `${basename(frame.filePath)}:${frame.line}` : ''}
                  </span>
                </div>
              ))}
            </div>

            <div className="debug-section-title">Variables</div>
            <div className="debug-scopes">
              {scopes.map((scope, index) => (
                <button
                  key={`${scope.type}-${index}`}
                  className={`debug-scope ${index === scopeIndex ? 'active' : ''}`}
                  onClick={() => setScopeIndex(index)}
                >
                  {SCOPE_LABELS[scope.type] || scope.name || scope.type}
                </button>
              ))}
            </div>
            <div className="debug-variables">
              {loadingVariables && <div className="debug-empty">Loading…</div>}
              {!loadingVariables && variables.length === 0 && (
                <div className="debug-empty">No variables</div>
              )}
              {!loadingVariables && variables.map((v) => (
                <div key={v.name} className="debug-variable" title={`${v.name}: ${v.value}`}>
                  <span className="debug-var-name">{v.name}</span>
                  <span className={`debug-var-value type-${v.type}`}>{v.value}</span>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="debug-section-title">
          Breakpoints
          <span className="debug-count">{breakpointList.length}</span>
        </div>
        <div className="debug-breakpoints">
          {breakpointList.length === 0 && (
            <div className="debug-empty">Click the gutter in the editor to add a breakpoint.</div>
          )}
          {breakpointList.map((bp) => (
            <div
              key={`${bp.filePath}:${bp.line}`}
              className="debug-breakpoint"
              title={`${bp.filePath}:${bp.line}`}
            >
              <span className="debug-breakpoint-dot" />
              <span className="debug-breakpoint-name">{basename(bp.filePath)}</span>
              <span className="debug-breakpoint-line">:{bp.line}</span>
              <button
                className="debug-breakpoint-remove"
                onClick={() => onRemoveBreakpoint?.(bp.filePath, bp.line)}
                title="Remove breakpoint"
              >×</button>
            </div>
          ))}
        </div>

        <div className="debug-section-title">
          Debug Console
          {output.length > 0 && (
            <button className="debug-clear" onClick={onClearOutput} title="Clear console">Clear</button>
          )}
        </div>
        <div className="debug-console" ref={outputRef}>
          {output.length === 0 && <div className="debug-empty">Debug output appears here.</div>}
          {output.map((entry, index) => (
            <div key={index} className={`debug-console-line level-${entry.level || 'log'}`}>
              {entry.text}
            </div>
          ))}
        </div>
        <form className="debug-console-input" onSubmit={submitExpression}>
          <span className="debug-prompt">›</span>
          <input
            type="text"
            value={expression}
            onChange={(e) => setExpression(e.target.value)}
            placeholder={status === 'paused' ? 'Evaluate expression…' : 'Start a session to evaluate'}
            disabled={status !== 'paused'}
          />
        </form>
      </div>
    </div>
  )
}
