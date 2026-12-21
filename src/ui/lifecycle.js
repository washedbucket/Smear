// Component lifecycle hooks. Mount callbacks run after the tree is built, and watch re-runs a function whenever its reactive reads change.

import { effect, getOwner, onCleanup, runWithOwner } from "../reactivity/core.js";

const DISPOSED = 3;
const queue = [];
let depth = 0;

// Mark the start and end of a mount so that mount callbacks are queued until the whole tree exists.
export function beginMount() {
  depth++;
}

export function endMount() {
  depth--;
  if (depth > 0) return;
  for (const run of queue.splice(0)) run();
}

// Runs fn after the owning component has mounted. A returned function is used as cleanup.
export function onMount(fn) {
  const owner = getOwner();
  const run = () => {
    if (owner !== null && owner.state === DISPOSED) return;
    runWithOwner(owner, () => {
      const cleanup = fn();
      if (typeof cleanup === "function") onCleanup(cleanup);
    });
  };
  if (depth > 0) queue.push(run);
  else queueMicrotask(run);
}

// Alias of onCleanup from the reactivity core.
export const onDestroy = onCleanup;

// Returns a promise that resolves on the next microtask.
export function tick() {
  return new Promise((resolve) => queueMicrotask(resolve));
}

// Runs fn now and again when its reads change. A returned function is used as cleanup.
export function watch(fn) {
  return effect(() => {
    const cleanup = fn();
    if (typeof cleanup === "function") onCleanup(cleanup);
  });
}
