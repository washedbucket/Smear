// Helpers for loading code only when it is needed. A lazy component is not loaded until it first renders, and the idle and prefetch helpers let the page load the rest in the background without slowing the first paint.

import { handleError, onCleanup, signal, untrack } from "../reactivity/core.js";
import { env } from "../env.js";


function preloadTarget(target) {
  const run = typeof target.preload === "function" ? target.preload : target;
  return Promise.resolve()
    .then(run)
    .catch(() => {});
}

// Wraps a loader function that returns a component or a module with a default export. The returned component shows options.fallback while loading, options.error when the load fails, and the loaded component afterwards. It also exposes a preload method. During server rendering it registers the load with the server so the page waits for it.
export function lazy(loader, options = {}) {
  let promise = null;
  const state = signal(null);
  const load = () => {
    if (promise === null) {
      promise = Promise.resolve()
        .then(loader)
        .then(
          (mod) => {
            const component = typeof mod === "function" ? mod : mod?.default;
            if (typeof component !== "function") {
              throw new TypeError("Smear: lazy() loader must resolve to a component or a module with a default export");
            }
            state.set({ component, error: null });
            return component;
          },
          (error) => {
            promise = null;
            state.set({ component: null, error });
            throw error;
          },
        );
    }
    return promise;
  };

  function Lazy(props) {
    const loading = load();
    loading.catch(() => {});
    if (env.server !== null && state.peek() === null) env.server.wait(loading);
    return () => {
      const current = state();
      if (current === null || (current.error !== null && promise !== null)) {
        return options.fallback ? untrack(() => options.fallback(props)) : null;
      }
      if (current.error !== null) {
        if (options.error) return untrack(() => options.error(current.error, props));
        if (!handleError(current.error)) console.error(current.error);
        return null;
      }
      return untrack(() => current.component(props));
    };
  }

  Lazy.preload = load;
  return Lazy;
}

// Runs fn when the browser is idle. The timeout (2000 ms by default) is passed to requestIdleCallback so the call still happens if the browser never becomes idle. Where requestIdleCallback is missing, fn runs after a 1 ms timer. It returns a cancel function.
export function idle(fn, { timeout = 2000 } = {}) {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(fn, { timeout });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(fn, 1);
  return () => clearTimeout(id);
}

// Returns false when the user has asked to save data or the connection type is 2g, so optional loading is skipped.
export function canPrefetch() {
  const connection = typeof navigator === "undefined" ? undefined : navigator.connection;
  if (connection === undefined || connection === null) return true;
  if (connection.saveData) return false;
  return !/2g$/.test(connection.effectiveType ?? "");
}

// Preloads the given lazy components or loader functions one after another when the browser is idle. Targets that fail are ignored.
export function preloadWhenIdle(...targets) {
  if (!canPrefetch()) return () => {};
  const cancel = idle(() => {
    for (const target of targets) preloadTarget(target);
  });
  onCleanup(cancel);
  return cancel;
}
