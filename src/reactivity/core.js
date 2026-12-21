// The reactive core of the library. It implements signals, computed values, effects and the owner tree that cleans up nested work when its parent re-runs or is disposed. Everything else in the library builds on these primitives.

import { env } from "../env.js";

const CLEAN = 0;
const CHECK = 1;
const DIRTY = 2;
const DISPOSED = 3;

const MAX_FLUSH_RUNS = 100_000;

let epoch = 0;
let debugHook = null;

// Hooks for development tools that want to inspect the owner tree.
export function setDebugHook(hook) {
  debugHook = hook ?? null;
}

export function debugHosted(owner, host) {
  if (debugHook !== null && host !== null && host !== undefined) debugHook.hosted(owner, host);
}

export function debugRoot(container) {
  if (debugHook !== null) debugHook.root(currentOwner, container);
}

// The owner tree. Owners hold child effects and cleanups, and error handlers can be attached to them.
export class Owner {
  constructor(parent) {
    this.parent = parent;
    this.owned = null;
    this.cleanups = null;
  }

  disposeChildren() {
    const owned = this.owned;
    if (owned !== null) {
      this.owned = null;
      for (let i = owned.length - 1; i >= 0; i--) {
        try {
          owned[i].dispose(false);
        } catch (error) {
          reportError(error, this);
        }
      }
    }
    const cleanups = this.cleanups;
    if (cleanups !== null) {
      this.cleanups = null;
      for (let i = cleanups.length - 1; i >= 0; i--) {
        const cleanup = cleanups[i];
        try {
          if (typeof cleanup === "function") cleanup();
          else cleanup.dispose();
        } catch (error) {
          reportError(error, this);
        }
      }
    }
  }
}

class ScopeOwner extends Owner {
  constructor(parent, host) {
    super(parent);
    this.host = host;
    this.contextKey = undefined;
    this.contextValue = undefined;
    this.handler = null;
    this.state = CLEAN;
    if (parent !== null) {
      if (parent.owned === null) parent.owned = [this];
      else parent.owned.push(this);
    }
  }

  dispose() {
    this.state = DISPOSED;
    this.disposeChildren();
  }
}

function above(owner) {
  if (owner.parent !== null) return owner.parent;
  const host = owner.host;
  return host === undefined ? null : host;
}

