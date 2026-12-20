import { useEffect, useState } from 'react';

export type ScenePace = 'active' | 'idle' | 'hidden';
const idleDelay = 5000;
const idleFps = 15;

// Only local input wakes the scene. Agent snapshots must not keep an unattended pane busy.
export function observeScenePace(change: (pace: ScenePace) => void) {
  let timer: number | undefined;
  let lastInput = 0;
  let pace: ScenePace | undefined;
  function update(next: ScenePace) {
    if (next !== pace) change(next);
    pace = next;
  }
  function checkIdle() {
    const remaining = lastInput + idleDelay - performance.now();
    if (remaining > 0) timer = window.setTimeout(checkIdle, remaining);
    else {
      timer = undefined;
      update('idle');
    }
  }
  function wake() {
    if (document.hidden) return;
    lastInput = performance.now();
    if (timer === undefined) timer = window.setTimeout(checkIdle, idleDelay);
    update('active');
  }
  function visibility() {
    if (!document.hidden) return wake();
    window.clearTimeout(timer);
    timer = undefined;
    update('hidden');
  }
  const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'resize'];
  for (const name of events) window.addEventListener(name, wake, { passive: true, capture: true });
  document.addEventListener('visibilitychange', visibility);
  visibility();
  return () => {
    window.clearTimeout(timer);
    for (const name of events) window.removeEventListener(name, wake, { capture: true });
    document.removeEventListener('visibilitychange', visibility);
  };
}

export function useScenePace() {
  const [pace, setPace] = useState<ScenePace>(() => document.hidden ? 'hidden' : 'active');
  useEffect(() => observeScenePace(setPace), []);
  return pace;
}

// Sleep between idle frames instead of waking on every display refresh.
export function runSceneFrames(pace: ScenePace, activeFps: number, draw: (now: number, dtMs: number) => void) {
  if (pace === 'hidden') return () => {};
  const interval = 1000 / (pace === 'idle' ? idleFps : activeFps);
  let previous = performance.now();
  let frame: number;
  let timeout: number;
  function request() { frame = requestAnimationFrame(tick); }
  function tick(now: number) {
    if (pace === 'idle') timeout = window.setTimeout(request, interval);
    else request();
    const elapsed = now - previous;
    if (pace === 'active' && elapsed < interval - 0.5) return;
    previous = now;
    draw(now, Math.min(100, Math.max(0, elapsed)));
  }
  request();
  return () => {
    window.clearTimeout(timeout);
    cancelAnimationFrame(frame);
  };
}

// Keep CSS keyframes in phase at a lower sampling rate. Leave CSS hover/focus
// pauses intact and restore native playback without restarting the animation.
export function paceSceneAnimations(root: HTMLElement, pace: ScenePace) {
  if (pace === 'active' || !root.getAnimations) return;
  const tracked = new Map<Animation, number>();
  let stop: (() => void) | undefined;
  function collect(event?: Event) {
    const animations = event && event.target instanceof Element
      ? event.target.getAnimations()
      : root.getAnimations({ subtree: true });
    for (const animation of animations) {
      if (animation.playbackRate !== 1 || animation.playState === 'idle' || animation.playState === 'finished') continue;
      const end = Number(animation.effect?.getComputedTiming().endTime ?? Infinity);
      animation.playbackRate = 0;
      tracked.set(animation, end);
    }
    if (tracked.size && !stop) stop = runSceneFrames(pace, idleFps, advance);
  }
  function advance(_: number, dt: number) {
    for (const [animation, end] of tracked) {
      const time = animation.currentTime;
      if (animation.playState === 'paused') continue;
      // At zero playback rate a finite transition can pass its end without
      // reporting "finished". Hand it back to the browser at the last frame.
      if (animation.playState !== 'running' || typeof time !== 'number' || time + dt >= end) {
        tracked.delete(animation);
        animation.playbackRate = 1;
      } else {
        animation.currentTime = time + dt;
      }
    }
    if (!tracked.size) {
      stop?.();
      stop = undefined;
    }
  }
  collect();
  root.addEventListener('animationstart', collect);
  root.addEventListener('transitionrun', collect);
  return () => {
    stop?.();
    root.removeEventListener('animationstart', collect);
    root.removeEventListener('transitionrun', collect);
    for (const animation of tracked.keys()) animation.playbackRate = 1;
  };
}
