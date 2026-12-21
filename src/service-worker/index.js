// Helpers for writing a service worker: caching strategies, precaching, cache cleanup and a small router for requests.

function origin() {
  return globalThis.location?.origin;
}

function sameOrigin(url) {
  return new URL(url, globalThis.location?.href).origin === origin();
}

// Decides whether a response can be stored in the cache.
export function isCacheable(request, response) {
  if (request.method !== "GET") return false;
  if (!response || !response.ok) return false;
  if (response.type !== "basic" && response.type !== "default" && response.type !== "cors") return false;
  const control = (response.headers.get("cache-control") ?? "").toLowerCase();
  if (control.includes("no-store")) return false;
  if ((response.headers.get("vary") ?? "").trim() === "*") return false;
  return true;
}

async function put(cacheName, request, response) {
  if (!isCacheable(request, response)) return;
  const cache = await caches.open(cacheName);
  await cache.put(request, response);
}

// Three standard caching strategies. Cache first serves cached copies when they exist. Network first tries the network and falls back to the cache, with an optional timeout. Stale while revalidate serves the cached copy and refreshes it in the background.
export async function cacheFirst(request, { cacheName }) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  await put(cacheName, request, response.clone());
  return response;
}

export async function networkFirst(request, { cacheName, timeout = 0 }) {
  const cache = await caches.open(cacheName);
  try {
    const pending = fetch(request);
    const response =
      timeout > 0
        ? await Promise.race([
            pending,
            new Promise((_, reject) => setTimeout(() => reject(new Error("Smear: network timeout")), timeout)),
          ])
        : await pending;
    await put(cacheName, request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw error;
  }
}

export async function staleWhileRevalidate(request, { cacheName, waitUntil }) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const update = fetch(request).then(async (response) => {
    await put(cacheName, request, response.clone());
    return response;
  });
  if (cached) {
    const background = update.catch(() => {});
    if (typeof waitUntil === "function") waitUntil(background);
    return cached;
  }
  return update;
}

// Stores the listed URLs in a named cache ahead of time.
export async function precache(cacheName, urls) {
  for (const url of urls) {
    if (!sameOrigin(url)) throw new Error(`Smear: precache only accepts same-origin URLs, got ${url}`);
  }
  const cache = await caches.open(cacheName);
  await Promise.all(
    urls.map(async (url) => {
      const request = new Request(new URL(url, globalThis.location?.href).href);
      const response = await fetch(request);
      if (!isCacheable(request, response)) throw new Error(`Smear: precache failed for ${url} (${response.status})`);
      await cache.put(request, response);
    }),
  );
}

// Deletes caches whose names are not in the keep list.
export async function cleanupCaches(keep) {
  const allowed = new Set(keep);
  const names = await caches.keys();
  await Promise.all(names.filter((name) => !allowed.has(name)).map((name) => caches.delete(name)));
}

function matches(match, url, request) {
  if (typeof match === "function") return match(url, request);
  if (match instanceof RegExp) return match.test(url.pathname);
  return url.pathname.startsWith(match);
}

// Chooses a caching strategy for each request based on its URL and method.
export function router(routes, { crossOrigin = false } = {}) {
  return (event) => {
    const request = event.request;
    if (request.method !== "GET") return false;
    const url = new URL(request.url);
    if (!crossOrigin && url.origin !== origin()) return false;
    for (const route of routes) {
      if (!matches(route.match, url, request)) continue;
      const waitUntil = typeof event.waitUntil === "function" ? (p) => event.waitUntil(p) : undefined;
      event.respondWith(route.handler(request, { ...route.options, waitUntil }));
      return true;
    }
    return false;
  };
}