export function handleError(error, owner = currentOwner) {
  for (let o = owner; o !== null; o = above(o)) {
    const handler = o.handler;
    if (typeof handler === "function" && o.state !== DISPOSED) {
      try {
        handler(error);
        return true;
      } catch (next) {
        error = next;
      }
    }
  }
  if (errorHook !== null) {
    try {
      errorHook(error);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function reportError(error, owner = currentOwner) {
  if (handleError(error, owner)) return;
  if (typeof globalThis.reportError === "function") globalThis.reportError(error);
  else console.error(error);
}

let errorHook = null;

export function onUncaughtError(fn) {
  errorHook = typeof fn === "function" ? fn : null;
}

class Link {
  constructor(source, target, prevObserver) {
    this.source = source;
    this.target = target;
    this.prevObserver = prevObserver;
    this.nextObserver = null;
    this.nextSource = null;
  }
}

function track(source) {
  const listener = currentListener;
  if (listener === null || source.trackedEpoch === listener.runEpoch) return;
  source.trackedEpoch = listener.runEpoch;
  const cursor = listener.cursor;
  const next = cursor === null ? listener.firstSource : cursor.nextSource;
  if (next !== null && next.source === source) {
    listener.cursor = next;
    return;
  }
  const link = new Link(source, listener, source.lastObserver);
  link.nextSource = next;
  if (cursor === null) listener.firstSource = link;
  else cursor.nextSource = link;
  if (next === null) listener.lastSource = link;
  listener.cursor = link;
  if (source.lastObserver === null) source.firstObserver = link;
  else source.lastObserver.nextObserver = link;
  source.lastObserver = link;
}

function unlink(link) {
  const source = link.source;
  const prev = link.prevObserver;
  const next = link.nextObserver;
  if (prev === null) source.firstObserver = next;
  else prev.nextObserver = next;
  if (next === null) source.lastObserver = prev;
  else next.prevObserver = prev;
}

function notify(source, state) {
  for (let link = source.firstObserver; link !== null; link = link.nextObserver) link.target.mark(state);
}

class SignalNode {
  constructor(value) {
    this.value = value;
    this.firstObserver = null;
    this.lastObserver = null;
    this.trackedEpoch = 0;
  }

  write(value) {
    if (Object.is(this.value, value)) return;
    this.value = value;
    if (debugHook !== null) debugHook.write(this);
    notify(this, DIRTY);
    if (batchDepth === 0) flush();
  }
}

class Computation extends Owner {
  constructor(fn) {
    super(currentOwner);
    this.state = DIRTY;
    this.firstSource = null;
    this.lastSource = null;
    this.fn = fn;
    this.runEpoch = 0;
    this.cursor = null;
    const parent = currentOwner;
    if (parent !== null) {
      if (parent.owned === null) parent.owned = [this];
      else parent.owned.push(this);
    }
  }

  invoke() {
    return this.fn();
  }

  update() {
    if (this.state === CHECK) {
      for (let link = this.firstSource; link !== null; link = link.nextSource) {
        const source = link.source;
        if (source instanceof ComputedNode) source.update();
        if (this.state === DIRTY) break;
      }
    }
    if (this.state === DIRTY) this.execute();
    else if (this.state === CHECK) this.state = CLEAN;
  }

  run() {
    this.disposeChildren();
    const prevOwner = currentOwner;
    const prevListener = currentListener;
    currentOwner = this;
    currentListener = this;
    this.runEpoch = ++epoch;
    this.cursor = null;
    if (debugHook !== null) debugHook.run(this);
    try {
      return this.invoke();
    } finally {
      currentOwner = prevOwner;
      currentListener = prevListener;
      this.trimSources();
    }
  }

  trimSources() {
    const cursor = this.cursor;
    let stale = cursor === null ? this.firstSource : cursor.nextSource;
    if (cursor === null) this.firstSource = null;
    else cursor.nextSource = null;
    this.lastSource = cursor;
    this.cursor = null;
    while (stale !== null) {
      unlink(stale);
      stale = stale.nextSource;
    }
  }

  unsubscribe() {
    for (let link = this.firstSource; link !== null; link = link.nextSource) unlink(link);
    this.firstSource = null;
    this.lastSource = null;
  }

  dispose(detach) {
    if (this.state === DISPOSED) return;
    this.state = DISPOSED;
    this.unsubscribe();
    this.disposeChildren();
    if (detach && this.parent !== null && this.parent.owned !== null) {
      const owned = this.parent.owned;
      const index = owned.indexOf(this);
      if (index !== -1) owned.splice(index, 1);
    }
  }
}

class ComputedNode extends Computation {
  constructor(fn) {
    super(fn);
    this.value = undefined;
    this.firstObserver = null;
    this.lastObserver = null;
    this.trackedEpoch = 0;
    this.computing = false;
  }

  mark(state) {
    if (this.state >= state) return;
    const wasClean = this.state === CLEAN;
    this.state = state;
    if (wasClean) notify(this, CHECK);
  }

  execute() {
    if (this.computing) throw new Error("Smear: cycle detected in computed or effect");
    const prev = this.value;
    let next;
    this.computing = true;
    try {
      next = this.run();
    } catch (error) {
      this.state = DIRTY;
      throw error;
    } finally {
      this.computing = false;
    }
    this.state = CLEAN;
    if (!Object.is(prev, next)) {
      this.value = next;
      for (let link = this.firstObserver; link !== null; link = link.nextObserver) link.target.state = DIRTY;
    }
  }

  read() {
    if (this.state !== CLEAN && this.state !== DISPOSED) this.update();
    track(this);
    return this.value;
  }
}

class EffectNode extends Computation {
  mark(state) {
    if (this.state >= state) return;
    const wasClean = this.state === CLEAN;
    this.state = state;
    if (wasClean) queue.push(this);
  }

  execute() {
    this.state = CLEAN;
    this.run();
  }
}

class BindNode extends EffectNode {
  constructor(fn, a, b, c, d, e) {
    super(fn);
    this.a = a;
    this.b = b;
    this.c = c;
    this.d = d;
    this.e = e;
  }

  invoke() {
    return this.fn(this);
  }
}

let currentOwner = null;
let currentListener = null;
let batchDepth = 0;
let flushing = false;
let queue = [];
let spareQueue = [];

function runTop(node) {
  const stale = [node];
  let parent = node.parent;
  while (parent !== null) {
    if (parent instanceof Computation) {
      if (parent.state === DISPOSED) return;
      if (parent.state !== CLEAN) stale.push(parent);
    }
    parent = parent.parent;
  }
  for (let i = stale.length - 1; i >= 0; i--) {
    const target = stale[i];
    if (target.state !== CLEAN && target.state !== DISPOSED) target.update();
  }
}

function settle(list, from) {
  for (let j = from; j < list.length; j++) if (list[j].state !== DISPOSED) list[j].state = CLEAN;
  list.length = 0;
}

function flush() {
  if (flushing) return;
  flushing = true;
  let runs = 0;
  try {
    while (queue.length > 0) {
      const current = queue;
      queue = spareQueue;
      for (let i = 0; i < current.length; i++) {
        const node = current[i];
        if (node.state === CLEAN || node.state === DISPOSED) continue;
        if (++runs > MAX_FLUSH_RUNS) {
          settle(current, i);
          settle(queue, 0);
          spareQueue = current;
          reportError(new Error("Smear: too many effect runs, possible infinite update loop"), node);
          return;
        }
        try {
          runTop(node);
        } catch (error) {
          if (node.state !== DISPOSED) node.state = CLEAN;
          reportError(error, node);
        }
      }
      current.length = 0;
      spareQueue = current;
    }
  } finally {
    flushing = false;
  }
}

// A value that records which effects read it and re-runs them when it changes. Writing the same value (Object.is) does nothing.
export function signal(initial, options) {
  const node = new SignalNode(initial);
  if (options?.name !== undefined) node.name = options.name;
  const accessor = () => {
    track(node);
    return node.value;
  };
  accessor.set = (value) => {
    node.write(typeof value === "function" ? value(node.value) : value);
  };
  accessor.peek = () => node.value;
  return accessor;
}

// A lazy, cached value derived from other signals. It recalculates only when a signal it read has changed.
export function computed(fn, options) {
  const node = new ComputedNode(fn);
  if (options?.name !== undefined) node.name = options.name;
  const accessor = () => node.read();
  accessor.peek = () => untrack(() => node.read());
  return accessor;
}

function firstRun(node) {
  try {
    node.execute();
  } catch (error) {
    if (!handleError(error, node)) throw error;
  }
}

// Runs a function now and again whenever a signal it read changes. Returns a function that stops it.
export function effect(fn) {
  if (env.server !== null) return () => {};
  const node = new EffectNode(fn);
  batch(() => firstRun(node));
  return () => node.dispose(true);
}

// Groups several writes so effects run once after all of them.
export function batch(fn) {
  batchDepth++;
  try {
    return fn();
  } finally {
    batchDepth--;
    if (batchDepth === 0) flush();
  }
}

// Runs a function without recording reads as dependencies.
export function untrack(fn) {
  const prevListener = currentListener;
  currentListener = null;
  try {
    return fn();
  } finally {
    currentListener = prevListener;
  }
}

// Registers a cleanup that runs before the current effect re-runs or is disposed.
export function onCleanup(fn) {
  const owner = currentOwner;
  if (owner === null) return;
  if (owner.cleanups === null) owner.cleanups = [fn];
  else owner.cleanups.push(fn);
}

export function createOwner() {
  return new Owner(null);
}

export function runWithOwner(owner, fn, arg) {
  const prevOwner = currentOwner;
  const prevListener = currentListener;
  currentOwner = owner;
  currentListener = null;
  try {
    return fn(arg);
  } finally {
    currentOwner = prevOwner;
    currentListener = prevListener;
  }
}

export const TRACK = Symbol("smear.track");

export function isTracking() {
  return currentListener !== null;
}

export function getOwner() {
  return currentOwner;
}

function runScope(scope, fn) {
  const prevOwner = currentOwner;
  currentOwner = scope;
  try {
    return fn();
  } finally {
    currentOwner = prevOwner;
  }
}

// Passes a value down the owner tree without arguments.
export function createContext(defaultValue) {
  return { defaultValue };
}

export function provide(context, value, fn) {
  const scope = new ScopeOwner(currentOwner, undefined);
  scope.contextKey = context;
  scope.contextValue = value;
  return runScope(scope, fn);
}

export function useContext(context) {
  for (let o = currentOwner; o !== null; o = above(o)) {
    if (o.contextKey === context) return o.contextValue;
  }
  return context.defaultValue;
}

// Routes errors thrown inside a scope to the nearest handler, or to a global hook when none exists.
export function catchError(fn, handler) {
  const scope = new ScopeOwner(currentOwner, undefined);
  scope.handler = handler;
  try {
    return runScope(scope, fn);
  } catch (error) {
    if (!handleError(error, scope)) throw error;
    return undefined;
  }
}

// Opens a new owner scope. The function receives a dispose callback.
export function createRoot(fn) {
  const root = new ScopeOwner(null, currentOwner);
  if (debugHook !== null && currentOwner !== null) debugHook.hosted(root, currentOwner);
  const prevOwner = currentOwner;
  const prevListener = currentListener;
  currentOwner = root;
  currentListener = null;
  try {
    return fn(() => {
      root.state = DISPOSED;
      root.disposeChildren();
    });
  } finally {
    currentOwner = prevOwner;
    currentListener = prevListener;
  }
}

// Returns a function with some arguments fixed in advance.
export function bind(fn, a, b, c, d, e) {
  const node = new BindNode(fn, a, b, c, d, e);
  if (batchDepth > 0 || flushing) {
    firstRun(node);
    return;
  }
  batchDepth++;
  try {
    firstRun(node);
  } finally {
    batchDepth--;
    if (batchDepth === 0) flush();
  }
}

class KeySource {
  constructor() {
    this.firstObserver = null;
    this.lastObserver = null;
    this.trackedEpoch = 0;
  }
}

// Returns a function that tells whether a key is the currently selected key. Only the old and new keys are updated when the selection changes.
export function selector(source) {
  if (env.server !== null) return (key) => Object.is(key, source());
  const keys = new Map();
  let current;
  let limit = 64;
  effect(() => {
    const next = source();
    if (Object.is(next, current)) return;
    const previous = current;
    const before = keys.get(previous);
    const after = keys.get(next);
    current = next;
    if (before !== undefined) {
      notify(before, DIRTY);
      if (before.firstObserver === null) keys.delete(previous);
    }
    if (after !== undefined) notify(after, DIRTY);
  });
  return (key) => {
    if (currentListener !== null) {
      let entry = keys.get(key);
      if (entry === undefined) {
        if (keys.size >= limit) {
          for (const [k, e] of keys) if (e.firstObserver === null) keys.delete(k);
          limit = Math.max(64, keys.size * 2);
        }
        entry = new KeySource();
        keys.set(key, entry);
      }
      track(entry);
    }
    return Object.is(key, current);
  };
}
