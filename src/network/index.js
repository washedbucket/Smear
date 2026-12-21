// Network helpers for the application. It has a cached and batched HTTP client, streaming readers for line-based and NDJSON responses, compression helpers, connection detection and service worker registration.

import { canPrefetch } from "../lazy/core.js";

const SAFE_METHODS = new Set(["GET", "HEAD"]);
const STRATEGIES = new Set(["network-only", "cache-first", "network-first", "stale-while-revalidate"]);

// Error class with the response status and body, thrown by the client for non-OK responses.
export class HttpError extends Error {
  constructor(response) {
    super(`HTTP ${response.status} ${response.statusText}`.trim());
    this.name = "HttpError";
    this.status = response.status;
    this.response = response;
  }
}

function abortReason(signal) {
  return signal.reason ?? Object.assign(new Error("The request was aborted"), { name: "AbortError" });
}

function baseUrl() {
  return typeof location !== "undefined" ? location.href : "http://localhost/";
}

function cacheControl(response) {
  const header = response.headers.get("cache-control") ?? "";
  const directives = header.toLowerCase().split(",").map((d) => d.trim());
  const maxAge = directives.find((d) => d.startsWith("max-age="));
  return {
    noStore: directives.includes("no-store"),
    maxAge: maxAge === undefined ? null : Number(maxAge.slice(8)) * 1000,
  };
}

function withSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortReason(signal));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

// Creates an HTTP client with an injectable fetch, an in-memory response cache (maxEntries and ttl options) and support for cancellation. Safe methods can be cached, others are sent as-is.
export function createClient({ fetch: fetchImpl, maxEntries = 100, ttl: defaultTtl = 0, now = Date.now } = {}) {
  const doFetch = fetchImpl ?? ((...args) => globalThis.fetch(...args));
  const inflight = new Map();
  const store = new Map();

  const keyOf = (method, url, headers) => {
    const entries = [...new Headers(headers)].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    return JSON.stringify([method, url, entries]);
  };

  const readCache = (key) => {
    const entry = store.get(key);
    if (entry === undefined) return undefined;
    store.delete(key);
    store.set(key, entry);
    return entry;
  };

  const isFresh = (entry) => now() - entry.time < entry.ttl;

  const toResponse = (entry) =>
    new Response(entry.body.slice(0), { status: entry.status, statusText: entry.statusText, headers: entry.headers });

  const write = async (key, response, ttl) => {
    if (!response.ok || response.type === "opaque") return;
    const control = cacheControl(response);
    if (control.noStore) return;
    const body = await response.clone().arrayBuffer();
    store.set(key, {
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers],
      body,
      time: now(),
      ttl: ttl ?? control.maxAge ?? defaultTtl,
    });
    while (store.size > maxEntries) store.delete(store.keys().next().value);
  };

  const network = (key, url, init, dedupe, signal) => {
    if (!dedupe) {
      return doFetch(url, { ...init, signal });
    }
    let entry = inflight.get(key);
    if (entry === undefined) {
      const controller = new AbortController();
      entry = { controller, waiters: 0, promise: null };
      entry.promise = Promise.resolve()
        .then(() => doFetch(url, { ...init, signal: controller.signal }))
        .finally(() => {
          if (inflight.get(key) === entry) inflight.delete(key);
        });
      inflight.set(key, entry);
    }
    const shared = entry;
    shared.waiters++;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      shared.waiters--;
      if (shared.waiters === 0 && inflight.get(key) === shared) {
        inflight.delete(key);
        shared.controller.abort();
      }
    };
    signal?.addEventListener("abort", release, { once: true });
    return withSignal(
      shared.promise.then((response) => {
        released = true;
        return response.clone();
      }),
      signal,
    );
  };

  const request = async (input, options = {}) => {
    const {
      method: rawMethod = "GET",
      headers,
      body,
      cache = "network-only",
      ttl,
      priority,
      signal,
      dedupe = true,
      ...rest
    } = options;
    if (!STRATEGIES.has(cache)) throw new TypeError(`Smear: unknown cache strategy ${cache}`);
    const method = rawMethod.toUpperCase();
    const url = new URL(String(input), baseUrl()).href;
    const safe = SAFE_METHODS.has(method);
    const init = { ...rest, method, headers, body };
    if (priority !== undefined) init.priority = priority;
    const key = keyOf(method, url, headers);
    const cacheable = safe && method === "GET" && cache !== "network-only";

    const fromNetwork = async () => {
      const response = await network(key, url, init, safe && dedupe, signal);
      if (cacheable) await write(key, response, ttl);
      return response;
    };

    if (!cacheable) return fromNetwork();
    const cached = readCache(key);

    if (cache === "cache-first") {
      if (cached !== undefined && isFresh(cached)) return toResponse(cached);
      return fromNetwork();
    }
    if (cache === "network-first") {
      try {
        return await fromNetwork();
      } catch (error) {
        if (signal?.aborted || cached === undefined) throw error;
        return toResponse(cached);
      }
    }
    if (cached !== undefined) {
      if (!isFresh(cached)) {
        network(key, url, init, true)
          .then((response) => write(key, response, ttl))
          .catch(() => {});
      }
      return toResponse(cached);
    }
    return fromNetwork();
  };

  const json = async (input, options) => {
    const response = await request(input, options);
    if (!response.ok) throw new HttpError(response);
    return response.json();
  };

  const invalidate = (match) => {
    for (const key of [...store.keys()]) {
      const url = JSON.parse(key)[1];
      const hit = typeof match === "function" ? match(url) : match === undefined || url.includes(new URL(match, baseUrl()).href);
      if (hit) store.delete(key);
    }
  };

  return { request, json, invalidate, clear: () => store.clear() };
}

