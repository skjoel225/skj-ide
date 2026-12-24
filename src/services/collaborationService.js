import { io } from 'socket.io-client';
import { fileService } from './fileService';

const CURSOR_COLORS = ['#e06c75', '#58b98a', '#d9a441', '#c586c0', '#56b6c2', '#d97757', '#8fbaff', '#e2b33d'];
const SELF_CURSOR_COLOR = '#4d8df0';

function normalizeCollabPath(p) {
  return String(p || '').replace(/\\/g, '/');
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

    // Présence, curseurs distants, chat et terminal partagé.
    this.peers = new Map(); // userId -> { userId, username, color }
    this.userColors = new Map();
    this.remoteCursors = new Map(); // userId -> { userId, username, color, path, position, selection, updatedAt }
    this.chatMessages = [];
    this.sharedTerminal = { text: '', from: '', userId: '', updatedAt: 0 };
    this.terminalSharing = false;
    
    // WebRTC Peer Connections mapping: guestId -> RTCPeerConnection
    this.peerConnections = new Map();
    this.localStream = null;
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
      this.emitChange('status', 'connected');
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
      this.emitChange('participants', this.getParticipants());
      this.emitChange('remote-cursors', this.getRemoteCursors());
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
        const { content } = await window.electronAPI.fs.readFile(data.path);
        this.socket.emit('response-file-content', { guestId: data.guestId, path: data.path, content, originalContent: content });
      } catch (e) {
        console.error(e);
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
      this._resetCollabState();
      window.collaborationRoot = projectRoot;
      this.emitChange('status', 'hosting');
      this.emitChange('room', { roomId: code, isHost: true, username: this.username });
      this.emitChange('participants', this.getParticipants());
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
      return true;
    }
    return false;
  }

  leaveRoom() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.isHost = false;
    this.roomId = null;
    this.username = '';
    window.collaborationRoot = null;
    this._resetCollabState();
    this.emitChange('status', 'idle');
    this.emitChange('room', null);
  }

  _resetCollabState() {
    this.peers.clear();
    this.remoteCursors.clear();
    this.chatMessages = [];
    this.sharedTerminal = { text: '', from: '', userId: '', updatedAt: 0 };
    this.terminalSharing = false;
    this.guests.clear();
    this.emitChange('remote-cursors', []);
    this.emitChange('participants', this.getParticipants());
    this.emitChange('shared-terminal', this.sharedTerminal);
    this.emitChange('terminal-sharing', false);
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
    if (!userId) return;
    if (this.socket && userId === this.socket.id) return;
    const existing = this.peers.get(userId) || {};
    this.peers.set(userId, {
      userId,
      username: username || existing.username || 'Collaborateur',
      color: color || existing.color || this.colorFor(userId),
    });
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

  getChatMessages() {
    return this.chatMessages.slice();
  }

  getSharedTerminal() {
    return this.sharedTerminal;
  }

  _handleRelay(data) {
    if (!data) return;
    const userId = data.userId;
    if (!userId) return;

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
      this._registerPeer(userId, message.username, message.color);
      this.emitChange('chat-message', message);
      this.emitChange('participants', this.getParticipants());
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
      this._registerPeer(userId, username, data.color);
      this.emitChange('shared-terminal', this.sharedTerminal);
      this.emitChange('participants', this.getParticipants());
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
    this._registerPeer(userId, cursor.username, cursor.color);
    this.emitChange('remote-cursors', this.getRemoteCursors());
    this.emitChange('participants', this.getParticipants());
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
