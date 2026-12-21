import { describe, expect, it, vi } from "./harness.js";
import { createRoot, derived, fromStore, get, readable, signal, toStore, writable } from "../src/index.js";

describe("stores", () => {
  it("writable notifies on change only", () => {
    const store = writable(1);
    const seen = [];
    const stop = store.subscribe((v) => seen.push(v));
    store.set(1);
    store.set(2);
    store.update((v) => v + 1);
    stop();
    store.set(9);
    expect(seen).toEqual([1, 2, 3]);
  });

  it("readable starts and stops with its subscribers", () => {
    const stop = vi.fn();
    const store = readable(0, (set) => {
      set(5);
      return stop;
    });
    const off = store.subscribe(() => {});
    expect(get(store)).toBe(5);
    off();
    expect(stop).toHaveBeenCalled();
  });

  it("derived recomputes from its sources", () => {
    const a = writable(1);
    const b = writable(2);
    const sum = derived([a, b], ([x, y]) => x + y);
    const seen = [];
    sum.subscribe((v) => seen.push(v));
    a.set(10);
    expect(seen).toEqual([3, 12]);
  });

  it("converts to and from signals", () => {
    const store = writable(1);
    createRoot((dispose) => {
      const value = fromStore(store);
      expect(value()).toBe(1);
      store.set(2);
      expect(value()).toBe(2);
      value.set(3);
      expect(get(store)).toBe(3);
      dispose();
    });
    const source = signal(1);
    const seen = [];
    const stop = toStore(source).subscribe((v) => seen.push(v));
    source.set(2);
    stop();
    expect(seen).toEqual([1, 2]);
  });
});
