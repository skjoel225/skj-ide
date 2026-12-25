import React, { useState } from 'react';
import Icon from '../common/Icon';

function extractCode(value) {
  const s = String(value || '').trim().toUpperCase();
  const match = /([A-Z0-9]{8})\s*$/.exec(s);
  if (match) return match[1];
  return s.replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

async function copyText(text) {
  try {
    if (window.electronAPI?.clipboard?.writeText) {
      await window.electronAPI.clipboard.writeText(text);
      return true;
    }
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export default function CollaborationModal({ type, code, initialCode, onClose, onJoin, onCreate }) {
  const [inputCode, setInputCode] = useState(initialCode || '');
  const [username, setUsername] = useState('');
  const [copied, setCopied] = useState('');
  const parsedCode = extractCode(inputCode);
  const inviteLink = code ? `skj-ide://join/${code}` : '';

  const copy = async (text, kind) => {
    await copyText(text);
    setCopied(kind);
    setTimeout(() => setCopied((c) => (c === kind ? '' : c)), 1800);
  };

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div 
        className="dialog-modal fade-in" 
        onClick={e => e.stopPropagation()}
        role="dialog"
      >
        {type === 'create-prompt' ? (
          <>
            <h2 className="dialog-title">Créer une session de collaboration</h2>
            <p className="dialog-message">
              Entrez votre nom avant de créer la session :
            </p>
            <div className="dialog-input-group" style={{ marginTop: '15px', marginBottom: '15px' }}>
              <input
                className="dialog-input"
                type="text"
                placeholder="ex. Alice"
                value={username}
                onChange={e => setUsername(e.target.value)}
                autoFocus
                onKeyDown={(e) => { if (e.key === 'Enter' && username.trim()) onCreate(username || 'Host'); }}
              />
            </div>
            <div className="dialog-actions">
              <button className="dialog-btn btn-cancel" onClick={onClose}>Annuler</button>
              <button 
                className="dialog-btn btn-confirm" 
                onClick={() => onCreate(username || 'Host')}
                disabled={!username.trim()}
              >
                Créer
              </button>
            </div>
          </>
        ) : type === 'create-success' ? (
          <>
            <h2 className="dialog-title">Session créée</h2>
            <p className="dialog-message">
              Partagez ce code (ou le lien d’invitation) avec vos collaborateurs :
            </p>
            <div style={{ padding: '14px', background: 'var(--bg-deeper, var(--bg-deep))', borderRadius: '6px', textAlign: 'center', marginTop: '14px', marginBottom: '10px' }}>
              <strong style={{ fontSize: '24px', letterSpacing: '2px', color: 'var(--text-accent)' }}>{code}</strong>
            </div>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '10px', flexWrap: 'wrap' }}>
              <button className="dialog-btn btn-cancel" style={{ flex: 1 }} onClick={() => copy(code, 'code')}>
                {copied === 'code' ? 'Code copié ✓' : 'Copier le code'}
              </button>
              <button className="dialog-btn btn-cancel" style={{ flex: 1 }} onClick={() => copy(inviteLink, 'link')} title={inviteLink}>
                {copied === 'link' ? 'Lien copié ✓' : "Copier le lien d'invitation"}
              </button>
            </div>
            <p className="dialog-message" style={{ fontSize: '12px', marginTop: 0, marginBottom: 10 }}>
              Les invités voient votre dossier, votre terminal et votre agent SKJ Code en direct. Ils peuvent écrire dans
              votre terminal et votre agent (exécuté avec votre configuration). Les modifications de fichiers restent en
              lecture seule par défaut (réglable dans Permissions).
            </p>
            <div className="dialog-actions">
              <button 
                className="dialog-btn btn-confirm" 
                onClick={() => {
                  copyText(code);
                  onClose();
                }}
              >
                Copier le code & fermer
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 className="dialog-title">Rejoindre une session</h2>
            <p className="dialog-message">
              Entrez le code à 8 caractères ou collez le lien d’invitation fourni par l’hôte. Vous verrez son dossier,
              son terminal et son agent SKJ Code en direct, et pourrez écrire dans son terminal et son agent.
            </p>
            <div className="dialog-input-group" style={{ marginTop: '15px', marginBottom: '10px' }}>
              <input
                className="dialog-input"
                type="text"
                placeholder="Code ou lien (ex. A1B2C3D4)"
                value={inputCode}
                onChange={e => setInputCode(e.target.value.toUpperCase())}
                maxLength={80}
                autoFocus
              />
              {inputCode.trim() && parsedCode.length === 8 && (
                <div style={{ fontSize: '11px', color: 'var(--text-success)', marginTop: '4px' }}>
                  Code reconnu : {parsedCode}
                </div>
              )}
            </div>
            <div className="dialog-input-group" style={{ marginBottom: '15px' }}>
              <input
                className="dialog-input"
                type="text"
                placeholder="Votre nom (ex. Bob)"
                value={username}
                onChange={e => setUsername(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && parsedCode.length === 8 && username.trim()) onJoin(parsedCode, username || 'Guest'); }}
              />
            </div>
            <div className="dialog-actions">
              <button className="dialog-btn btn-cancel" onClick={onClose}>Annuler</button>
              <button 
                className="dialog-btn btn-confirm" 
                onClick={() => onJoin(parsedCode, username || 'Guest')}
                disabled={parsedCode.length !== 8 || !username.trim()}
              >
                Rejoindre
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