// Collects single-item requests made within a short window (wait) into one call to loadMany, up to max items per call.
export function createBatcher(loadMany, { wait = 0, max = 100 } = {}) {
  let queue = new Map();
  let timer = null;

  const run = async () => {
    timer = null;
    const current = queue;
    queue = new Map();
    const keys = [...current.keys()];
    try {
      const results = await loadMany(keys);
      for (let i = 0; i < keys.length; i++) {
        const value = results instanceof Map ? results.get(keys[i]) : results[i];
        for (const waiter of current.get(keys[i])) waiter.resolve(value);
      }
    } catch (error) {
      for (const waiters of current.values()) for (const waiter of waiters) waiter.reject(error);
    }
  };

  return (key) =>
    new Promise((resolve, reject) => {
      const waiters = queue.get(key);
      if (waiters === undefined) queue.set(key, [{ resolve, reject }]);
      else waiters.push({ resolve, reject });
      if (queue.size >= max) {
        if (timer !== null) clearTimeout(timer);
        run();
      } else if (timer === null) {
        timer = setTimeout(run, wait);
      }
    });
}

// Async generators that yield each line of a streamed text response, or each parsed JSON value of an NDJSON stream.
export async function* lines(response) {
  if (response.body === null) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf("\n")) !== -1) {
        yield buffer.slice(0, index).replace(/\r$/, "");
        buffer = buffer.slice(index + 1);
      }
      if (done) break;
    }
    if (buffer !== "") yield buffer;
  } finally {
    reader.releaseLock();
  }
}

export async function* ndjson(response) {
  for await (const line of lines(response)) {
    if (line.trim() !== "") yield JSON.parse(line);
  }
}

async function pipeBytes(data, stream) {
  const input = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const output = new Blob([input]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(output).arrayBuffer());
}

// Compress or decompress bytes using the browser compression streams, gzip by default.
export function compress(data, format = "gzip") {
  if (typeof CompressionStream !== "function") throw new Error("Smear: CompressionStream is not supported here");
  return pipeBytes(data, new CompressionStream(format));
}

export function decompress(data, format = "gzip") {
  if (typeof DecompressionStream !== "function") throw new Error("Smear: DecompressionStream is not supported here");
  return pipeBytes(data, new DecompressionStream(format));
}

// Returns the reported network type and the save-data preference when the browser provides them.
export function connectionInfo() {
  const connection = typeof navigator === "undefined" ? undefined : navigator.connection;
  return {
    saveData: !!connection?.saveData,
    effectiveType: connection?.effectiveType ?? "unknown",
    downlink: connection?.downlink ?? null,
    constrained: !canPrefetch(),
  };
}

// Returns one of two values depending on whether the connection counts as constrained.
export function byConnection({ constrained, normal }) {
  return canPrefetch() ? normal : constrained;
}

// Registers a service worker script with the given scope and module type.
export async function registerServiceWorker(url, { scope, type = "module" } = {}) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  const script = new URL(url, location.href);
  if (script.origin !== location.origin) throw new Error("Smear: service worker script must be same-origin");
  const options = { type };
  if (scope !== undefined) {
    const resolved = new URL(scope, location.href);
    if (resolved.origin !== location.origin) throw new Error("Smear: service worker scope must be same-origin");
    options.scope = resolved.href;
  }
  return navigator.serviceWorker.register(script.href, options);
}
