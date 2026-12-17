/**
 * stompSocket.ts - @stomp/stompjs STOMP-over-WebSocket client.
 * Exposes the same window.CollaboSocket API as the original static/js/collab-socket.js
 * so the existing whiteboard modules keep working without protocol changes.
 */
import { Client, IMessage, StompSubscription } from '@stomp/stompjs';
import { WS_URL } from '../lib/api';

type ConnectCallback = () => void;

let client: Client | null = null;
const connectCallbacks: ConnectCallback[] = [];
let heartbeatTimer: any = null;
let reconnectAttempts = 0;

function ensureClient(): Client {
  if (client) return client;
  client = new Client({
    brokerURL: WS_URL,
    reconnectDelay: 3000,
    heartbeatIncoming: 10000,
    heartbeatOutgoing: 10000,
    debug: () => {},
  });
  client.onConnect = () => {
    reconnectAttempts = 0;
    window.dispatchEvent(new CustomEvent('rt:connected'));
    connectCallbacks.forEach((cb) => {
      try {
        cb();
      } catch (err) {
        console.warn('CollaboDraw connect callback failed', err);
      }
    });
  };
  client.onWebSocketClose = () => {
    reconnectAttempts += 1;
    window.dispatchEvent(new CustomEvent('rt:disconnected'));
  };
  client.onStompError = () => {
    window.dispatchEvent(new CustomEvent('rt:disconnected'));
  };
  return client;
}

function connect(callback?: ConnectCallback) {
  const c = ensureClient();
  if (callback && !connectCallbacks.includes(callback)) {
    connectCallbacks.push(callback);
  }
  if (c.connected) {
    if (callback) {
      try {
        callback();
      } catch (err) {
        console.warn('CollaboDraw connect callback failed', err);
      }
    }
    return;
  }
  if (!c.active) {
    c.activate();
  }
}

function disconnect() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (client) {
    const c = client;
    client = null;
    connectCallbacks.length = 0;
    try {
      c.deactivate();
    } catch (_) {
      /* ignore */
    }
  }
  window.dispatchEvent(new CustomEvent('rt:disconnected'));
}

function sendJson(destination: string, body: any) {
  if (!client || !client.connected) return;
  client.publish({
    destination,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
}

function subscribe(destination: string, handler: (message: IMessage) => void): StompSubscription | { unsubscribe: () => void } {
  if (!client || !client.connected) return { unsubscribe: () => {} };
  return client.subscribe(destination, handler);
}

function parseFrame(message: IMessage): any {
  try {
    return JSON.parse(message.body);
  } catch (_) {
    return null;
  }
}

const CollaboSocket = {
  connect,
  disconnect,
  joinBoard(boardId: any) {
    sendJson(`/app/board/${boardId}/join`, {});
  },
  leaveBoard(boardId: any) {
    sendJson(`/app/board/${boardId}/leave`, {});
  },
  heartbeat(boardId: any) {
    sendJson(`/app/board/${boardId}/heartbeat`, {});
  },
  updateCursor(boardId: any, x: any, y: any, clientId?: any, displayName?: any) {
    sendJson(`/app/board/${boardId}/cursor`, {
      x: Number(x) || 0,
      y: Number(y) || 0,
      clientId: clientId || null,
      displayName: displayName || null,
    });
  },
  subscribeParticipants(boardId: any, handler: (items: any[], payload: any) => void) {
    return subscribe(`/topic/board.${boardId}.participants`, (message) => {
      const payload = parseFrame(message);
      if (payload && payload.type === 'participants') {
        handler(payload.items || [], payload);
      }
    });
  },
  subscribePresence(boardId: any, handler: (payload: any) => void) {
    return subscribe(`/topic/board.${boardId}.presence`, (message) => {
      const payload = parseFrame(message);
      if (payload && payload.type === 'presence') handler(payload);
    });
  },
  subscribeCursors(boardId: any, handler: (payload: any) => void) {
    return subscribe(`/topic/board.${boardId}.cursors`, (message) => {
      const payload = parseFrame(message);
      if (payload && payload.type === 'cursor') handler(payload);
    });
  },
  subscribeVersions(boardId: any, handler: (payload: any) => void) {
    return subscribe(`/topic/board.${boardId}.versions`, (message) => {
      const payload = parseFrame(message);
      if (payload && payload.type === 'version') handler(payload);
    });
  },
  subscribeElements(boardId: any, handler: (payload: any, meta: any) => void) {
    return subscribe(`/topic/board.${boardId}.elements`, (message) => {
      const payload = parseFrame(message);
      if (payload && payload.type === 'element') {
        handler(payload.payload || {}, payload.meta || {});
      }
    });
  },
  subscribeDashboard(userId: any, handler: (payload: any) => void) {
    if (!userId) return { unsubscribe: () => {} };
    return subscribe(`/topic/dashboard.${userId}.updates`, (message) => {
      const payload = parseFrame(message);
      if (payload) handler(payload);
    });
  },
  publishVersion(boardId: any, version: any) {
    sendJson(`/app/board/${boardId}/version`, version || {});
  },
  publishElement(boardId: any, elementEvent: any) {
    sendJson(`/app/board/${boardId}/element`, elementEvent || {});
  },
  startHeartbeat(boardId: any, intervalMs = 15000) {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(() => CollaboSocket.heartbeat(boardId), intervalMs);
  },
};

(window as any).CollaboSocket = CollaboSocket;
export default CollaboSocket;
