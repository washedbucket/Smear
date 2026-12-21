// Async data for reactive code. A resource runs a fetcher when its source changes, exposes the loading state and value as signals, and reports pending work to the nearest suspense boundary.

import { batch, effect, onCleanup, signal, untrack, useContext } from "./core.js";
import { env } from "../env.js";

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

export const SuspenseContext = { defaultValue: null };

// Internal helper that tells whether a value is a promise-like object.
function isThenable(value) {
  return value !== null && (typeof value === "object" || typeof value === "function") && typeof value.then === "function";
}

// Runs fetcher with the current source value. The result is available as a signal with loading, error and value states. A newer request cancels the older one.
export function resource(source, fetcher, options) {
  if (typeof fetcher !== "function") {
    options = fetcher;
    fetcher = source;
    source = true;
  }
  if (typeof fetcher !== "function") throw new TypeError("Smear: resource needs a fetcher function");
  const seed = env.seed;
  const seedKey = seed === null ? null : options?.key !== undefined ? `key:${options.key}` : String(seed.next++);
  const seeded = seed === null ? undefined : seed.lookup(seedKey);
  const hasSeed = seeded !== undefined && (hasOwn(seeded, "value") || hasOwn(seeded, "error"));
  const initialValue = hasSeed && hasOwn(seeded, "value") ? seeded.value : options?.initialValue;
  const value = signal(initialValue);
  const error = signal(hasSeed && hasOwn(seeded, "error") ? seeded.error : undefined);
  const state = signal(hasSeed ? (hasOwn(seeded, "error") ? "errored" : "ready") : initialValue === undefined ? "unresolved" : "ready");
  let skipFirst = hasSeed;
  const boundaries = new Set();
  let controller = null;
  let version = 0;
  let lastKey;
  let disposed = false;

  const release = () => {
    for (const boundary of boundaries) boundary.remove(read);
    boundaries.clear();
  };

  const settle = (id, ok, result) => {
    if (id !== version || disposed) return;
    controller = null;
    batch(() => {
      if (ok) {
        value.set(() => result);
        error.set(undefined);
        state.set("ready");
      } else {
        error.set(() => result);
        state.set("errored");
      }
    });
    release();
  };

  const load = (key, refetching) => {
    lastKey = key;
    if (skipFirst) {
      skipFirst = false;
      return;
    }
    const id = ++version;
    if (controller !== null) controller.abort();
    controller = null;
    if (key === false || key === null || key === undefined) {
      state.set(untrack(value) === undefined ? "unresolved" : "ready");
      release();
      return;
    }
    controller = typeof AbortController === "function" ? new AbortController() : null;
    let result;
    try {
      result = fetcher(key, { signal: controller?.signal, value: untrack(value), refetching });
    } catch (failure) {
      settle(id, false, failure);
      return;
    }
    if (!isThenable(result)) {
      settle(id, true, result);
      return;
    }
    if (env.server !== null && seed !== null) seed.record(seedKey, result);
    batch(() => {
      error.set(undefined);
      state.set(untrack(state) === "ready" || untrack(state) === "refreshing" ? "refreshing" : "pending");
    });
    Promise.resolve(result).then(
      (data) => settle(id, true, data),
      (failure) => {
        if (controller?.signal.aborted && id !== version) return;
        settle(id, false, failure);
      },
    );
  };

  function read() {
    const current = state();
    if (current === "errored") throw error();
    if (current === "pending") {
      // Context object used by suspense boundaries to count pending resources.
      const boundary = useContext(SuspenseContext);
      if (boundary !== null && !boundaries.has(boundary)) {
        boundaries.add(boundary);
        boundary.add(read);
      }
    }
    return value();
  }
  read.state = state;
  read.error = error;
  read.loading = () => {
    const current = state();
    return current === "pending" || current === "refreshing";
  };
  read.latest = value;
  read.refetch = () => untrack(() => load(lastKey, true));
  read.mutate = (next) => value.set(() => next);

  onCleanup(() => {
    disposed = true;
    version++;
    if (controller !== null) controller.abort();
    release();
  });
  if (typeof source === "function" && env.server !== null) load(untrack(source), false);
  else if (typeof source === "function") effect(() => {
    const key = source();
    untrack(() => load(key, false));
  });
  else load(source, false);
  return read;
}
