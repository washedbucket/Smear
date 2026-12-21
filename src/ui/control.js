// Control-flow helpers for templates. They choose which branch or list to show as values change, and they keep the DOM work limited to the parts that actually changed.

import { batch, computed, createRoot, effect, onCleanup, provide, signal, untrack, catchError } from "../reactivity/core.js";
import { SuspenseContext } from "../reactivity/resource.js";
import { currentHost, create, setOutro } from "./elements.js";
import { toNodes } from "./insert.js";
import { warn } from "./dev.js";

const read = (value) => (typeof value === "function" ? value() : value);
const call = (value, ...args) => (typeof value === "function" ? value(...args) : value);
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const identity = (item) => item;

// Shows then while test is true and otherwise (or nothing) while it is false. Branches are only rebuilt when the result of the test changes.
export function when(test, then, otherwise) {
  const on = computed(() => !!read(test));
  return () => (on() ? untrack(() => call(then)) : otherwise === undefined ? null : untrack(() => call(otherwise)));
}

// Chooses a render function by value. Cases may be an object keyed by value or a list of [test, render] pairs.
export function match(source, cases, fallback) {
  const pick = computed(() => {
    const value = read(source);
    if (Array.isArray(cases)) {
      for (let i = 0; i < cases.length; i++) {
        const test = cases[i][0];
        if (typeof test === "function" ? test(value) : Object.is(test, value)) return i;
      }
      return -1;
    }
    return hasOwn(cases, value) ? value : undefined;
  });
  return () => {
    const chosen = pick();
    const render = Array.isArray(cases) ? (chosen === -1 ? undefined : cases[chosen][1]) : chosen === undefined ? undefined : cases[chosen];
    if (render === undefined) return fallback === undefined ? null : untrack(() => call(fallback));
    return untrack(() => call(render));
  };
}

// Renders one row per item. Rows are keyed so they are reused when the list changes. The index passed to render is a signal.
export function each(list, key, render, fallback) {
  const host = currentHost();
  const keyOf = key ?? identity;
  let rows = new Map();
  onCleanup(() => {
    for (const row of rows.values()) row.dispose();
    rows = new Map();
  });
  const update = (items) => {
    const next = new Map();
    const order = [];
    batch(() => {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const k = keyOf(item, i);
        if (k === undefined) warn("each-key", "each() key function returned undefined");
        if (next.has(k)) {
          warn(`each-dup:${String(k)}`, `each() has duplicate key ${String(k)}; rows with the same key are dropped`);
          continue;
        }
        let row = rows.get(k);
        if (row === undefined) {
          row = { raw: item, item: signal(item), index: signal(i), nodes: [], dispose: null };
          createRoot((dispose) => {
            row.dispose = dispose;
            row.nodes = toNodes(host, render(row.item, row.index));
          });
        } else {
          if (!Object.is(row.raw, item)) {
            row.raw = item;
            row.item.set(() => item);
          }
          if (row.index.peek() !== i) row.index.set(() => i);
        }
        next.set(k, row);
        order.push(row);
      }
    });
    for (const [k, row] of rows) if (!next.has(k)) row.dispose();
    rows = next;
    const nodes = [];
    for (let i = 0; i < order.length; i++) for (let j = 0; j < order[i].nodes.length; j++) nodes.push(order[i].nodes[j]);
    return nodes;
  };
  return () => {
    const items = Array.from(read(list) ?? []);
    const length = items.length;
    if (length === 0 && fallback !== undefined) {
      untrack(() => {
        for (const row of rows.values()) row.dispose();
        rows = new Map();
      });
      return untrack(() => call(fallback));
    }
    return untrack(() => update(items));
  };
}

// Shows a pending view while a promise is unresolved, then the success or failure view.
export function awaitBlock(source, { pending, then: ok, catch: fail } = {}) {
  const state = signal({ status: "pending" });
  let version = 0;
  const run = (promise) => {
    const id = ++version;
    state.set(() => ({ status: "pending" }));
    Promise.resolve(promise).then(
      (value) => id === version && state.set(() => ({ status: "ready", value })),
      (error) => id === version && state.set(() => ({ status: "error", error })),
    );
  };
  if (typeof source === "function") effect(() => run(source()));
  else run(source);
  onCleanup(() => version++);
  return () => {
    const s = state();
    if (s.status === "pending") return pending === undefined ? null : untrack(() => call(pending));
    if (s.status === "ready") return ok === undefined ? null : untrack(() => ok(s.value));
    if (fail === undefined) throw s.error;
    return untrack(() => fail(s.error));
  };
}

// Catches errors thrown while rendering children and shows the fallback instead.
export function errorBoundary(render, fallback) {
  const failure = signal(null);
  const attempt = signal(0);
  const reset = () =>
    batch(() => {
      failure.set(null);
      attempt.set((n) => n + 1);
    });
  return () => {
    attempt();
    const failed = failure();
    if (failed !== null) return untrack(() => call(fallback, failed.error, reset));
    let out = null;
    catchError(
      () => {
        out = untrack(render);
      },
      (error) => failure.set(() => ({ error })),
    );
    return out;
  };
}

// Shows the fallback while resources inside the children are still loading.
export function suspense(render, fallback) {
  const waiting = new Set();
  const count = signal(0);
  const boundary = {
    add(item) {
      if (waiting.has(item)) return;
      waiting.add(item);
      count.set(waiting.size);
    },
    remove(item) {
      if (waiting.delete(item)) count.set(waiting.size);
    },
  };
  const content = provide(SuspenseContext, boundary, () => untrack(render));
  const hold = create("column", { height: () => (count() > 0 ? 0 : "auto"), clip: true }, [content]);
  return [when(() => count() > 0, fallback), hold];
}

// Renders children into another part of the host tree.
export function portal(render, props) {
  return create("div", { layer: true, ...props }, [render]);
}

// Animates children in and out using the duration, delay and curve options.
export function transition(render, { duration = 0.2, delay = 0, curve = "easeOut", appear = true, outro = true } = {}) {
  const host = currentHost();
  const nodes = toNodes(host, call(render));
  for (const node of nodes) {
    if (node.kind === "text") continue;
    host.set(node, "transition", { duration, delay, curve });
    if (appear) host.set(node, "appear", true);
    if (outro) setOutro(host, node, { duration, delay, curve });
  }
  return nodes;
}
