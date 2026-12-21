// Helpers for component authors. They read values that may be signals, pass slots and snippets to children, and merge or split prop objects.

// Returns the current value of a plain value or a function.
export const read = (value) => (typeof value === "function" ? value() : value);

// Calls a slot function with arguments, or returns a plain value unchanged.
export function slot(value, ...args) {
  return typeof value === "function" ? value(...args) : value;
}

// Wraps a render function so it can be passed as a child and rendered where it is placed.
export function snippet(fn) {
  return fn;
}

// Combines several prop objects into one. Later sources win.
export function mergeProps(...sources) {
  return new Proxy(
    {},
    {
      get(_, key) {
        for (let i = sources.length - 1; i >= 0; i--) {
          const source = sources[i];
          if (source !== null && source !== undefined && key in source) {
            const value = source[key];
            if (value !== undefined) return value;
          }
        }
        return undefined;
      },
      has: (_, key) => sources.some((s) => s !== null && s !== undefined && key in s),
      ownKeys: () => [...new Set(sources.flatMap((s) => (s === null || s === undefined ? [] : Reflect.ownKeys(s))))],
      getOwnPropertyDescriptor: (_, key) => (sources.some((s) => s !== null && s !== undefined && key in s) ? { enumerable: true, configurable: true } : undefined),
    },
  );
}

// Divides a props object into one object per group of keys plus a rest object with everything else.
export function splitProps(props, ...groups) {
  const taken = new Set();
  const out = groups.map((keys) => {
    const picked = {};
    for (const key of keys) {
      taken.add(key);
      Object.defineProperty(picked, key, { enumerable: true, get: () => props[key] });
    }
    return picked;
  });
  const rest = {};
  for (const key of Reflect.ownKeys(props)) if (!taken.has(key)) Object.defineProperty(rest, key, { enumerable: true, get: () => props[key] });
  return [...out, rest];
}
