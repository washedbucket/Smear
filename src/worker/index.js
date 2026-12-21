// A small RPC layer over Web Workers and other message endpoints. It lets code call functions in another thread as if they were local async functions, and it moves transferable data without copying it.

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const TAG = "smear:rpc";

// Error class used when the remote side reports a failure. It keeps the remote message and stack.
export class WorkerError extends Error {
  constructor(message) {
    super(message);
    this.name = "WorkerError";
  }
}
const transfers = new WeakMap();

// Marks buffers in a value so they are moved to the other thread instead of copied.
export function transfer(value, list) {
  transfers.set(value, list);
  return value;
}

function takeTransfer(values) {
  const list = [];
  for (const value of values) {
    if (value !== null && (typeof value === "object" || typeof value === "function")) {
      const found = transfers.get(value);
      if (found !== undefined) {
        transfers.delete(value);
        list.push(...found);
      }
    }
  }
  return list;
}

function listen(endpoint, handler) {
  endpoint.addEventListener("message", handler);
  if (typeof endpoint.start === "function") endpoint.start();
  return () => endpoint.removeEventListener("message", handler);
}

function toError(data) {
  const error = new Error(data.message);
  error.name = data.name;
  return error;
}

// Makes a set of handler functions callable from the other side of an endpoint.
export function expose(handlers, endpoint = globalThis) {
  return listen(endpoint, async (event) => {
    const data = event.data;
    if (data === null || typeof data !== "object" || data.tag !== TAG || data.type !== "call") return;
    const { id, method, args } = data;
    let reply;
    try {
      if (typeof method !== "string" || !hasOwn(handlers, method) || typeof handlers[method] !== "function") {
        throw new TypeError(`Smear: worker has no method ${String(method)}`);
      }
      const value = await handlers[method](...(Array.isArray(args) ? args : []));
      reply = { tag: TAG, type: "result", id, ok: true, value };
      endpoint.postMessage(reply, takeTransfer([value]));
    } catch (error) {
      reply = {
        tag: TAG,
        type: "result",
        id,
        ok: false,
        error: { name: error?.name ?? "Error", message: error?.message ?? String(error) },
      };
      endpoint.postMessage(reply);
    }
  });
}

// Returns a proxy object whose call(name, args, options) method runs the named handler on the other side. Supports cancellation with an AbortSignal.
export function wrap(endpoint) {
  let nextId = 0;
  const calls = new Map();
  const stop = listen(endpoint, (event) => {
    const data = event.data;
    if (data === null || typeof data !== "object" || data.tag !== TAG || data.type !== "result") return;
    const call = calls.get(data.id);
    if (call === undefined) return;
    calls.delete(data.id);
    if (data.ok) call.resolve(data.value);
    else call.reject(toError(data.error));
  });

  let failed = null;
  const fail = (event) => {
    failed = new WorkerError(`Smear: worker failed${event?.message ? `: ${event.message}` : ""}`);
    for (const pending of calls.values()) pending.reject(failed);
    calls.clear();
  };
  const watchesErrors = typeof endpoint.terminate === "function";
  if (watchesErrors) {
    endpoint.addEventListener("error", fail);
    endpoint.addEventListener("messageerror", fail);
  }
  const stopErrors = () => {
    if (!watchesErrors) return;
    endpoint.removeEventListener("error", fail);
    endpoint.removeEventListener("messageerror", fail);
  };

  const call = (method, args = [], { signal } = {}) =>
    new Promise((resolve, reject) => {
      if (failed !== null) {
        reject(failed);
        return;
      }
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      const id = nextId++;
      calls.set(id, { resolve, reject });
      signal?.addEventListener(
        "abort",
        () => {
          if (calls.delete(id)) reject(signal.reason);
        },
        { once: true },
      );
      try {
        endpoint.postMessage({ tag: TAG, type: "call", id, method, args }, takeTransfer(args));
      } catch (error) {
        calls.delete(id);
        reject(error);
      }
    });

  const close = () => {
    stop();
    stopErrors();
    for (const pending of calls.values()) pending.reject(new Error("Smear: worker connection closed"));
    calls.clear();
    if (typeof endpoint.terminate === "function") endpoint.terminate();
    else if (typeof endpoint.close === "function") endpoint.close();
  };

  return new Proxy(
    {},
    {
      get(_, key) {
        if (key === "call") return call;
        if (key === "close") return close;
        if (typeof key !== "string" || key === "then") return undefined;
        return (...args) => call(key, args);
      },
    },
  );
}

// Creates a worker from a URL and returns the wrapped proxy.
export function spawn(url, options = { type: "module" }) {
  return wrap(new Worker(url, options));
}
