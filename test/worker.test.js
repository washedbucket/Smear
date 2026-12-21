import { afterEach, describe, expect, it } from "./harness.js";
import { expose, transfer, wrap } from "../src/worker/index.js";

const open = [];

function pair(handlers) {
  const channel = new MessageChannel();
  const stop = expose(handlers, channel.port2);
  const api = wrap(channel.port1);
  open.push(() => {
    stop();
    api.close();
    channel.port2.close();
  });
  return api;
}

afterEach(() => {
  while (open.length > 0) open.pop()();
});

describe("worker bridge", () => {
  it("calls exposed methods and returns results", async () => {
    const api = pair({ add: (a, b) => a + b, slow: async (x) => x * 2 });
    await expect(api.add(2, 3)).resolves.toBe(5);
    await expect(api.slow(21)).resolves.toBe(42);
    await expect(api.call("add", [1, 1])).resolves.toBe(2);
  });

  it("propagates errors", async () => {
    const api = pair({
      fail: () => {
        throw new RangeError("out of range");
      },
    });
    const error = await api.fail().catch((e) => e);
    expect(error.name).toBe("RangeError");
    expect(error.message).toBe("out of range");
  });

  it("only calls own exposed functions", async () => {
    const api = pair({ value: 1 });
    await expect(api.toString()).rejects.toThrow(/no method/);
    await expect(api.constructor()).rejects.toThrow(/no method/);
    await expect(api.value()).rejects.toThrow(/no method/);
    await expect(api.__proto__()).rejects.toThrow(/no method/);
  });

  it("transfers buffers instead of copying", async () => {
    const api = pair({
      sum: (buffer) => new Uint8Array(buffer).reduce((a, b) => a + b, 0),
      make: () => {
        const buffer = new Uint8Array([1, 2, 3]).buffer;
        return transfer(buffer, [buffer]);
      },
    });
    const buffer = new Uint8Array([1, 2, 3, 4]).buffer;
    await expect(api.sum(transfer(buffer, [buffer]))).resolves.toBe(10);
    expect(buffer.byteLength).toBe(0);
    const made = await api.make();
    expect(new Uint8Array(made)).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("is not a thenable and supports abort", async () => {
    const api = pair({ wait: () => new Promise((r) => setTimeout(() => r("late"), 50)) });
    expect(api.then).toBeUndefined();
    const controller = new AbortController();
    const result = api.call("wait", [], { signal: controller.signal });
    controller.abort(new Error("stop"));
    await expect(result).rejects.toThrow("stop");
  });

  it("ignores unrelated messages", async () => {
    const channel = new MessageChannel();
    const api = wrap(channel.port1);
    channel.port2.postMessage({ hello: "world" });
    channel.port2.postMessage(null);
    await new Promise((r) => setTimeout(r, 10));
    api.close();
    channel.port2.close();
  });
});
