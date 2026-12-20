import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { observeScenePace, paceSceneAnimations, runSceneFrames } from '../packages/web/src/studio/scene-pacing.js';

function mockDisplay() {
  const pendingFrames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  let refresh = 0;
  const requestFrame = vi.fn((callback: FrameRequestCallback) => {
    const id = ++nextFrame;
    pendingFrames.set(id, callback);
    return id;
  });
  vi.stubGlobal('requestAnimationFrame', requestFrame);
  vi.stubGlobal('cancelAnimationFrame', (id: number) => pendingFrames.delete(id));
  return {
    requestFrame,
    advanceRefreshes(count: number) {
      for (let index = 0; index < count; index++) {
        const now = ++refresh * 1000 / 165;
        vi.advanceTimersByTime(Math.floor(now) - Math.floor(performance.now()));
        const callbacks = [...pendingFrames.values()];
        pendingFrames.clear();
        for (const callback of callbacks) callback(now);
      }
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('scene pacing', () => {
  it('starts the idle delay over on input and wakes immediately from idle', () => {
    const change = vi.fn();
    const stop = observeScenePace(change);
    expect(change.mock.calls).toEqual([['active']]);

    vi.advanceTimersByTime(4000);
    window.dispatchEvent(new Event('pointermove'));
    vi.advanceTimersByTime(4999);
    expect(change.mock.calls).toEqual([['active']]);
    vi.advanceTimersByTime(1);
    expect(change).toHaveBeenLastCalledWith('idle');

    window.dispatchEvent(new Event('keydown'));
    expect(change.mock.calls).toEqual([['active'], ['idle'], ['active']]);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    setHidden(true);
    setHidden(false);
    window.dispatchEvent(new Event('pointermove'));
    vi.advanceTimersByTime(5000);
    expect(change).toHaveBeenCalledTimes(3);
  });

  it('cancels the idle delay when hidden and resumes it on visibility', () => {
    const change = vi.fn();
    const stop = observeScenePace(change);
    vi.advanceTimersByTime(4000);
    setHidden(true);
    expect(change).toHaveBeenLastCalledWith('hidden');
    expect(vi.getTimerCount()).toBe(0);

    window.dispatchEvent(new Event('wheel'));
    vi.advanceTimersByTime(9000);
    expect(change.mock.calls).toEqual([['active'], ['hidden']]);
    expect(vi.getTimerCount()).toBe(0);

    setHidden(false);
    expect(change).toHaveBeenLastCalledWith('active');
    vi.advanceTimersByTime(4999);
    expect(change).toHaveBeenLastCalledWith('active');
    vi.advanceTimersByTime(1);
    expect(change).toHaveBeenLastCalledWith('idle');
    stop();
  });

  it('draws fewer frames and requests fewer refresh callbacks at idle on a 165 Hz display', () => {
    const display = mockDisplay();
    const activeDraw = vi.fn();
    const stopActive = runSceneFrames('active', 60, activeDraw);
    display.advanceRefreshes(165);
    expect(activeDraw.mock.calls.length).toBeGreaterThan(45);
    expect(activeDraw.mock.calls.length).toBeLessThanOrEqual(61);
    expect(display.requestFrame.mock.calls.length).toBeGreaterThan(150);
    stopActive();

    display.requestFrame.mockClear();
    const idleDraw = vi.fn();
    const stopIdle = runSceneFrames('idle', 60, idleDraw);
    display.advanceRefreshes(165);
    expect(idleDraw.mock.calls.length).toBeGreaterThan(10);
    expect(idleDraw.mock.calls.length).toBeLessThanOrEqual(16);
    expect(display.requestFrame.mock.calls.length).toBeLessThanOrEqual(16);
    stopIdle();
    expect(vi.getTimerCount()).toBe(0);

    display.requestFrame.mockClear();
    const hiddenDraw = vi.fn();
    const stopHidden = runSceneFrames('hidden', 60, hiddenDraw);
    const idleCount = idleDraw.mock.calls.length;
    const activeCount = activeDraw.mock.calls.length;
    display.advanceRefreshes(165);
    expect(hiddenDraw).not.toHaveBeenCalled();
    expect(display.requestFrame).not.toHaveBeenCalled();
    expect(idleDraw).toHaveBeenCalledTimes(idleCount);
    expect(activeDraw).toHaveBeenCalledTimes(activeCount);
    stopHidden();
  });

  it('freezes CSS motion while hidden and restores native playback at the same phase', () => {
    const display = mockDisplay();
    const animation = { playbackRate: 1, playState: 'running', currentTime: 120 };
    const pet = { playbackRate: 1, playState: 'paused', currentTime: 50 };
    const root = Object.assign(new EventTarget(), { getAnimations: () => [animation, pet] });
    const stop = paceSceneAnimations(root as unknown as HTMLElement, 'hidden');

    pet.playState = 'running';
    display.advanceRefreshes(165);
    expect(display.requestFrame).not.toHaveBeenCalled();
    expect(animation).toMatchObject({ playbackRate: 0, currentTime: 120 });
    expect(pet).toMatchObject({ playbackRate: 0, currentTime: 50 });
    stop?.();
    expect(animation).toMatchObject({ playbackRate: 1, currentTime: 120 });
    expect(pet).toMatchObject({ playbackRate: 1, currentTime: 50 });
  });

  it('steps a new transition while idle and releases the timer when the last animation ends', () => {
    const display = mockDisplay();
    const animations: Partial<Animation>[] = [];
    vi.stubGlobal('Element', EventTarget);
    const root = Object.assign(new EventTarget(), { getAnimations: () => animations });
    const stop = paceSceneAnimations(root as unknown as HTMLElement, 'idle');
    expect(display.requestFrame).not.toHaveBeenCalled();
    const walk = { playbackRate: 1, playState: 'running', currentTime: 0,
      effect: { getComputedTiming: () => ({ endTime: 500 }) } } as Animation;
    animations.push(walk);
    root.dispatchEvent(new Event('transitionrun'));
    display.advanceRefreshes(35);
    expect(walk.currentTime).toBeGreaterThan(100);
    expect(walk.playbackRate).toBe(0);
    display.advanceRefreshes(65);
    expect(walk.playbackRate).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    stop?.();
  });
});
