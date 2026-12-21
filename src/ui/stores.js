// Small store primitives for sharing values between components. They are compatible in shape with common store conventions: a store is an object with a subscribe method.

import { createRoot, effect, onCleanup, signal, untrack } from "../reactivity/core.js";

// A store that can be set and updated. The optional start function runs when the first subscriber arrives and returns a stop function.
export function writable(value, start) {
  const subs = new Set();
  let stop = null;
  let starting = false;
  const set = (next) => {
    if (Object.is(next, value)) return;
    value = next;
    if (!starting) for (const run of [...subs]) run(next);
  };
  const update = (fn) => set(fn(value));
  return {
    set,
    update,
    subscribe(run) {
      subs.add(run);
      if (subs.size === 1 && typeof start === "function") {
        starting = true;
        try {
          const result = start(set, update);
          stop = typeof result === "function" ? result : null;
        } finally {
          starting = false;
        }
      }
      run(value);
      return () => {
        subs.delete(run);
        if (subs.size === 0 && stop !== null) {
          stop();
          stop = null;
        }
      };
    },
  };
}

// A store that only the start function can update.
export function readable(value, start) {
  return { subscribe: writable(value, start).subscribe };
}

// A store whose value is computed from other stores.
export function derived(stores, fn, initial) {
  const many = Array.isArray(stores);
  const list = many ? stores : [stores];
  const auto = fn.length < 2;
  return readable(initial, (set, update) => {
    const values = new Array(list.length);
    const seen = new Array(list.length).fill(false);
    let ready = 0;
    let cleanup;
    const run = () => {
      if (ready < list.length) return;
      if (typeof cleanup === "function") cleanup();
      cleanup = undefined;
      const arg = many ? values.slice() : values[0];
      if (auto) set(fn(arg));
      else {
        const result = fn(arg, set, update);
        cleanup = typeof result === "function" ? result : undefined;
      }
    };
    const stops = list.map((store, i) =>
      store.subscribe((value) => {
        values[i] = value;
        if (!seen[i]) {
          seen[i] = true;
          ready++;
        }
        run();
      }),
    );
    return () => {
      for (const stop of stops) stop();
      if (typeof cleanup === "function") cleanup();
    };
  });
}

// Reads the current value of a store once.
export function get(store) {
  let value;
  store.subscribe((v) => (value = v))();
  return value;
}

// Convert between a store and a signal-like reader.
export function fromStore(store) {
  const value = signal(get(store));
  const stop = store.subscribe((next) => value.set(() => next));
  onCleanup(stop);
  const read = () => value();
  read.peek = value.peek;
  if (typeof store.set === "function") read.set = (next) => store.set(typeof next === "function" ? next(value.peek()) : next);
  return read;
}

export function toStore(source) {
  return {
    subscribe(run) {
      let stop = () => {};
      createRoot((dispose) => {
        stop = dispose;
        effect(() => {
          const value = source();
          untrack(() => run(value));
        });
      });
      return stop;
    },
    set: typeof source.set === "function" ? (value) => source.set(() => value) : undefined,
  };
}
