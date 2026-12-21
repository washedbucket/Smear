import { afterEach, beforeEach, describe, expect, it, vi } from "./harness.js";
import { registerServiceWorker } from "../src/network/index.js";
import {
  cacheFirst,
  cleanupCaches,
  isCacheable,
  networkFirst,
  precache,
  router,
  staleWhileRevalidate,
} from "../src/service-worker/index.js";

function memoryCaches() {
  const stores = new Map();
  return {
    stores,
    async open(name) {
      if (!stores.has(name)) {
        const entries = new Map();
        stores.set(name, {
          entries,
          async match(request) {
            const hit = entries.get(new Request(request).url);
            return hit ? hit.clone() : undefined;
          },
          async put(request, response) {
            entries.set(new Request(request).url, response.clone());
          },
        });
      }
      return stores.get(name);
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    },
  };
}

let caches;

beforeEach(() => {
  caches = memoryCaches();
  vi.stubGlobal("caches", caches);
  vi.stubGlobal("location", new URL("https://app.test/index.html"));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const req = (path) => new Request(`https://app.test${path}`);

describe("cache safety", () => {
  it("only caches successful same-origin or cors GET responses", () => {
    expect(isCacheable(req("/a"), new Response("ok"))).toBe(true);
    expect(isCacheable(new Request("https://app.test/a", { method: "POST" }), new Response("ok"))).toBe(false);
    expect(isCacheable(req("/a"), new Response("no", { status: 404 }))).toBe(false);
    expect(isCacheable(req("/a"), new Response("x", { headers: { "cache-control": "no-store" } }))).toBe(false);
    expect(isCacheable(req("/a"), new Response("x", { headers: { vary: "*" } }))).toBe(false);
    expect(isCacheable(req("/a"), { ok: true, type: "opaque", headers: new Headers() })).toBe(false);
  });
});

describe("strategies", () => {
  it("cache-first fetches once", async () => {
    const fetch = vi.fn(async () => new Response("v1"));
    vi.stubGlobal("fetch", fetch);
    expect(await (await cacheFirst(req("/app.js"), { cacheName: "c" })).text()).toBe("v1");
    expect(await (await cacheFirst(req("/app.js"), { cacheName: "c" })).text()).toBe("v1");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("network-first falls back to cache and supports a timeout", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("fresh")));
    await networkFirst(req("/data"), { cacheName: "c" });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect(await (await networkFirst(req("/data"), { cacheName: "c" })).text()).toBe("fresh");
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    expect(await (await networkFirst(req("/data"), { cacheName: "c", timeout: 10 })).text()).toBe("fresh");
    await expect(networkFirst(req("/none"), { cacheName: "c", timeout: 10 })).rejects.toThrow(/timeout/);
  });

  it("stale-while-revalidate returns cache and updates it", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(String(++n))));
    const waits = [];
    expect(await (await staleWhileRevalidate(req("/s"), { cacheName: "c" })).text()).toBe("1");
    expect(await (await staleWhileRevalidate(req("/s"), { cacheName: "c", waitUntil: (p) => waits.push(p) })).text()).toBe("1");
    await Promise.all(waits);
    expect(await (await staleWhileRevalidate(req("/s"), { cacheName: "c" })).text()).toBe("2");
  });

  it("precaches same-origin URLs only and cleans old caches", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("asset")));
    await precache("v2", ["/a.js", "/b.css"]);
    expect(caches.stores.get("v2").entries.size).toBe(2);
    await expect(precache("v2", ["https://evil.test/x.js"])).rejects.toThrow(/same-origin/);
    await caches.open("v1");
    await cleanupCaches(["v2"]);
    expect(await caches.keys()).toEqual(["v2"]);
  });
});

describe("router", () => {
  it("handles matching same-origin GET requests only", async () => {
    const handler = vi.fn(async () => new Response("routed"));
    const route = router([{ match: /\.js$/, handler, options: { cacheName: "c" } }]);
    const event = (request) => ({ request, respondWith: vi.fn(), waitUntil: vi.fn() });
    const hit = event(req("/app.js"));
    expect(route(hit)).toBe(true);
    expect(hit.respondWith).toHaveBeenCalled();
    expect(handler.mock.calls[0][1].cacheName).toBe("c");
    expect(route(event(req("/page")))).toBe(false);
    expect(route(event(new Request("https://cdn.test/app.js")))).toBe(false);
    expect(route(event(new Request("https://app.test/app.js", { method: "POST" })))).toBe(false);
  });
});

describe("registerServiceWorker", () => {
  it("refuses cross-origin scripts and scopes", async () => {
    const register = vi.fn(async () => "registration");
    vi.stubGlobal("navigator", { serviceWorker: { register } });
    await expect(registerServiceWorker("https://evil.test/sw.js")).rejects.toThrow(/same-origin/);
    await expect(registerServiceWorker("/sw.js", { scope: "https://evil.test/" })).rejects.toThrow(/same-origin/);
    expect(await registerServiceWorker("/sw.js", { scope: "/app/" })).toBe("registration");
    expect(register).toHaveBeenCalledWith("https://app.test/sw.js", { type: "module", scope: "https://app.test/app/" });
  });
});
