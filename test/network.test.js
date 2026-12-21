import { afterEach, describe, expect, it, vi } from "./harness.js";
import {
  byConnection,
  compress,
  connectionInfo,
  createBatcher,
  createClient,
  decompress,
  HttpError,
  lines,
  ndjson,
} from "../src/network/index.js";

const tick = () => new Promise((r) => setTimeout(r, 0));

function fakeFetch(handler) {
  return vi.fn(async (url, init) => {
    if (init?.signal?.aborted) throw init.signal.reason;
    return handler(url, init);
  });
}

function deferredFetch() {
  const pending = [];
  const fetch = vi.fn(
    (url, init) =>
      new Promise((resolve, reject) => {
        pending.push({ resolve, url, init });
        init.signal?.addEventListener("abort", () => reject(init.signal.reason));
      }),
  );
  return { fetch, pending };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("request deduplication", () => {
  it("shares one in-flight GET between callers", async () => {
    const { fetch, pending } = deferredFetch();
    const client = createClient({ fetch });
    const a = client.request("http://api.test/user");
    const b = client.request("http://api.test/user");
    const c = client.request("http://api.test/user");
    await tick();
    expect(fetch).toHaveBeenCalledTimes(1);
    pending[0].resolve(new Response('{"id":1}'));
    const bodies = await Promise.all([a, b, c].map(async (p) => (await p).json()));
    expect(bodies).toEqual([{ id: 1 }, { id: 1 }, { id: 1 }]);
  });

  it("does not share requests with different headers or methods", async () => {
    const fetch = fakeFetch(() => new Response("ok"));
    const client = createClient({ fetch });
    await Promise.all([
      client.request("http://api.test/x", { headers: { authorization: "a" } }),
      client.request("http://api.test/x", { headers: { authorization: "b" } }),
      client.request("http://api.test/x", { method: "POST", body: "1" }),
      client.request("http://api.test/x", { method: "POST", body: "1" }),
    ]);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("aborts the network request only when every caller aborts", async () => {
    const { fetch, pending } = deferredFetch();
    const client = createClient({ fetch });
    const one = new AbortController();
    const two = new AbortController();
    const a = client.request("http://api.test/slow", { signal: one.signal });
    const b = client.request("http://api.test/slow", { signal: two.signal });
    await tick();
    one.abort(new Error("first"));
    await expect(a).rejects.toThrow("first");
    expect(pending[0].init.signal.aborted).toBe(false);
    two.abort(new Error("second"));
    await expect(b).rejects.toThrow("second");
    expect(pending[0].init.signal.aborted).toBe(true);
  });

  it("starts a new request after the previous one finished", async () => {
    const fetch = fakeFetch(() => new Response("ok"));
    const client = createClient({ fetch });
    await client.request("http://api.test/a");
    await client.request("http://api.test/a");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("caching", () => {
  it("serves fresh entries with cache-first and refetches after ttl", async () => {
    let time = 0;
    let n = 0;
    const fetch = fakeFetch(() => new Response(String(++n)));
    const client = createClient({ fetch, now: () => time });
    const get = async () => (await client.request("http://api.test/n", { cache: "cache-first", ttl: 1000 })).text();
    expect(await get()).toBe("1");
    expect(await get()).toBe("1");
    time = 1500;
    expect(await get()).toBe("2");
  });

  it("uses max-age when no ttl is given", async () => {
    let time = 0;
    const fetch = fakeFetch(() => new Response("x", { headers: { "cache-control": "max-age=10" } }));
    const client = createClient({ fetch, now: () => time });
    await client.request("http://api.test/m", { cache: "cache-first" });
    time = 9000;
    await client.request("http://api.test/m", { cache: "cache-first" });
    expect(fetch).toHaveBeenCalledTimes(1);
    time = 11000;
    await client.request("http://api.test/m", { cache: "cache-first" });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("never caches errors, no-store responses or network-only requests", async () => {
    const responses = [
      new Response("err", { status: 500 }),
      new Response("secret", { headers: { "cache-control": "no-store" } }),
      new Response("ok"),
      new Response("ok"),
      new Response("ok"),
    ];
    const fetch = fakeFetch(() => responses.shift());
    const client = createClient({ fetch, ttl: 60000 });
    await client.request("http://api.test/e", { cache: "cache-first" });
    await client.request("http://api.test/e", { cache: "cache-first" });
    await client.request("http://api.test/e", { cache: "cache-first" });
    expect(fetch).toHaveBeenCalledTimes(3);
    await client.request("http://api.test/o");
    await client.request("http://api.test/o");
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it("falls back to cache with network-first when offline", async () => {
    let online = true;
    const fetch = fakeFetch(() => {
      if (!online) throw new TypeError("offline");
      return new Response("fresh");
    });
    const client = createClient({ fetch });
    expect(await (await client.request("http://api.test/nf", { cache: "network-first" })).text()).toBe("fresh");
    online = false;
    expect(await (await client.request("http://api.test/nf", { cache: "network-first" })).text()).toBe("fresh");
    await expect(client.request("http://api.test/other", { cache: "network-first" })).rejects.toThrow("offline");
  });

  it("returns stale data and revalidates in the background", async () => {
    let time = 0;
    let n = 0;
    const fetch = fakeFetch(() => new Response(String(++n)));
    const client = createClient({ fetch, now: () => time, ttl: 1000 });
    const get = async () => (await client.request("http://api.test/s", { cache: "stale-while-revalidate" })).text();
    expect(await get()).toBe("1");
    time = 2000;
    expect(await get()).toBe("1");
    await tick();
    await tick();
    expect(await get()).toBe("2");
  });

  it("evicts least recently used entries and supports invalidation", async () => {
    const fetch = fakeFetch((url) => new Response(url));
    const client = createClient({ fetch, maxEntries: 2, ttl: 60000 });
    const get = (path) => client.request(`http://api.test/${path}`, { cache: "cache-first" });
    await get("a");
    await get("b");
    await get("a");
    await get("c");
    expect(fetch).toHaveBeenCalledTimes(3);
    await get("a");
    expect(fetch).toHaveBeenCalledTimes(3);
    await get("b");
    expect(fetch).toHaveBeenCalledTimes(4);
    client.invalidate("http://api.test/b");
    await get("b");
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it("rejects unknown strategies and reports HTTP errors from json", async () => {
    const client = createClient({ fetch: fakeFetch(() => new Response("no", { status: 404 })) });
    await expect(client.request("http://api.test/x", { cache: "always" })).rejects.toThrow(/unknown cache/);
    await expect(client.json("http://api.test/x")).rejects.toBeInstanceOf(HttpError);
  });

  it("passes the priority hint to fetch", async () => {
    const fetch = fakeFetch(() => new Response("ok"));
    await createClient({ fetch }).request("http://api.test/p", { priority: "low" });
    expect(fetch.mock.calls[0][1].priority).toBe("low");
  });
});

describe("batching", () => {
  it("groups keys into one call and dedupes them", async () => {
    const loadMany = vi.fn(async (ids) => ids.map((id) => ({ id })));
    const load = createBatcher(loadMany);
    const results = await Promise.all([load(1), load(2), load(1)]);
    expect(loadMany).toHaveBeenCalledTimes(1);
    expect(loadMany).toHaveBeenCalledWith([1, 2]);
    expect(results).toEqual([{ id: 1 }, { id: 2 }, { id: 1 }]);
  });

  it("splits at max size and propagates errors", async () => {
    const loadMany = vi.fn(async (ids) => new Map(ids.map((id) => [id, id * 2])));
    const load = createBatcher(loadMany, { max: 2 });
    expect(await Promise.all([load(1), load(2), load(3)])).toEqual([2, 4, 6]);
    expect(loadMany).toHaveBeenCalledTimes(2);
    const failing = createBatcher(async () => {
      throw new Error("down");
    });
    await expect(failing("x")).rejects.toThrow("down");
  });
});

describe("streaming", () => {
  function streamOf(chunks) {
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
          controller.close();
        },
      }),
    );
  }

  it("splits lines across chunk boundaries", async () => {
    const out = [];
    for await (const line of lines(streamOf(["a\r\nb", "c\n", "d"]))) out.push(line);
    expect(out).toEqual(["a", "bc", "d"]);
  });

  it("parses newline-delimited JSON", async () => {
    const out = [];
    for await (const item of ndjson(streamOf(['{"a":1}\n\n{"a"', ":2}\n"]))) out.push(item);
    expect(out).toEqual([{ a: 1 }, { a: 2 }]);
  });
});

describe("compression and adaptive loading", () => {
  it("round-trips data through native compression streams", async () => {
    const text = "smear ".repeat(200);
    const packed = await compress(text);
    expect(packed.length).toBeLessThan(text.length);
    expect(new TextDecoder().decode(await decompress(packed))).toBe(text);
  });

  it("chooses resources by connection quality", () => {
    vi.stubGlobal("navigator", { connection: { saveData: true, effectiveType: "4g", downlink: 10 } });
    expect(byConnection({ constrained: "small.jpg", normal: "large.jpg" })).toBe("small.jpg");
    expect(connectionInfo()).toEqual({ saveData: true, effectiveType: "4g", downlink: 10, constrained: true });
    vi.stubGlobal("navigator", { connection: { saveData: false, effectiveType: "4g" } });
    expect(byConnection({ constrained: "small.jpg", normal: "large.jpg" })).toBe("large.jpg");
  });
});
