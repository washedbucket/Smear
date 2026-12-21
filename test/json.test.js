import { afterEach, beforeEach, describe, expect, it, vi } from "./harness.js";
import { applyQuery, closeJSONWorker, fetchJSON } from "../src/json/index.js";

const rows = [
  { id: 1, name: "Ada", score: 90, tags: ["x"], meta: { team: "red" } },
  { id: 2, name: "Linus", score: 70, tags: ["y"], meta: { team: "blue" } },
  { id: 3, name: "Grace", score: 95, tags: ["x", "y"], meta: { team: "red" } },
  { id: 4, name: "Alan", score: 60, tags: [], meta: { team: "blue" } },
];

afterEach(() => {
  vi.unstubAllGlobals();
  closeJSONWorker();
});

describe("applyQuery", () => {
  it("filters, sorts, pages and selects", () => {
    const result = applyQuery(rows, {
      where: { "meta.team": "red", score: { gte: 80 } },
      sort: { by: "score", desc: true },
      select: ["id", "name"],
      limit: 1,
    });
    expect(result).toEqual({ items: [{ id: 3, name: "Grace" }], total: 2 });
  });

  it("supports in, contains, ne and nested sources", () => {
    expect(applyQuery(rows, { where: { id: { in: [2, 4] } } }).items.map((r) => r.id)).toEqual([2, 4]);
    expect(applyQuery(rows, { where: { name: { contains: "a" }, tags: { contains: "x" } } }).items.map((r) => r.id)).toEqual([1, 3]);
    expect(applyQuery(rows, { where: { id: { ne: 1 } }, offset: 1, sort: "score" }).items.map((r) => r.id)).toEqual([2, 3]);
    expect(applyQuery({ data: { list: rows } }, { from: "data.list", limit: 2 }).items.length).toBe(2);
  });

  it("rejects unsafe field names and unknown operators", () => {
    expect(() => applyQuery(rows, { select: ["__proto__"] })).toThrow(/invalid field/);
    expect(() => applyQuery(rows, { where: { "a.constructor": 1 } })).toThrow(/invalid field/);
    expect(() => applyQuery(rows, { where: { id: { regex: "." } } })).toThrow(/unknown query operator/);
    expect(() => applyQuery({}, {})).toThrow(/not an array/);
    expect(Object.getPrototypeOf(applyQuery(rows, { select: ["id"] }).items[0])).toBe(Object.prototype);
  });
});

describe("fetchJSON", () => {
  beforeEach(() => {
    vi.stubGlobal("location", new URL("https://app.test/index.html"));
  });

  it("runs the query on the main thread without workers", async () => {
    vi.stubGlobal("Worker", undefined);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(rows))));
    const result = await fetchJSON("/api/users", { query: { where: { score: { lt: 80 } }, select: ["name"] } });
    expect(result).toEqual({ items: [{ name: "Linus" }, { name: "Alan" }], total: 2 });
    expect(fetch.mock.calls[0][0]).toMatch(/\/api\/users$/);
  });

  it("reports HTTP errors", async () => {
    vi.stubGlobal("Worker", undefined);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 500, statusText: "Server Error" })));
    await expect(fetchJSON("/x")).rejects.toThrow("HTTP 500 Server Error");
  });

  it("falls back to the main thread when the worker fails", async () => {
    class BrokenWorker extends EventTarget {
      postMessage() {
        queueMicrotask(() => this.dispatchEvent(new Event("error")));
      }
      terminate() {}
    }
    vi.stubGlobal("Worker", BrokenWorker);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(rows))));
    const result = await fetchJSON("/x", { query: { limit: 1, select: ["id"] } });
    expect(result).toEqual({ items: [{ id: 1 }], total: 4 });
  });
});
