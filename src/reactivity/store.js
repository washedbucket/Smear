// A reactive object store. Reading a property inside an effect subscribes to it, and writing a property updates only the effects that read it. Arrays and objects are wrapped so nested changes are tracked too.
//
// internal helpers:
// signalFor, track, notify and the mutator and search method wrappers keep array methods reactive.

import { batch, isTracking, signal, TRACK } from "./core.js";

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const RAW = Symbol("smear.raw");
const ITERATE = Symbol("smear.iterate");
const PROXY = Symbol("smear.proxy");
const SIGNALS = Symbol("smear.signals");
const fallback = new WeakMap();

function slot(target, key) {
  if (hasOwn(target, key)) return target[key];
  return fallback.get(target)?.[key];
}

function setSlot(target, key, value) {
  if (Object.isExtensible(target)) {
    Object.defineProperty(target, key, { value, configurable: true, enumerable: false, writable: true });
    return;
  }
  let entry = fallback.get(target);
  if (entry === undefined) {
    entry = {};
    fallback.set(target, entry);
  }
  entry[key] = value;
}
const MUTATORS = new Set(["push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill", "copyWithin"]);
const SEARCHES = new Set(["includes", "indexOf", "lastIndexOf"]);
const methods = new Map();

function wrappable(value) {
  if (value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) return true;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function wrap(value) {
  if (!wrappable(value)) return value;
  if (value[RAW] !== undefined) return value;
  let proxy = slot(value, PROXY);
  if (proxy === undefined) {
    proxy = new Proxy(value, handler);
    setSlot(value, PROXY, proxy);
  }
  return proxy;
}

// Returns the plain object behind a store proxy, so it can be serialised or compared.
export function unwrap(value) {
  if (value === null || typeof value !== "object") return value;
  return value[RAW] ?? value;
}

function signalFor(target, key, value) {
  let map = slot(target, SIGNALS);
  if (map === undefined) {
    map = new Map();
    setSlot(target, SIGNALS, map);
  }
  let s = map.get(key);
  if (s === undefined) {
    s = signal(value);
    map.set(key, s);
  }
  return s;
}

function track(target, key) {
  if (!isTracking()) return;
  signalFor(target, key, key === ITERATE ? 0 : target[key])();
}

function notify(target, key, value) {
  const s = slot(target, SIGNALS)?.get(key);
  if (s === undefined) return;
  if (key === ITERATE) s.set((v) => v + 1);
  else s.set(() => value);
}

function method(key) {
  let fn = methods.get(key);
  if (fn !== undefined) return fn;
  const native = Array.prototype[key];
  if (MUTATORS.has(key)) {
    fn = function (...args) {
      return batch(() => native.apply(this, args));
    };
  } else {
    fn = function (...args) {
      const found = native.apply(this, args);
      if (found !== -1 && found !== false) return found;
      return native.apply(this[RAW], args.map(unwrap));
    };
  }
  methods.set(key, fn);
  return fn;
}

function isInherited(target, key) {
  return !hasOwn(target, key) && key in target;
}

const handler = {
  get(target, key, receiver) {
    if (key === RAW) return target;
    if (key === TRACK) {
      track(target, ITERATE);
      return undefined;
    }
    if (typeof key === "symbol") return Reflect.get(target, key, receiver);
    if (Array.isArray(target) && (MUTATORS.has(key) || SEARCHES.has(key))) return method(key);
    const value = Reflect.get(target, key, receiver);
    if (!(typeof value === "function" && isInherited(target, key))) track(target, key);
    return wrap(value);
  },
  set(target, key, value) {
    if (key === "__proto__") throw new TypeError("Smear: cannot set __proto__ on a store");
    const raw = unwrap(value);
    const had = hasOwn(target, key);
    const prev = target[key];
    const isArray = Array.isArray(target);
    const prevLength = isArray ? target.length : 0;
    target[key] = raw;
    if (had && Object.is(prev, raw) && !(isArray && key === "length")) return true;
    batch(() => {
      notify(target, key, raw);
      if (!had || isArray) notify(target, ITERATE);
      if (isArray) {
        const length = target.length;
        if (length !== prevLength) {
          notify(target, "length", length);
          for (let i = length; i < prevLength; i++) notify(target, String(i), undefined);
        }
      }
    });
    return true;
  },
  deleteProperty(target, key) {
    if (!hasOwn(target, key)) return true;
    delete target[key];
    batch(() => {
      notify(target, key, undefined);
      notify(target, ITERATE);
    });
    return true;
  },
  has(target, key) {
    if (typeof key !== "symbol") track(target, key);
    return Reflect.has(target, key);
  },
  ownKeys(target) {
    track(target, ITERATE);
    return Reflect.ownKeys(target).filter((key) => key !== PROXY && key !== SIGNALS);
  },
};

// Creates a reactive proxy around an object or array. Reads and writes are tracked per property, and iteration is tracked as one key.
export function store(initial = {}) {
  if (!wrappable(initial)) throw new TypeError("Smear: store needs a plain object or an array");
  return wrap(initial);
}
