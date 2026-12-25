import type { StudioSnapshot } from '@studio/shared';
import { studioUrl } from '../studio/studio-url.js';

export function isSnapshot(value: unknown): value is StudioSnapshot {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<StudioSnapshot>;
  return typeof state.generatedAt === 'string' && Array.isArray(state.agents) &&
    Array.isArray(state.roster) && Array.isArray(state.projects) && Boolean(state.settings);
}

export type StudioTransport = 'live' | 'polling' | 'offline';

interface StudioCallbacks {
  applySnapshot: (snapshot: StudioSnapshot) => void;
  setTransport: (transport: StudioTransport) => void;
  setError: (error: string | null) => void;
}

export function subscribeToStudio({ applySnapshot, setTransport, setError }: StudioCallbacks) {
  let disposed = false;
  let socket: WebSocket | undefined;
  let handshake: number | undefined;
  let lastMessage: number | undefined;
  let pendingPoll: AbortController | undefined;

  const cancelPoll = () => {
    pendingPoll?.abort();
    pendingPoll = undefined;
  };

  const poll = async () => {
    if (pendingPoll || disposed) return;
    const request = new AbortController();
    pendingPoll = request;
    try {
      const response = await fetch(studioUrl('/api/state'), {
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(4000)]),
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data: unknown = await response.json();
      if (!isSnapshot(data)) throw new Error('本地服务返回了无法识别的状态');
      if (request !== pendingPoll) return;
      applySnapshot(data);
      setTransport('polling');
      setError(null);
    } catch (err) {
      if (request !== pendingPoll) return;
      setTransport('offline');
      setError(err instanceof Error ? err.message : '无法连接本地工作室');
    } finally {
      if (request === pendingPoll) pendingPoll = undefined;
    }
  };

  const disconnect = (ws: WebSocket) => {
    if (socket !== ws) return;
    // A closing socket may never emit close. Release it before starting fallback.
    socket = undefined;
    window.clearTimeout(handshake);
    ws.onmessage = ws.onclose = ws.onerror = null;
    if (!disposed) {
      if (lastMessage !== undefined) setTransport('offline');
      lastMessage = undefined;
      void poll();
    }
    if (ws.readyState < WebSocket.CLOSING) ws.close();
  };

  const connect = () => {
    try {
      const address = new URL(studioUrl('/ws'), window.location.href);
      address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(address);
      socket = ws;
      handshake = window.setTimeout(() => disconnect(ws), 4000);
      ws.onmessage = (event) => {
        if (socket !== ws) return;
        try {
          const message = JSON.parse(event.data) as { type: string; snapshot?: StudioSnapshot };
          if (message.type === 'pong' && lastMessage !== undefined) lastMessage = Date.now();
          if (message.type !== 'snapshot' || !isSnapshot(message.snapshot)) return;
          window.clearTimeout(handshake);
          cancelPoll();
          lastMessage = Date.now();
          applySnapshot(message.snapshot);
          setTransport('live');
          setError(null);
        } catch {
          // Retain the latest readable state.
        }
      };
      ws.onclose = ws.onerror = () => disconnect(ws);
    } catch {
      void poll();
    }
  };

  connect();
  void poll();
  const timer = window.setInterval(() => {
    if (!socket) connect();
    if (socket && socket.readyState >= WebSocket.CLOSING) {
      disconnect(socket);
    } else if (lastMessage === undefined) {
      void poll();
    } else if (socket) {
      if (Date.now() - lastMessage > 12000) disconnect(socket);
      else if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ping' }));
    }
  }, 2500);

  return () => {
    disposed = true;
    cancelPoll();
    window.clearInterval(timer);
    if (socket) disconnect(socket);
  };
}
