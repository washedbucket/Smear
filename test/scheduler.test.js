import { afterEach, describe, expect, it, vi } from "./harness.js";
import { P0, P1, P2, P3, P4, runChunked, schedule, yieldToMain } from "../src/scheduler/index.js";

afterEach(() => {
  delete globalThis.scheduler;
});

describe("schedule", () => {
  it("resolves with the task result", async () => {
    await expect(schedule(() => 42)).resolves.toBe(42);
  });

  it("rejects when the task throws", async () => {
    await expect(
      schedule(() => {
        throw new Error("bad");
      }),
    ).rejects.toThrow("bad");
  });

  it("runs higher priorities first", async () => {
    const order = [];
    const tasks = [
      schedule(() => order.push("p3"), { priority: P3 }),
      schedule(() => order.push("p2"), { priority: P2 }),
      schedule(() => order.push("p1"), { priority: P1 }),
      schedule(() => order.push("p0"), { priority: P0 }),
    ];
    await Promise.all(tasks);
    expect(order).toEqual(["p0", "p1", "p2", "p3"]);
  });

  it("runs idle work after other priorities", async () => {
    const order = [];
    await Promise.all([schedule(() => order.push("idle"), { priority: P4 }), schedule(() => order.push("bg"), { priority: P3 })]);
    expect(order).toEqual(["bg", "idle"]);
  });

  it("cancels queued tasks with an AbortSignal", async () => {
    const controller = new AbortController();
    const spy = vi.fn();
    const task = schedule(spy, { signal: controller.signal });
    controller.abort();
    await expect(task).rejects.toBeTruthy();
    await schedule(() => {});
    expect(spy).not.toHaveBeenCalled();
    const aborted = AbortSignal.abort();
    await expect(schedule(spy, { signal: aborted })).rejects.toBeTruthy();
  });

  it("rejects invalid priorities", async () => {
    await expect(schedule(() => {}, { priority: 9 })).rejects.toThrow(RangeError);
  });

  it("uses scheduler.postTask when available", async () => {
    const postTask = vi.fn((fn) => Promise.resolve(fn()));
    globalThis.scheduler = { postTask };
    await schedule(() => 1, { priority: P0 });
    await schedule(() => 1, { priority: P2 });
    await schedule(() => 1, { priority: P3 });
    expect(postTask.mock.calls.map((call) => call[1].priority)).toEqual(["user-blocking", "user-visible", "background"]);
  });
});

describe("yielding", () => {
  it("yields to the event loop", async () => {
    let timer = false;
    setTimeout(() => {
      timer = true;
    }, 0);
    await yieldToMain();
    await new Promise((r) => setTimeout(r, 0));
    expect(timer).toBe(true);
  });

  it("processes items in chunks without blocking", async () => {
    const seen = [];
    await runChunked(
      Array.from({ length: 50 }, (_, i) => i),
      (n) => {
        const end = performance.now() + 0.5;
        while (performance.now() < end);
        seen.push(n);
      },
      { budget: 2 },
    );
    expect(seen.length).toBe(50);
    expect(seen[49]).toBe(49);
  });

  it("stops chunked work when aborted", async () => {
    const controller = new AbortController();
    const items = Array.from({ length: 100 }, (_, i) => i);
    const run = runChunked(
      items,
      (n) => {
        if (n === 10) controller.abort();
      },
      { signal: controller.signal },
    );
    await expect(run).rejects.toBeTruthy();
  });
});

describe("frame batching", async () => {
  const { measure, mutate } = await import("../src/scheduler/index.js");

  it("runs all reads before all writes in one frame", async () => {
    const log = [];
    const done = Promise.all([
      mutate(() => log.push("w1")),
      measure(() => log.push("r1")),
      mutate(() => log.push("w2")),
      measure(() => {
        log.push("r2");
        mutate(() => log.push("w3"));
        return 7;
      }),
    ]);
    const results = await done;
    await new Promise((r) => setTimeout(r, 50));
    expect(log).toEqual(["r1", "r2", "w1", "w2", "w3"]);
    expect(results[3]).toBe(7);
  });

  it("rejects when a task throws", async () => {
    await expect(
      measure(() => {
        throw new Error("read failed");
      }),
    ).rejects.toThrow("read failed");
  });
});
