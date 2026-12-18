import { useCallback, useEffect, useState } from 'react';
import type { StudioSnapshot } from '@studio/shared';
import { studioUrl } from '../studio/studio-url.js';

function isSnapshot(value: unknown): value is StudioSnapshot {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<StudioSnapshot>;
  return typeof state.generatedAt === 'string' && Array.isArray(state.agents) &&
    Array.isArray(state.roster) && Array.isArray(state.projects) && Boolean(state.settings);
}

export function useStudioConnection() {
  const [snapshot, setSnapshot] = useState<StudioSnapshot | null>(null);
  const [transport, setTransport] = useState<'live' | 'polling' | 'offline'>('offline');
  const [error, setError] = useState<string | null>(null);

  const applySnapshot = useCallback((incoming: StudioSnapshot) => {
    setSnapshot((current) =>
      !current || incoming.generatedAt >= current.generatedAt ? incoming : current,
    );
  }, []);

  useEffect(() => {
    let disposed = false;
    let socket: WebSocket | undefined;
    let lastMessage = 0;
    let pollPending = false;
    const lifetime = new AbortController();

    const poll = async () => {
      if (pollPending || disposed) return;
      pollPending = true;
      try {
        const response = await fetch(studioUrl('/api/state'), {
          signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(4000)]),
          cache: 'no-store',
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data: unknown = await response.json();
        if (!isSnapshot(data)) throw new Error('本地服务返回了无法识别的状态');
        if (disposed || lastMessage) return;
        applySnapshot(data);
        setTransport('polling');
        setError(null);
      } catch (err) {
        if (disposed || lastMessage) return;
        setTransport('offline');
        setError(err instanceof Error ? err.message : '无法连接本地工作室');
      } finally {
        pollPending = false;
      }
    };

    const connect = () => {
      try {
        const address = new URL(studioUrl('/ws'), window.location.href);
        address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(address);
        socket = ws;
        const handshake = window.setTimeout(() => {
          if (!lastMessage) ws.close();
        }, 4000);
        ws.onmessage = (event) => {
          if (disposed) return;
          try {
            const message = JSON.parse(event.data) as { type: string; snapshot?: StudioSnapshot };
            if (message.type === 'pong' && lastMessage) lastMessage = Date.now();
            if (message.type !== 'snapshot' || !isSnapshot(message.snapshot)) return;
            lastMessage = Date.now();
            applySnapshot(message.snapshot);
            setTransport('live');
            setError(null);
          } catch {
            // Retain the latest readable state.
          }
        };
        ws.onclose = () => {
          window.clearTimeout(handshake);
          if (disposed) return;
          socket = undefined;
          if (lastMessage) {
            lastMessage = 0;
            setTransport('offline');
          }
          void poll();
        };
        ws.onerror = () => ws.close();
      } catch {
        void poll();
      }
    };

    connect();
    void poll();
    const timer = window.setInterval(() => {
      if (!socket) connect();
      if (!lastMessage) {
        void poll();
      } else if (socket?.readyState === WebSocket.OPEN) {
        if (Date.now() - lastMessage > 12000) socket.close();
        else socket.send(JSON.stringify({ type: 'ping' }));
      }
    }, 2500);

    return () => {
      disposed = true;
      lifetime.abort();
      window.clearInterval(timer);
      socket?.close();
    };
  }, [applySnapshot]);

  const apiCall = useCallback(async (path: string, init?: RequestInit) => {
    const response = await fetch(studioUrl(path), {
      signal: AbortSignal.timeout(6000),
      headers: { 'Content-Type': 'application/json' },
      ...init,
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string; snapshot?: StudioSnapshot };
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    if (isSnapshot(data.snapshot)) applySnapshot(data.snapshot);
    else if (init?.method && init.method !== 'GET') {
      const state = await fetch(studioUrl('/api/state'), {
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      }).catch(() => null);
      if (state?.ok) {
        const fresh: unknown = await state.json().catch(() => null);
        if (isSnapshot(fresh)) applySnapshot(fresh);
      }
    }
    return data;
  }, [applySnapshot]);

  return { snapshot, transport, error, apiCall };
}
