import { useCallback, useEffect, useState } from 'react';
import type { StudioSnapshot } from '@studio/shared';
import { studioUrl } from '../studio/studio-url.js';
import { isSnapshot, subscribeToStudio, type StudioTransport } from './studio-connection.js';

export function useStudioConnection() {
  const [snapshot, setSnapshot] = useState<StudioSnapshot | null>(null);
  const [transport, setTransport] = useState<StudioTransport>('offline');
  const [error, setError] = useState<string | null>(null);

  const applySnapshot = useCallback((incoming: StudioSnapshot) => {
    setSnapshot((current) =>
      !current || incoming.generatedAt >= current.generatedAt ? incoming : current,
    );
  }, []);

  useEffect(() => subscribeToStudio({ applySnapshot, setTransport, setError }), [applySnapshot]);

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
