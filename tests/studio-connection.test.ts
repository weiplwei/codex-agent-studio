import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeToStudio } from '../packages/web/src/hooks/studio-connection.js';

let dispose: () => void;
function subscribe() {
  const transport = vi.fn();
  const state = vi.fn();
  dispose = subscribeToStudio({ applySnapshot: state, setTransport: transport, setError: vi.fn() });
  return { transport, state };
}

const snapshot = (generatedAt: string) => ({ generatedAt, agents: [], roster: [], projects: [], settings: {} });
const sockets: FakeSocket[] = [];
class FakeSocket {
  static OPEN = 1;
  static CLOSING = 2;
  readyState = FakeSocket.OPEN;
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  onerror?: () => void;
  send = vi.fn();
  close = vi.fn(() => { this.readyState = FakeSocket.CLOSING; });
  constructor() { sockets.push(this); }
  publish(time: string) {
    this.onmessage?.({ data: JSON.stringify({ type: 'snapshot', snapshot: snapshot(time) }) });
  }
}

const fetchState = vi.fn(async () => Response.json(snapshot('01')));
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', {
    location: new URL('http://localhost/'), setTimeout, clearTimeout, setInterval, clearInterval,
  });
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('fetch', fetchState);
});
afterEach(() => {
  dispose();
  sockets.length = 0;
  fetchState.mockClear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('subscribeToStudio', () => {
  it('falls back on heartbeat timeout without close and ignores retired socket events', async () => {
    const { transport, state } = subscribe();
    const first = sockets[0];
    const queuedMessage = first.onmessage!;
    const queuedClose = first.onclose!;
    const queuedError = first.onerror!;
    first.publish('02');
    await vi.advanceTimersByTimeAsync(12500);
    expect(first.close).toHaveBeenCalledOnce();
    expect(transport).toHaveBeenLastCalledWith('polling');
    expect(state).toHaveBeenLastCalledWith(snapshot('01'));
    expect(fetchState).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(2500);
    sockets[1].publish('03');
    queuedMessage({ data: JSON.stringify({ type: 'snapshot', snapshot: snapshot('04') }) });
    queuedClose();
    queuedError();
    await vi.advanceTimersByTimeAsync(2500);
    expect(transport).toHaveBeenLastCalledWith('live');
    expect(state).toHaveBeenLastCalledWith(snapshot('03'));
    expect(sockets).toHaveLength(2);
    expect(sockets[1].send).toHaveBeenCalledWith('{"type":"ping"}');
  });

  it('retries a stalled handshake while keeping only one poll in flight', async () => {
    let resolve!: (response: Response) => void;
    fetchState.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const { transport, state } = subscribe();
    await vi.advanceTimersByTimeAsync(5000);
    expect(sockets).toHaveLength(2);
    expect(fetchState).toHaveBeenCalledOnce();
    sockets[1].publish('02');
    resolve(Response.json(snapshot('03')));
    await vi.advanceTimersByTimeAsync(0);
    expect(transport).toHaveBeenLastCalledWith('live');
    expect(state).toHaveBeenLastCalledWith(snapshot('02'));
  });

  it('leaves live mode when the browser is stuck closing', async () => {
    const { transport } = subscribe();
    sockets[0].publish('02');
    sockets[0].readyState = FakeSocket.CLOSING;
    await vi.advanceTimersByTimeAsync(2500);
    expect(transport).toHaveBeenLastCalledWith('polling');
  });

  it('starts a fresh poll after losing live mode and ignores earlier HTTP responses', async () => {
    let oldResponse!: (response: Response) => void;
    let freshResponse!: (response: Response) => void;
    fetchState
      .mockImplementationOnce(() => new Promise(done => { oldResponse = done; }))
      .mockImplementationOnce(() => new Promise(done => { freshResponse = done; }));
    const { transport, state } = subscribe();
    sockets[0].publish('02');
    sockets[0].onclose?.();
    oldResponse(Response.json(snapshot('01')));
    await vi.advanceTimersByTimeAsync(0);
    expect(transport).toHaveBeenLastCalledWith('offline');
    expect(state).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2500);
    expect(fetchState).toHaveBeenCalledTimes(2);
    freshResponse(Response.json(snapshot('03')));
    await vi.advanceTimersByTimeAsync(0);
    expect(transport).toHaveBeenLastCalledWith('polling');
    expect(state).toHaveBeenLastCalledWith(snapshot('03'));
  });

  it('accepts pong only after a snapshot and falls back immediately on error', async () => {
    const { transport } = subscribe();
    const pong = { data: JSON.stringify({ type: 'pong' }) };
    sockets[0].onmessage?.(pong);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sockets).toHaveLength(2);
    sockets[1].publish('02');
    await vi.advanceTimersByTimeAsync(10000);
    sockets[1].onmessage?.(pong);
    await vi.advanceTimersByTimeAsync(5000);
    expect(transport).toHaveBeenLastCalledWith('live');
    sockets[1].onerror?.();
    expect(transport).toHaveBeenLastCalledWith('offline');
    await vi.advanceTimersByTimeAsync(0);
    expect(transport).toHaveBeenLastCalledWith('polling');
  });

  it('clears pending handshake and interval on unmount', async () => {
    const { transport } = subscribe();
    dispose();
    expect(vi.getTimerCount()).toBe(0);
    sockets[0].publish('02');
    sockets[0].onclose?.();
    await vi.advanceTimersByTimeAsync(10000);
    expect(transport).not.toHaveBeenCalled();
    expect(sockets).toHaveLength(1);
    expect(fetchState).toHaveBeenCalledOnce();
  });
});
