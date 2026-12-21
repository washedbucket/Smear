// Support code for hot module replacement in development. When a component is edited, the new implementation is stored under the same id so already rendered instances pick it up without a full reload.

import { signal, untrack } from "../reactivity/core.js";

const registry = new Map();

// Stores or replaces the implementation for a component id. If the id is new it creates a reactive entry; otherwise it updates the existing one.
export function hmrRegister(id, impl) {
  const entry = registry.get(id);
  if (entry === undefined) registry.set(id, signal(impl));
  else entry.set(() => impl);
}

// Returns a function that calls the current implementation for the id with the given arguments, read without tracking so the caller does not subscribe to the entry.
export function hmrRender(id, impl, args) {
  let entry = registry.get(id);
  if (entry === undefined) {
    entry = signal(impl);
    registry.set(id, entry);
  }
  return () => {
    const current = entry();
    return untrack(() => current(...args));
  };
}
