import { describe, expect, it, vi } from "./harness.js";
import { batch, computed, createRoot, effect, onCleanup, onUncaughtError, selector, signal, untrack } from "../src/index.js";

function capture() {
  const errors = [];
  onUncaughtError((e) => errors.push(e));
  return { errors, stop: () => onUncaughtError(null) };
}

describe("signal", () => {
  it("reads, writes and updates with a function", () => {
    const count = signal(1);
    expect(count()).toBe(1);
    count.set(2);
    expect(count()).toBe(2);
    count.set((c) => c + 3);
    expect(count()).toBe(5);
    expect(count.peek()).toBe(5);
  });

  it("does not notify when the value is equal", () => {
    const count = signal(1);
    const spy = vi.fn(() => count());
    effect(spy);
    count.set(1);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("treats NaN as equal to NaN", () => {
    const value = signal(NaN);
    const spy = vi.fn(() => value());
    effect(spy);
    value.set(NaN);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("effect", () => {
  it("runs immediately and on every change", () => {
    const count = signal(0);
    const seen = [];
    effect(() => {
      seen.push(count());
    });
    count.set(1);
    count.set(2);
    expect(seen).toEqual([0, 1, 2]);
  });

  it("drops dependencies that are no longer read", () => {
    const show = signal(true);
    const a = signal("a");
    const b = signal("b");
    const spy = vi.fn(() => (show() ? a() : b()));
    effect(spy);
    show.set(false);
    expect(spy).toHaveBeenCalledTimes(2);
    a.set("a2");
    expect(spy).toHaveBeenCalledTimes(2);
    b.set("b2");
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it("stops after dispose", () => {
    const count = signal(0);
    const spy = vi.fn(() => count());
    const stop = effect(spy);
    stop();
    count.set(1);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("does not track reads inside untrack or peek", () => {
    const a = signal(0);
    const b = signal(0);
    const spy = vi.fn(() => {
      a();
      untrack(() => b());
      b.peek();
    });
    effect(spy);
    b.set(1);
    expect(spy).toHaveBeenCalledTimes(1);
    a.set(1);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("throws on an infinite update loop", () => {
    const count = signal(0);
    const { errors, stop } = capture();
    try {
      effect(() => {
        count.set(count() + 1);
      });
      expect(errors.map((e) => e.message)).toEqual([expect.stringMatching(/infinite update loop/)]);
      const other = signal(0);
      const seen = [];
      effect(() => seen.push(other()));
      other.set(1);
      expect(seen).toEqual([0, 1]);
    } finally {
      stop();
    }
  });

  it("keeps running other effects when one throws", () => {
    const count = signal(0);
    const seen = [];
    effect(() => {
      if (count() === 1) throw new Error("boom");
    });
    effect(() => {
      seen.push(count());
    });
    const { errors, stop } = capture();
    try {
      expect(() => count.set(1)).not.toThrow();
      expect(errors.map((e) => e.message)).toEqual(["boom"]);
      expect(seen).toEqual([0, 1]);
      count.set(2);
      expect(seen).toEqual([0, 1, 2]);
    } finally {
      stop();
    }
  });
});

describe("cleanup and ownership", () => {
  it("runs onCleanup before rerun and on dispose", () => {
    const count = signal(0);
    const log = [];
    const stop = effect(() => {
      const value = count();
      log.push(`run ${value}`);
      onCleanup(() => log.push(`cleanup ${value}`));
    });
    count.set(1);
    stop();
    expect(log).toEqual(["run 0", "cleanup 0", "run 1", "cleanup 1"]);
  });

  it("disposes nested effects when the parent reruns", () => {
    const outer = signal(0);
    const inner = signal(0);
    const innerSpy = vi.fn(() => inner());
    effect(() => {
      outer();
      effect(innerSpy);
    });
    expect(innerSpy).toHaveBeenCalledTimes(1);
    outer.set(1);
    expect(innerSpy).toHaveBeenCalledTimes(2);
    inner.set(1);
    expect(innerSpy).toHaveBeenCalledTimes(3);
  });

  it("runs the parent before a stale child in the same flush", () => {
    const show = signal(true);
    const log = [];
    effect(() => {
      if (show()) {
        effect(() => {
          log.push(`child sees ${show()}`);
        });
      }
    });
    show.set(false);
    expect(log).toEqual(["child sees true"]);
  });

  it("disposes everything in a root", () => {
    const count = signal(0);
    const spy = vi.fn(() => count());
    const cleanup = vi.fn();
    const dispose = createRoot((dispose) => {
      effect(spy);
      onCleanup(cleanup);
      return dispose;
    });
    dispose();
    count.set(1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("does not track reads inside createRoot", () => {
    const count = signal(0);
    const spy = vi.fn(() => {
      createRoot(() => count());
    });
    effect(spy);
    count.set(1);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("computed", () => {
  it("is lazy and cached", () => {
    const count = signal(1);
    const spy = vi.fn(() => count() * 2);
    const double = computed(spy);
    expect(spy).not.toHaveBeenCalled();
    expect(double()).toBe(2);
    expect(double()).toBe(2);
    expect(spy).toHaveBeenCalledTimes(1);
    count.set(2);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(double()).toBe(4);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("does not rerun effects when its value is unchanged", () => {
    const count = signal(1);
    const parity = computed(() => count() % 2);
    const spy = vi.fn(() => parity());
    effect(spy);
    count.set(3);
    expect(spy).toHaveBeenCalledTimes(1);
    count.set(4);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("is glitch free in a diamond", () => {
    const a = signal(1);
    const b = computed(() => a() + 1);
    const c = computed(() => a() * 10);
    const seen = [];
    effect(() => {
      seen.push(`${b()}-${c()}`);
    });
    a.set(2);
    expect(seen).toEqual(["2-10", "3-20"]);
  });

  it("chains computeds", () => {
    const a = signal(1);
    const b = computed(() => a() + 1);
    const c = computed(() => b() + 1);
    const seen = [];
    effect(() => {
      seen.push(c());
    });
    a.set(10);
    expect(seen).toEqual([3, 12]);
  });

  it("detects cycles", () => {
    const a = computed(() => a() + 1);
    expect(() => a()).toThrow(/cycle/);
  });
});

describe("batch", () => {
  it("runs effects once after the batch", () => {
    const a = signal(0);
    const b = signal(0);
    const seen = [];
    effect(() => {
      seen.push(`${a()}-${b()}`);
    });
    const result = batch(() => {
      a.set(1);
      b.set(2);
      return "done";
    });
    expect(result).toBe("done");
    expect(seen).toEqual(["0-0", "1-2"]);
  });

  it("supports nesting", () => {
    const a = signal(0);
    const spy = vi.fn(() => a());
    effect(spy);
    batch(() => {
      batch(() => a.set(1));
      expect(spy).toHaveBeenCalledTimes(1);
      a.set(2);
    });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(a()).toBe(2);
  });

  it("reads the new value inside the batch", () => {
    const a = signal(0);
    const double = computed(() => a() * 2);
    batch(() => {
      a.set(5);
      expect(a()).toBe(5);
      expect(double()).toBe(10);
    });
  });
});

describe("selector", () => {
  it("only notifies the previous and next key", () => {
    const selected = signal(1);
    let isSelected;
    const runs = new Map();
    createRoot(() => {
      isSelected = selector(selected);
      for (const id of [1, 2, 3, 4]) {
        runs.set(id, 0);
        effect(() => {
          isSelected(id);
          runs.set(id, runs.get(id) + 1);
        });
      }
    });
    expect([...runs.values()]).toEqual([1, 1, 1, 1]);
    selected.set(3);
    expect([...runs.values()]).toEqual([2, 1, 2, 1]);
    expect(isSelected(3)).toBe(true);
    expect(isSelected(1)).toBe(false);
    selected.set(3);
    expect([...runs.values()]).toEqual([2, 1, 2, 1]);
  });

  it("forgets keys that are no longer observed", () => {
    const selected = signal(0);
    let isSelected;
    let dispose;
    createRoot((d) => {
      dispose = d;
      isSelected = selector(selected);
    });
    const stop = createRoot((d) => {
      effect(() => isSelected(5));
      return d;
    });
    stop();
    selected.set(5);
    expect(isSelected(5)).toBe(true);
    dispose();
  });
});
