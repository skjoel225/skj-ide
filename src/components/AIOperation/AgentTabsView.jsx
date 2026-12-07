import React, { useState } from 'react';
import AgentSession from './AgentSession';
import './AgentTabsView.css';

export default function AgentTabsView(props) {
  const [sessions, setSessions] = useState(() => {
    const saved = localStorage.getItem('skj.agentSessions');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {}
    }
    return [{ id: 'session-1', name: 'Agent 1', messages: [] }];
  });
  const [activeSessionId, setActiveSessionId] = useState(() => {
    const saved = localStorage.getItem('skj.activeSessionId');
    return saved || 'session-1';
  });
  const [editSessionId, setEditSessionId] = useState(null);
  const [editName, setEditName] = useState('');

  // Auto-save sessions when they change
  React.useEffect(() => {
    localStorage.setItem('skj.agentSessions', JSON.stringify(sessions));
  }, [sessions]);

  // Auto-save active session ID
  React.useEffect(() => {
    localStorage.setItem('skj.activeSessionId', activeSessionId);
  }, [activeSessionId]);

  // Pick the smallest unused "Agent N" number so names stay unique even
  // after deleting an agent.
  const nextAgentNumber = () => {
    const used = new Set(
      sessions
        .map(s => {
          const match = /^Agent (\d+)$/.exec(s.name);
          return match ? Number(match[1]) : null;
        })
        .filter(n => n !== null)
    );
    let n = 1;
    while (used.has(n)) n++;
    return n;
  };

  const handleAddSession = () => {
    const newId = `session-${Date.now()}`;
    const newSession = {
      id: newId,
      name: `Agent ${nextAgentNumber()}`,
      messages: []
    };
    setSessions([...sessions, newSession]);
    setActiveSessionId(newId);
  };

  const handleUpdateSession = (id, updates) => {
    setSessions(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
  };

  const handleDeleteSession = (id) => {
    if (sessions.length <= 1) {
      window.alert('Vous devez garder au moins un agent.');
      return;
    }
    const target = sessions.find(s => s.id === id);
    const label = target ? `« ${target.name} »` : 'cet agent';
    if (!window.confirm(`Supprimer ${label} ? Sa conversation sera perdue.`)) return;

    const index = sessions.findIndex(s => s.id === id);
    const remaining = sessions.filter(s => s.id !== id);

    if (activeSessionId === id) {
      const next = remaining[Math.min(index, remaining.length - 1)];
      setActiveSessionId(next.id);
    }
    setSessions(remaining);
  };

  const handleClearSession = (id) => {
    if (window.confirm("Voulez-vous vraiment effacer l'historique de cet agent ?")) {
      handleUpdateSession(id, { messages: [] });
    }
  };

  const startRename = (session) => {
    setEditSessionId(session.id);
    setEditName(session.name);
  };

  const commitRename = () => {
    if (editSessionId && editName.trim()) {
      handleUpdateSession(editSessionId, { name: editName.trim() });
    }
    setEditSessionId(null);
  };

  const activeSession = sessions.find(s => s.id === activeSessionId) || sessions[0];

  return (
    <div className="agent-tabs-container">
      <div className="agent-tabs-header">
        <div className="agent-tabs-list">
          {sessions.map(s => (
            <div 
              key={s.id} 
              className={`agent-tab ${s.id === activeSessionId ? 'active' : ''}`}
              onClick={() => setActiveSessionId(s.id)}
              onDoubleClick={() => startRename(s)}
            >
              {editSessionId === s.id ? (
                <input 
                  type="text" 
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => e.key === 'Enter' && commitRename()}
                  autoFocus
                  className="agent-tab-input"
                />
              ) : (
                <span className="agent-tab-name" title="Double-clic pour renommer">{s.name}</span>
              )}
              <button
                type="button"
                className="agent-tab-delete"
                title="Supprimer cet agent"
                onClick={(e) => {
                  e.stopPropagation();
                  handleDeleteSession(s.id);
                }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <div className="agent-tabs-actions" style={{ display: 'flex', gap: '5px' }}>
          <button className="agent-tab-add" onClick={() => handleClearSession(activeSessionId)} title="Effacer la conversation de l'agent actif" style={{ fontSize: '14px', background: 'transparent', border: 'none', color: '#ff6b6b', cursor: 'pointer' }}>🗑️</button>
          <button className="agent-tab-add" onClick={handleAddSession} title="Nouvel Agent">+</button>
        </div>
      </div>
      
      <div className="agent-tabs-content">
        <AgentSession 
          key={activeSession.id} // key forces remount or isolates state per tab if needed, but it's better to pass it as props and rely on AgentSession state
          session={activeSession}
          onUpdateSession={handleUpdateSession}
          {...props} 
        />
      </div>
    </div>
  );
}
