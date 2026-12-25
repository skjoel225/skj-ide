import { io } from 'socket.io-client';
import { fileService } from './fileService';
import { terminalService } from './terminalService';
import { isImageFile } from '../utils/imageUtils';

const CURSOR_COLORS = ['#e06c75', '#58b98a', '#d9a441', '#c586c0', '#56b6c2', '#d97757', '#8fbaff', '#e2b33d'];
const SELF_CURSOR_COLOR = '#4d8df0';

// Taille des tampons de rejeu (arrivée tardive d'un invité) et des messages
// relayés. Le backend Socket.IO accepte jusqu'à 50 Mo par message.
const HOST_BUFFER_LIMIT = 300000;
const MIRROR_BUFFER_LIMIT = 240000;
const SNAPSHOT_CHUNK = 16000;
const MIRROR_DATA_CHUNK = 32000;
const MIRROR_FLUSH_MS = 16;
const POINTER_THROTTLE_MS = 35;
const AGENT_TERMINAL_ID = 'skjcode-panel';

function normalizeCollabPath(p) {
  return String(p || '').replace(/\\/g, '/');
}

function baseName(p) {
  const parts = String(p || '').split(/[\\/]/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
}

// Clé du tampon reçu côté invité (miroir de la session de l'hôte).
function mirrorKey(channel, terminalId) {
  return channel === 'agent' ? 'agent' : `term:${terminalId}`;
}

// Clé du tampon capturé côté hôte (sortie PTY locale).
function captureKey(channel, terminalId) {
  return `${channel}:${terminalId}`;
}

class CollaborationService {
  constructor() {
    this.socket = null;
    this.isHost = false;
    this.roomId = null;
    this.listeners = new Map();
    this.pendingRequests = new Map();
    this.requestIdCounter = 0;
    this.guests = new Map(); // guestId -> { username, permission: 'read' | 'write' }
    this.username = '';
    this.isConnected = false;

    // Présence, curseurs distants, chat et terminal partagé (ancien mode).
    this.peers = new Map(); // userId -> { userId, username, color }
    this.userColors = new Map();
    this.remoteCursors = new Map(); // userId -> { userId, username, color, path, position, selection, updatedAt }
    this.chatMessages = [];
    this.sharedTerminal = { text: '', from: '', userId: '', updatedAt: 0 };
    this.terminalSharing = false;

    // ─── Miroir de session (hôte → invités) ──────────────────────────
    // Pointeurs distants affichés partout dans la fenêtre (coordonnées 0..1).
    this.remotePointers = new Map(); // userId -> { userId, username, color, x, y, downAt, updatedAt }

    // État publié par l'hôte (onglets terminal, terminal actif, nom du projet).
    this.hostTerminalState = { terminals: [], activeTerminal: null, activeView: 'terminal' };
    this.hostProjectName = '';
    // Dernier état reçu par un invité.
    this.hostMirrorState = null;

    // Tampons de sortie PTY de l'hôte, toujours alimentés (même avant la
    // création d'une session) pour pouvoir envoyer un instantané complet.
    this.hostCaptureBuffers = new Map();
    // Dimensions (colonnes/lignes) des xterm de l'hôte : envoyées aux invités
    // pour que leur grille miroir soit identique (mise en page TUI exacte).
    this.hostDims = new Map(); // clé captureKey -> { cols, rows }
    this.remoteDims = new Map(); // clé miroir -> { cols, rows } reçues de l'hôte
    // Tampons reconstruits côté invité à partir des instantanés + flux live.
    this.mirrorBuffers = new Map();
    this._pendingMirrorData = new Map();
    this._mirrorFlushTimer = null;
    this._captureBound = false;

    this._pointerHandler = null;
    this._pointerLast = null;
    this._pointerTimer = null;

    // WebRTC Peer Connections mapping: guestId -> RTCPeerConnection
    this.peerConnections = new Map();
    this.localStream = null;

    this._bindTerminalCapture();
  }

  /**
   * Capture la sortie de tous les PTY locaux. Côté hôte, ces tampons servent
   * d'instantané pour les invités ; en session, chaque morceau est relayé en
   * direct (regroupé par petits paquets pour limiter les messages).
   */
  _bindTerminalCapture() {
    if (this._captureBound) return;
    this._captureBound = true;

    terminalService.onData((id, data) => {
      if (!id || !data) return;
      const channel = id === AGENT_TERMINAL_ID ? 'agent' : 'terminal';
      const terminalId = channel === 'agent' ? AGENT_TERMINAL_ID : id;
      const chunk = String(data);
      this._appendHostCapture(channel, terminalId, chunk);
      if (this.isHost && this.roomId) this._queueMirrorData(channel, terminalId, chunk);
    });

    terminalService.onExit((id, code) => {
      if (!id) return;
      const channel = id === AGENT_TERMINAL_ID ? 'agent' : 'terminal';
      const terminalId = channel === 'agent' ? AGENT_TERMINAL_ID : id;
      const message = `\r\n\x1b[33m[Processus terminé — code ${code}]\x1b[0m\r\n`;
      this._appendHostCapture(channel, terminalId, message);
      if (this.isHost && this.roomId) this._queueMirrorData(channel, terminalId, message);
    });

    if (typeof window !== 'undefined') {
      // Un PTY est sur le point d'être (re)créé : le tampon précédent n'est
      // plus valable. On prévient aussi les invités (redémarrage SKJ Code...).
      window.addEventListener('skj:terminal-starting', (e) => {
        const id = e?.detail?.id;
        if (!id) return;
        const channel = id === AGENT_TERMINAL_ID ? 'agent' : 'terminal';
        const terminalId = channel === 'agent' ? AGENT_TERMINAL_ID : id;
        this.hostCaptureBuffers.delete(captureKey(channel, terminalId));
        if (this.isHost && this.socket && this.roomId) {
          this.socket.emit('cursor-move', {
            kind: 'mirror-reset',
            channel,
            terminalId,
          });
        }
      });
    }
  }

  _appendHostCapture(channel, terminalId, chunk) {
    const key = captureKey(channel, terminalId);
    const next = ((this.hostCaptureBuffers.get(key) || '') + chunk).slice(-HOST_BUFFER_LIMIT);
    this.hostCaptureBuffers.set(key, next);
  }

  /**
   * Appelé par chaque TerminalPane local quand son xterm change de taille
   * (fit). Côté hôte, les dimensions sont mémorisées puis diffusées aux
   * invités pour qu'ils calent leur grille miroir sur celle de l'hôte.
   */
  publishHostDims(terminalId, cols, rows) {
    if (!terminalId) return;
    const c = Math.round(Number(cols));
    const r = Math.round(Number(rows));
    if (!Number.isFinite(c) || !Number.isFinite(r) || c < 2 || r < 1) return;
    if (c > 500 || r > 400) return;
    const channel = terminalId === AGENT_TERMINAL_ID ? 'agent' : 'terminal';
    const id = channel === 'agent' ? AGENT_TERMINAL_ID : String(terminalId);
    const key = captureKey(channel, id);
    const previous = this.hostDims.get(key);
    if (previous && previous.cols === c && previous.rows === r) return;
    this.hostDims.set(key, { cols: c, rows: r });
    if (this.isHost && this.socket && this.roomId) {
      this._emitDims(channel, id, { cols: c, rows: r });
    }
  }

  _emitDims(channel, terminalId, dims) {
    if (!this.socket || !this.roomId || !dims) return;
    this.socket.emit('cursor-move', {
      kind: 'mirror-dims',
      channel: channel === 'agent' ? 'agent' : 'terminal',
      terminalId: channel === 'agent' ? AGENT_TERMINAL_ID : String(terminalId),
      cols: dims.cols,
      rows: dims.rows,
    });
  }

  _queueMirrorData(channel, terminalId, chunk) {
    if (!chunk) return;
    const key = captureKey(channel, terminalId);
    const pending = ((this._pendingMirrorData.get(key) || '') + chunk).slice(-60000);
    this._pendingMirrorData.set(key, pending);
    if (this._mirrorFlushTimer) return;
    this._mirrorFlushTimer = setTimeout(() => this._flushMirrorData(), MIRROR_FLUSH_MS);
  }

  _flushMirrorData() {
    this._mirrorFlushTimer = null;
    const pending = this._pendingMirrorData;
    this._pendingMirrorData = new Map();
    if (!this.isHost || !this.socket || !this.roomId) return;
    for (const [key, raw] of pending) {
      if (!raw) continue;
      const sep = key.indexOf(':');
      const channel = key.slice(0, sep);
      const terminalId = key.slice(sep + 1);
      for (let i = 0; i < raw.length; i += MIRROR_DATA_CHUNK) {
        this.socket.emit('cursor-move', {
          kind: 'mirror-data',
          channel,
          terminalId,
          data: raw.slice(i, i + MIRROR_DATA_CHUNK),
        });
      }
    }
  }

  _clearPendingMirrorData() {
    if (this._mirrorFlushTimer) {
      clearTimeout(this._mirrorFlushTimer);
      this._mirrorFlushTimer = null;
    }
    this._pendingMirrorData.clear();
  }

  connect() {
    if (this.socket) {
      if (!this.socket.connected) this.socket.connect();
      return this.socket;
    }

    // Connect to the backend. In dev the collaboration backend runs locally
    // on port 3000 (started by `npm run dev`); the packaged app uses the
    // hosted backend.
    const isDev = (import.meta.env?.DEV ?? false) || !window.electronAPI;
    const BACKEND_URL = isDev ? 'http://localhost:3000' : 'https://skj-ide.onrender.com';

    this.socket = io(BACKEND_URL);

    this.socket.on('connect', () => {
      this.isConnected = true;
      if (this.roomId) {
        // Reconnexion après une coupure : le socket a un nouvel identifiant,
        // il faut donc rejoindre à nouveau la salle côté serveur.
        const event = this.isHost ? 'create-room' : 'join-room';
        this.socket.emit(event, { roomId: this.roomId, username: this.username }, () => {
          if (!this.isHost && this.roomId && this.socket?.connected) {
            setTimeout(() => {
              if (this.roomId && !this.isHost && this.socket?.connected) {
                this.requestMirrorSnapshot();
                this.requestFileTree();
              }
            }, 120);
          }
        });
        this.emitChange('status', this.isHost ? 'hosting' : 'joined');
      } else {
        this.emitChange('status', 'connected');
      }
    });

    this.socket.on('connect_error', (err) => {
      this.isConnected = false;
      this.emitChange(
        'connect-error',
        err?.message || 'Unable to reach the collaboration server'
      );
    });

    this.socket.on('disconnect', () => {
      this.isConnected = false;
      this.emitChange('status', 'disconnected');
    });

    this.socket.on('guest-joined', (data) => {
      if (!data || !data.guestId || data.guestId === this.socket?.id) return;
      if (this.isHost) {
        this.guests.set(data.guestId, { username: data.username, permission: 'read' });
        this.emitChange('guests-updated', Array.from(this.guests.entries()));
        // Si l'invité a raté l'état ou si l'hôte vient de démarrer : renvoyer
        // l'état courant (les instantanés complets partent sur demande).
        setTimeout(() => {
          if (this.isHost && this.roomId) this._sendHostMirrorState();
        }, 150);
      }
      this._registerPeer(data.guestId, data.username || 'Invité');
      this.emitChange('participants', this.getParticipants());
      this.emitChange('guest-joined', data);
    });

    this.socket.on('guest-left', (data) => {
      const id = data && data.guestId;
      if (this.isHost) {
        this.guests.delete(id);
        this.emitChange('guests-updated', Array.from(this.guests.entries()));
      }
      this.peers.delete(id);
      this.remoteCursors.delete(id);
      this.remotePointers.delete(id);
      this.emitChange('participants', this.getParticipants());
      this.emitChange('remote-cursors', this.getRemoteCursors());
      this.emitChange('remote-pointers', this.getRemotePointers());
      this.emitChange('guest-left', id);
    });

    this.socket.on('host-disconnected', () => {
      this.emitChange('collab-notice', { type: 'error', message: "L'hôte a quitté la session de collaboration." });
      this.leaveRoom();
    });

    // --- Host Listeners ---
    this.socket.on('host-request-file-tree', async (data) => {
      if (!this.isHost) return;
      try {
        const currentRoot = window.collaborationRoot;
        if (!currentRoot) return;

        // Use the raw electron API so we bypass any proxy logic
        const tree = await window.electronAPI.fs.readDir(currentRoot);
        this.socket.emit('response-file-tree', { guestId: data.guestId, tree });
      } catch (e) {
        console.error(e);
      }
    });

    this.socket.on('host-request-file-content', async (data) => {
      if (!this.isHost) return;
      try {
        if (isImageFile(data.path)) {
          const { dataUrl } = await window.electronAPI.fs.readImage(data.path);
          this.socket.emit('response-file-content', { guestId: data.guestId, path: data.path, content: dataUrl, originalContent: dataUrl });
          return;
        }
        const { content } = await window.electronAPI.fs.readFile(data.path);
        this.socket.emit('response-file-content', { guestId: data.guestId, path: data.path, content, originalContent: content });
      } catch (e) {
        console.error(e);
        // Répondre même en cas d'échec pour ne pas laisser l'invité en attente.
        this.socket.emit('response-file-content', { guestId: data.guestId, path: data.path, content: '', originalContent: '' });
      }
    });

    this.socket.on('host-file-save', async (data) => {
      if (!this.isHost) return;
      const guest = this.guests.get(data.guestId);
      if (!guest || guest.permission !== 'write') {
        console.warn(`Blocked write attempt from ${guest ? guest.username : 'unknown'} (read-only)`);
        return; // Alternatively, emit an error back to the guest
      }
      try {
        await window.electronAPI.fs.writeFile(data.path, data.content);
        // Broadcast change
        this.socket.emit('file-edit', { path: data.path, content: data.content });
      } catch (e) {
        console.error(e);
      }
    });

    this.socket.on('host-file-action', async (data) => {
      if (!this.isHost) return;
      const guest = this.guests.get(data.guestId);
      if (!guest || guest.permission !== 'write') {
        console.warn(`Blocked file action attempt from ${guest ? guest.username : 'unknown'} (read-only)`);
        return;
      }
      try {
        if (data.action === 'createFile') {
          await window.electronAPI.fs.createFile(data.args[0]);
        } else if (data.action === 'createFolder') {
          await window.electronAPI.fs.createFolder(data.args[0]);
        } else if (data.action === 'rename') {
          await window.electronAPI.fs.rename(data.args[0], data.args[1]);
        } else if (data.action === 'delete') {
          await window.electronAPI.fs.delete(data.args[0], data.args[1]);
        }
        this.broadcastFileTree();
      } catch (e) {
        console.error(e);
      }
    });

    // --- Guest Listeners ---
    this.socket.on('guest-receive-file-tree', (data) => {
      const callback = this.pendingRequests.get('tree');
      if (callback) {
        callback(data.tree);
        this.pendingRequests.delete('tree');
      }
      this.emitChange('file-tree', data.tree);
    });

    this.socket.on('guest-receive-file-content', (data) => {
      const callback = this.pendingRequests.get(`read-${data.path}`);
      if (callback) {
        callback({ content: data.content, originalContent: data.originalContent });
        this.pendingRequests.delete(`read-${data.path}`);
      }
    });

    this.socket.on('sync-file-edit', (data) => {
      this.emitChange('file-edit', data);
    });

    this.socket.on('cursor-update', (data) => {
      this._handleRelay(data);
    });

    // --- WebRTC Relays ---
    this.socket.on('webrtc-peer-joined', async (data) => {
      if (!this.localStream) return;
      const { peerId } = data;
      const pc = this.createPeerConnection(peerId);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.socket.emit('webrtc-offer', { targetId: peerId, offer });
    });

    this.socket.on('webrtc-offer', async (data) => {
      if (!this.localStream) return;
      const { senderId, offer } = data;
      const pc = this.createPeerConnection(senderId);
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.socket.emit('webrtc-answer', { targetId: senderId, answer });
    });

    this.socket.on('webrtc-answer', async (data) => {
      if (!this.localStream) return;
      const { senderId, answer } = data;
      const pc = this.peerConnections.get(senderId);
      if (pc) {
        await pc.setRemoteDescription(new RTCSessionDescription(answer));
      }
    });

    this.socket.on('webrtc-ice-candidate', async (data) => {
      if (!this.localStream) return;
      const { senderId, candidate } = data;
      const pc = this.peerConnections.get(senderId);
      if (pc) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      }
    });
  }

  updateGuestPermission(guestId, permission) {
    if (!this.isHost) return;
    const guest = this.guests.get(guestId);
    if (guest) {
      guest.permission = permission;
      this.guests.set(guestId, guest);
      this.emitChange('guests-updated', Array.from(this.guests.entries()));
      // Optional: notify guest about permission change
    }
  }

  async broadcastFileTree() {
    if (!this.isHost || !window.collaborationRoot) return;
    try {
      const tree = await window.electronAPI.fs.readDir(window.collaborationRoot);
      this.socket.emit('sync-file-tree', { tree });
    } catch (e) {
      console.error(e);
    }
  }

  generateCode() {
    return Math.random().toString(36).substring(2, 10).toUpperCase();
  }

  /**
   * Emit an event and wait for its acknowledgement, with a timeout and
   * connection-error handling. Resolves with the server response or null.
   * Without this, a missing/unreachable backend makes the UI hang forever.
   */
  emitWithAck(event, payload, timeoutMs = 6000) {
    return new Promise((resolve) => {
      if (!this.socket) {
        resolve(null);
        return;
      }

      let settled = false;
      let timer = null;

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        if (this.socket) {
          this.socket.off('connect_error', onFail);
          this.socket.off('disconnect', onFail);
        }
      };
      const finish = (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };
      const onFail = () => finish(null);

      timer = setTimeout(() => finish(null), timeoutMs + 500);
      this.socket.once('connect_error', onFail);
      this.socket.once('disconnect', onFail);

      this.socket.timeout(timeoutMs).emit(event, payload, (err, response) => {
        if (err) {
          finish(null);
          return;
        }
        finish(response || null);
      });
    });
  }

  async createRoom(projectRoot, username) {
    this.connect();
    this.username = username;
    const code = this.generateCode();

    const response = await this.emitWithAck('create-room', { roomId: code, username });

    if (response && response.success) {
      this.isHost = true;
      this.roomId = code;
      this.guests.clear();
      window.collaborationRoot = projectRoot;
      this.hostProjectName = baseName(projectRoot);
      this._resetCollabState();
      this.emitChange('status', 'hosting');
      this.emitChange('room', { roomId: code, isHost: true, username: this.username });
      this.emitChange('participants', this.getParticipants());
      this._startPointerBroadcast();
      this._sendHostMirrorState();
      return code;
    }
    return null;
  }

  async joinRoom(code, username) {
    this.connect();
    this.username = username;

    const response = await this.emitWithAck('join-room', { roomId: code, username });

    if (response && response.success) {
      this.isHost = false;
      this.roomId = code;
      this._resetCollabState();
      this.emitChange('status', 'joined');
      this.emitChange('room', { roomId: code, isHost: false, username: this.username });
      this.emitChange('participants', this.getParticipants());
      this._startPointerBroadcast();
      // Demander un instantané complet de la session de l'hôte (terminal +
      // SKJ Code) une fois que le serveur a bien enregistré l'invité.
      setTimeout(() => {
        if (this.roomId && !this.isHost && this.socket?.connected) {
          this.requestMirrorSnapshot();
        }
      }, 120);
      return true;
    }
    return false;
  }

  leaveRoom() {
    this._stopPointerBroadcast();
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.isHost = false;
    this.roomId = null;
    this.username = '';
    window.collaborationRoot = null;
    this.hostProjectName = '';
    this._resetCollabState();
    this.emitChange('status', 'idle');
    this.emitChange('room', null);
  }

  _resetCollabState() {
    this.peers.clear();
    this.remoteCursors.clear();
    this.remotePointers.clear();
    this.chatMessages = [];
    this.sharedTerminal = { text: '', from: '', userId: '', updatedAt: 0 };
    this.terminalSharing = false;
    this.guests.clear();
    this.mirrorBuffers.clear();
    this.remoteDims.clear();
    this.hostMirrorState = null;
    this._clearPendingMirrorData();
    this.emitChange('mirror-dims', null);
    this.emitChange('remote-cursors', []);
    this.emitChange('remote-pointers', []);
    this.emitChange('participants', this.getParticipants());
    this.emitChange('shared-terminal', this.sharedTerminal);
    this.emitChange('terminal-sharing', false);
    this.emitChange('mirror-state', this.getHostMirrorState());
  }

  // ─── Présence, curseurs, chat & terminal partagé ────────────────────
  colorFor(userId) {
    if (!userId) return CURSOR_COLORS[0];
    if (userId === this.socket?.id) return SELF_CURSOR_COLOR;
    if (!this.userColors.has(userId)) {
      const index = this.userColors.size % CURSOR_COLORS.length;
      this.userColors.set(userId, CURSOR_COLORS[index]);
    }
    return this.userColors.get(userId);
  }

  _registerPeer(userId, username, color) {
    if (!userId) return false;
    if (this.socket && userId === this.socket.id) return false;
    const existing = this.peers.get(userId);
    const next = {
      userId,
      username: username || existing?.username || 'Collaborateur',
      color: color || existing?.color || this.colorFor(userId),
    };
    // Ne recrée l'objet que si quelque chose change (évite les rendus inutiles
    // à chaque mouvement de pointeur).
    if (
      existing &&
      existing.username === next.username &&
      existing.color === next.color
    ) {
      return false;
    }
    this.peers.set(userId, next);
    return !existing || existing.username !== next.username;
  }

  getParticipants() {
    const list = [
      {
        userId: 'self',
        username: this.username || 'Moi',
        color: SELF_CURSOR_COLOR,
        isSelf: true,
        isHost: this.isHost,
      },
    ];
    for (const peer of this.peers.values()) list.push({ ...peer, isSelf: false });
    // Inclure les invités connus de l'hôte même sans curseur encore reçu.
    if (this.isHost) {
      for (const [guestId, guest] of this.guests.entries()) {
        if (!list.some((p) => p.userId === guestId)) {
          list.push({
            userId: guestId,
            username: guest.username || 'Invité',
            color: this.colorFor(guestId),
            isSelf: false,
            permission: guest.permission,
          });
        }
      }
    }
    return list;
  }

  getRemoteCursors() {
    return Array.from(this.remoteCursors.values());
  }

  getRemotePointers() {
    return Array.from(this.remotePointers.values());
  }

  getChatMessages() {
    return this.chatMessages.slice();
  }

  getSharedTerminal() {
    return this.sharedTerminal;
  }

  getHostMirrorState() {
    return (
      this.hostMirrorState || {
        projectName: '',
        terminals: [],
        activeTerminal: null,
        activeView: 'terminal',
      }
    );
  }

  getMirrorBuffer(channel, terminalId) {
    return this.mirrorBuffers.get(mirrorKey(channel, terminalId)) || '';
  }

  getMirrorDims(channel, terminalId) {
    const dims = this.remoteDims.get(mirrorKey(channel, terminalId));
    return dims ? { ...dims } : null;
  }

  // ─── API miroir : hôte ─────────────────────────────────────────────
  publishHostTerminals(state) {
    const rawTerminals = Array.isArray(state?.terminals) ? state.terminals : [];
    const terminals = rawTerminals
      .filter((t) => t && t.id)
      .map((t) => ({ id: String(t.id), label: String(t.label || t.id) }));
    const activeTerminal =
      state?.activeTerminal && terminals.some((t) => t.id === state.activeTerminal)
        ? state.activeTerminal
        : terminals[0]?.id || null;
    this.hostTerminalState = {
      terminals,
      activeTerminal,
      activeView: state?.activeView || 'terminal',
    };
    if (this.isHost && this.socket && this.roomId) this._sendHostMirrorState();
  }

  _sendHostMirrorState() {
    if (!this.isHost || !this.socket || !this.roomId) return;
    const state = this.hostTerminalState;
    this.socket.emit('cursor-move', {
      kind: 'mirror-state',
      projectName: this.hostProjectName || baseName(window.collaborationRoot || ''),
      terminals: state.terminals,
      activeTerminal: state.activeTerminal,
      activeView: state.activeView,
      updatedAt: Date.now(),
    });
  }

  _sendSnapshotChannel(channel, terminalId, fullText) {
    if (!this.socket || !this.roomId) return;
    const text = String(fullText || '');
    const chunks = [];
    for (let i = 0; i < text.length; i += SNAPSHOT_CHUNK) {
      chunks.push(text.slice(i, i + SNAPSHOT_CHUNK));
    }
    if (chunks.length === 0) chunks.push('');
    chunks.forEach((chunk, index) => {
      this.socket.emit('cursor-move', {
        kind: 'mirror-snapshot',
        channel,
        terminalId,
        data: chunk,
        reset: index === 0,
        last: index === chunks.length - 1,
      });
    });
  }

  sendHostMirrorSnapshot() {
    if (!this.isHost || !this.socket || !this.roomId) return;
    // Tout ce qui est en attente d'envoi est déjà inclus dans les tampons de
    // capture : on vide la file pour ne pas doubler les morceaux.
    this._clearPendingMirrorData();
    this._sendHostMirrorState();
    // Les dimensions de la grille de l'hôte partent AVANT les instantanés :
    // l'invité redimensionne son xterm puis rejoue la sortie sans décalage.
    for (const [key, dims] of this.hostDims.entries()) {
      const sep = key.indexOf(':');
      const channel = key.slice(0, sep);
      const terminalId = key.slice(sep + 1);
      if (channel === 'agent' || this.hostTerminalState.terminals.some((t) => t.id === terminalId)) {
        this._emitDims(channel, terminalId, dims);
      }
    }
    this._sendSnapshotChannel(
      'agent',
      AGENT_TERMINAL_ID,
      this.hostCaptureBuffers.get(captureKey('agent', AGENT_TERMINAL_ID)) || ''
    );
    for (const term of this.hostTerminalState.terminals) {
      this._sendSnapshotChannel(
        'terminal',
        term.id,
        this.hostCaptureBuffers.get(captureKey('terminal', term.id)) || ''
      );
    }
  }

  requestMirrorSnapshot() {
    if (this.socket && this.roomId && !this.isHost) {
      this.socket.emit('cursor-move', { kind: 'mirror-request' });
    }
  }

  _handleMirrorInput(data) {
    if (!this.isHost) return;
    const channel = data.channel === 'agent' ? 'agent' : data.channel === 'terminal' ? 'terminal' : null;
    if (!channel) return;
    const terminalId = channel === 'agent' ? AGENT_TERMINAL_ID : String(data.terminalId || '');
    if (channel === 'terminal' && !this.hostTerminalState.terminals.some((t) => t.id === terminalId)) {
      return;
    }
    const payload = String(data.data || '').slice(0, 16000);
    if (!payload) return;
    try {
      terminalService.input(terminalId, payload);
    } catch {
      // PTY absent / déjà fermé : on ignore.
    }
  }

  // ─── API miroir : invité ───────────────────────────────────────────
  sendMirrorInput(channel, terminalId, data) {
    if (!this.socket || !this.roomId || this.isHost) return;
    const payload = String(data || '');
    if (!payload) return;
    const targetId = channel === 'agent' ? AGENT_TERMINAL_ID : String(terminalId || '');
    if (!targetId) return;
    this.socket.emit('cursor-move', {
      kind: 'mirror-input',
      channel: channel === 'agent' ? 'agent' : 'terminal',
      terminalId: targetId,
      data: payload.slice(0, 16000),
    });
  }

  // ─── Pointeurs globaux (toute la fenêtre) ──────────────────────────
  _startPointerBroadcast() {
    this._stopPointerBroadcast();
    if (typeof window === 'undefined') return;
    this._pointerHandler = (e) => {
      if (!this.socket || !this.roomId) return;
      if (e.clientX == null || e.clientY == null) return;
      const x = Math.min(1, Math.max(0, e.clientX / Math.max(1, window.innerWidth)));
      const y = Math.min(1, Math.max(0, e.clientY / Math.max(1, window.innerHeight)));
      this._pointerLast = {
        x,
        y,
        down: e.type === 'pointerdown' || !!this._pointerLast?.down,
      };
      if (this._pointerTimer) return;
      this._pointerTimer = setTimeout(() => {
        this._pointerTimer = null;
        if (!this.socket || !this.roomId) return;
        const p = this._pointerLast;
        this._pointerLast = null;
        if (!p) return;
        const payload = { kind: 'pointer', x: p.x, y: p.y };
        if (p.down) payload.down = true;
        this.socket.emit('cursor-move', payload);
      }, POINTER_THROTTLE_MS);
    };
    window.addEventListener('pointermove', this._pointerHandler, { passive: true, capture: true });
    window.addEventListener('pointerdown', this._pointerHandler, { passive: true, capture: true });
  }

  _stopPointerBroadcast() {
    if (this._pointerTimer) {
      clearTimeout(this._pointerTimer);
      this._pointerTimer = null;
    }
    this._pointerLast = null;
    if (typeof window !== 'undefined' && this._pointerHandler) {
      window.removeEventListener('pointermove', this._pointerHandler, true);
      window.removeEventListener('pointerdown', this._pointerHandler, true);
    }
    this._pointerHandler = null;
  }

  _handleRemotePointer(data) {
    const userId = data.userId;
    if (!userId) return;
    const x = Number(data.x);
    const y = Number(data.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const username = data.username || this.peers.get(userId)?.username || 'Collaborateur';
    const isNewPeer = this._registerPeer(userId, username, this.colorFor(userId));
    const existing = this.remotePointers.get(userId);
    const downAt = data.down ? Date.now() : existing?.downAt || 0;
    this.remotePointers.set(userId, {
      userId,
      username: this.peers.get(userId)?.username || username,
      color: this.colorFor(userId),
      x: Math.min(1, Math.max(0, x)),
      y: Math.min(1, Math.max(0, y)),
      downAt,
      updatedAt: Date.now(),
    });
    if (isNewPeer) this.emitChange('participants', this.getParticipants());
    this.emitChange('remote-pointers', this.getRemotePointers());
  }

  _handleRelay(data) {
    if (!data) return;
    const userId = data.userId;
    if (!userId) return;

    // ─── Pointeur global (miroir d'écran) ────────────────────────────
    if (data.kind === 'pointer') {
      this._handleRemotePointer(data);
      return;
    }

    // ─── Miroir de la session de l'hôte ──────────────────────────────
    if (data.kind === 'mirror-state') {
      if (this.isHost) return;
      const terminals = Array.isArray(data.terminals)
        ? data.terminals
            .filter((t) => t && t.id)
            .map((t) => ({ id: String(t.id), label: String(t.label || t.id) }))
        : [];
      const activeTerminal =
        data.activeTerminal && terminals.some((t) => t.id === data.activeTerminal)
          ? data.activeTerminal
          : terminals[0]?.id || null;
      this.hostMirrorState = {
        projectName: String(data.projectName || ''),
        terminals,
        activeTerminal,
        activeView: data.activeView || 'terminal',
        hostId: userId,
        updatedAt: Number(data.updatedAt) || Date.now(),
      };
      const username = data.username || 'Hôte';
      const isNewPeer = this._registerPeer(userId, username, data.color);
      if (isNewPeer) this.emitChange('participants', this.getParticipants());
      this.emitChange('mirror-state', this.getHostMirrorState());
      return;
    }

    if (data.kind === 'mirror-dims') {
      if (this.isHost) return;
      const channel = data.channel === 'agent' ? 'agent' : 'terminal';
      const terminalId = channel === 'agent' ? AGENT_TERMINAL_ID : String(data.terminalId || '');
      if (!terminalId) return;
      const cols = Math.round(Number(data.cols));
      const rows = Math.round(Number(data.rows));
      if (!Number.isFinite(cols) || !Number.isFinite(rows) || cols < 2 || rows < 1) return;
      if (cols > 500 || rows > 400) return;
      const dims = { cols, rows };
      this.remoteDims.set(mirrorKey(channel, terminalId), dims);
      this.emitChange('mirror-dims', { channel, terminalId, ...dims });
      return;
    }

    if (data.kind === 'mirror-snapshot') {
      if (this.isHost) return;
      const channel = data.channel === 'agent' ? 'agent' : 'terminal';
      const terminalId = channel === 'agent' ? AGENT_TERMINAL_ID : String(data.terminalId || '');
      if (!terminalId) return;
      const key = mirrorKey(channel, terminalId);
      if (data.reset) {
        this.mirrorBuffers.set(key, '');
        this.emitChange('mirror-reset', { channel, terminalId });
      }
      const chunk = String(data.data || '');
      if (chunk) {
        const next = ((this.mirrorBuffers.get(key) || '') + chunk).slice(-MIRROR_BUFFER_LIMIT);
        this.mirrorBuffers.set(key, next);
        this.emitChange('mirror-data', { channel, terminalId, data: chunk });
      }
      return;
    }

    if (data.kind === 'mirror-data') {
      if (this.isHost) return;
      const channel = data.channel === 'agent' ? 'agent' : 'terminal';
      const terminalId = channel === 'agent' ? AGENT_TERMINAL_ID : String(data.terminalId || '');
      if (!terminalId) return;
      const chunk = String(data.data || '');
      if (!chunk) return;
      const key = mirrorKey(channel, terminalId);
      const next = ((this.mirrorBuffers.get(key) || '') + chunk).slice(-MIRROR_BUFFER_LIMIT);
      this.mirrorBuffers.set(key, next);
      this.emitChange('mirror-data', { channel, terminalId, data: chunk });
      return;
    }

    if (data.kind === 'mirror-reset') {
      if (this.isHost) return;
      const channel = data.channel === 'agent' ? 'agent' : 'terminal';
      const terminalId = channel === 'agent' ? AGENT_TERMINAL_ID : String(data.terminalId || '');
      if (!terminalId) return;
      const key = mirrorKey(channel, terminalId);
      this.mirrorBuffers.set(key, '');
      this.emitChange('mirror-reset', { channel, terminalId });
      return;
    }

    if (data.kind === 'mirror-input') {
      this._handleMirrorInput(data);
      return;
    }

    if (data.kind === 'mirror-request') {
      if (this.isHost) this.sendHostMirrorSnapshot();
      return;
    }

    // ─── Chat, ancien flux terminal et curseurs d'éditeur ────────────
    if (data.kind === 'chat') {
      const text = String(data.text || '').trim().slice(0, 2000);
      if (!text) return;
      const message = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        userId,
        username: data.username || 'Collaborateur',
        color: this.colorFor(userId),
        text,
        time: Number(data.time) || Date.now(),
        isSelf: false,
      };
      this.chatMessages = [...this.chatMessages.slice(-149), message];
      if (this._registerPeer(userId, message.username, message.color)) {
        this.emitChange('participants', this.getParticipants());
      }
      this.emitChange('chat-message', message);
      return;
    }

    if (data.kind === 'terminal-data') {
      const chunk = String(data.data || '');
      if (!chunk) return;
      const username = data.username || 'Collaborateur';
      this.sharedTerminal = {
        text: (this.sharedTerminal.text + chunk).slice(-120000),
        from: username,
        userId,
        updatedAt: Date.now(),
      };
      if (this._registerPeer(userId, username, data.color)) {
        this.emitChange('participants', this.getParticipants());
      }
      this.emitChange('shared-terminal', this.sharedTerminal);
      return;
    }

    // Mise à jour de curseur (position + sélection dans le fichier).
    if (!data.path || !data.position) return;
    const cursor = {
      userId,
      username: data.username || 'Collaborateur',
      color: this.colorFor(userId),
      path: normalizeCollabPath(data.path),
      position: {
        lineNumber: Number(data.position.lineNumber) || 1,
        column: Number(data.position.column) || 1,
      },
      selection: data.selection || null,
      updatedAt: Date.now(),
    };
    this.remoteCursors.set(userId, cursor);
    const isNewPeer = this._registerPeer(userId, cursor.username, cursor.color);
    this.emitChange('remote-cursors', this.getRemoteCursors());
    if (isNewPeer) this.emitChange('participants', this.getParticipants());
  }

  sendChatMessage(text) {
    const clean = String(text || '').trim().slice(0, 2000);
    if (!clean || !this.socket || !this.roomId) return null;
    const time = Date.now();
    const message = {
      id: `${time}-${Math.random().toString(36).slice(2, 7)}`,
      userId: this.socket.id || 'self',
      username: this.username || 'Moi',
      color: SELF_CURSOR_COLOR,
      text: clean,
      time,
      isSelf: true,
    };
    this.chatMessages = [...this.chatMessages.slice(-149), message];
    this.emitChange('chat-message', message);
    this.socket.emit('cursor-move', { kind: 'chat', text: clean, time });
    return message;
  }

  sendTerminalData(terminalId, data) {
    if (!this.terminalSharing || !this.socket || !this.roomId || !data) return;
    const chunk = String(data).slice(0, 4000);
    if (!chunk) return;
    this.socket.emit('cursor-move', { kind: 'terminal-data', terminalId, data: chunk });
  }

  setTerminalSharing(enabled) {
    this.terminalSharing = !!enabled;
    this.emitChange('terminal-sharing', this.terminalSharing);
  }

  // --- API for Guest File Service ---
  requestFileTree() {
    return new Promise((resolve) => {
      this.pendingRequests.set('tree', resolve);
      this.socket.emit('request-file-tree', {});
    });
  }

  requestFileContent(path) {
    return new Promise((resolve) => {
      this.pendingRequests.set(`read-${path}`, resolve);
      this.socket.emit('request-file-content', { path });
    });
  }

  saveFile(path, content) {
    this.socket.emit('file-save', { path, content });
  }

  syncFileEdit(path, content) {
    if (this.socket && this.roomId) {
      this.socket.emit('file-edit', { path, content });
    }
  }

  performFileAction(action, args) {
    return new Promise((resolve) => {
      this.socket.emit('file-action', { action, args }, (res) => {
        resolve(res);
      });
    });
  }

  sendCursorMove(path, position, selection = null) {
    if (this.socket && this.roomId && path && position) {
      this.socket.emit('cursor-move', {
        kind: 'cursor',
        path: normalizeCollabPath(path),
        position,
        selection,
      });
    }
  }

  // --- API for Shared AI ---
  sendAIRequest(messages, sessionId) {
    if (this.socket && this.roomId && !this.isHost) {
      this.socket.emit('guest-ai-request', { messages, sessionId });
    }
  }

  // --- WebRTC Audio Logic ---
  async joinAudio() {
    if (!this.socket || !this.roomId) return;
    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.socket.emit('webrtc-join');
      this.emitChange('audio-status', 'joined');
    } catch (e) {
      console.error('Failed to get local audio', e);
      this.emitChange('audio-status', 'error');
    }
  }

  leaveAudio() {
    if (this.localStream) {
      this.localStream.getTracks().forEach(t => t.stop());
      this.localStream = null;
    }
    this.peerConnections.forEach((pc) => pc.close());
    this.peerConnections.clear();
    this.emitChange('audio-status', 'left');
    this.emitChange('remote-streams-updated', []); // Clear all streams
  }

  toggleMute() {
    if (this.localStream) {
      const audioTracks = this.localStream.getAudioTracks();
      if (audioTracks.length > 0) {
        audioTracks[0].enabled = !audioTracks[0].enabled;
        this.emitChange('audio-muted', !audioTracks[0].enabled);
      }
    }
  }

  createPeerConnection(peerId) {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
    });

    if (this.localStream) {
      this.localStream.getTracks().forEach(track => pc.addTrack(track, this.localStream));
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.socket.emit('webrtc-ice-candidate', { targetId: peerId, candidate: event.candidate });
      }
    };

    pc.ontrack = (event) => {
      this.emitChange('remote-stream-added', { peerId, stream: event.streams[0] });
    };

    this.peerConnections.set(peerId, pc);
    return pc;
  }

  onChange(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(callback);
    return () => this.listeners.get(event).delete(callback);
  }

  emitChange(event, data) {
    if (this.listeners.has(event)) {
      this.listeners.get(event).forEach(cb => cb(data));
    }
  }
}

export const collaborationService = new CollaborationService();
