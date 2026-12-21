// Runs work in priority order so that urgent updates are not blocked by background work. It uses the browser's native scheduler where available and falls back to a message-based queue. Long lists of work can be split into time slices so the page stays responsive.

// Priority levels, from most urgent (P0) to least urgent (P4). On the native scheduler, P0 and P1 map to user-blocking, P2 to user-visible and P3 to background.
export const P0 = 0;
export const P1 = 1;
export const P2 = 2;
export const P3 = 3;
export const P4 = 4;

const NATIVE_PRIORITY = ["user-blocking", "user-blocking", "user-visible", "background"];
const SLICE_MS = 5;

const queues = [[], [], [], []];
let pending = false;
let channel = null;

function now() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function nativeScheduler() {
  const s = globalThis.scheduler;
  return s !== undefined && s !== null && typeof s.postTask === "function" ? s : null;
}

function abortError(signal) {
  const reason = signal?.reason;
  if (reason !== undefined) return reason;
  return typeof DOMException === "function"
    ? new DOMException("The task was aborted", "AbortError")
    : Object.assign(new Error("The task was aborted"), { name: "AbortError" });
}

function macrotask(fn) {
  if (typeof MessageChannel === "function") {
    if (channel === null) {
      channel = new MessageChannel();
      channel.callbacks = [];
      // Node: the port holds the process open only while a callback is waiting.
      channel.port1.onmessage = () => {
        channel.callbacks.shift()();
        if (channel.callbacks.length === 0) channel.port1.unref?.();
      };
      channel.port2.unref?.();
    }
    channel.port1.ref?.();
    channel.callbacks.push(fn);
    channel.port2.postMessage(null);
  } else {
    setTimeout(fn, 0);
  }
}

function drain() {
  pending = false;
  const start = now();
  for (let p = 0; p < queues.length; p++) {
    const queue = queues[p];
    while (queue.length > 0) {
      const task = queue.shift();
      task.run();
      if (now() - start >= SLICE_MS) {
        requestDrain();
        return;
      }
      p = -1;
      break;
    }
  }
}

function requestDrain() {
  if (pending) return;
  pending = true;
  macrotask(drain);
}

function idleTask(run, signal) {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(run);
    signal?.addEventListener("abort", () => cancelIdleCallback(id), { once: true });
  } else {
    const id = setTimeout(run, 1);
    signal?.addEventListener("abort", () => clearTimeout(id), { once: true });
  }
}

// Queues a function at the given priority and returns a promise for its result. Priorities 0 to 3 go to the browser's native task scheduler when it exists; priority 4 always uses the library's own queue. Priorities outside 0 to 4 are rejected. An already aborted AbortSignal rejects the call.
export function schedule(fn, { priority = P2, signal } = {}) {
  if (!Number.isInteger(priority) || priority < P0 || priority > P4) {
    return Promise.reject(new RangeError(`Smear: priority must be an integer from 0 to 4, got ${priority}`));
  }
  if (signal?.aborted) return Promise.reject(abortError(signal));
  const native = nativeScheduler();
  if (native !== null && priority < P4) {
    return native.postTask(fn, { priority: NATIVE_PRIORITY[priority], signal });
  }
  return new Promise((resolve, reject) => {
    let done = false;
    const task = {
      run() {
        if (done) return;
        done = true;
        try {
          resolve(fn());
        } catch (error) {
          reject(error);
        }
      },
    };
    signal?.addEventListener(
      "abort",
      () => {
        if (done) return;
        done = true;
        if (priority < P4) {
          const queue = queues[priority];
          const index = queue.indexOf(task);
          if (index !== -1) queue.splice(index, 1);
        }
        reject(abortError(signal));
      },
      { once: true },
    );
    if (priority === P4) {
      idleTask(() => task.run(), signal);
    } else {
      queues[priority].push(task);
      requestDrain();
    }
  });
}

// Resolves when the browser is ready to continue, so long code can hand control back.
export function yieldToMain() {
  const native = globalThis.scheduler;
  if (native !== undefined && native !== null && typeof native.yield === "function") return native.yield();
  return new Promise((resolve) => macrotask(resolve));
}

// Calls fn for each item, yielding back to the browser each time the time budget is used up.
export async function runChunked(items, fn, { budget = SLICE_MS, signal } = {}) {
  let start = now();
  for (let i = 0; i < items.length; i++) {
    if (signal?.aborted) throw abortError(signal);
    fn(items[i], i);
    if (now() - start >= budget && i < items.length - 1) {
      await yieldToMain();
      start = now();
    }
  }
}

const reads = [];
const writes = [];
let framePending = false;

function nextFrame(fn) {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(fn);
  else setTimeout(fn, 16);
}

function runQueue(queue) {
  const tasks = queue.splice(0);
  for (let i = 0; i < tasks.length; i++) tasks[i]();
}

function flushFrame() {
  framePending = false;
  runQueue(reads);
  runQueue(writes);
  if (reads.length > 0 || writes.length > 0) requestFrame();
}

function requestFrame() {
  if (framePending) return;
  framePending = true;
  nextFrame(flushFrame);
}

function enqueue(queue, fn) {
  return new Promise((resolve, reject) => {
    queue.push(() => {
      try {
        resolve(fn());
      } catch (error) {
        reject(error);
      }
    });
    requestFrame();
  });
}

// Queue a read or a write so that reads of layout run together before writes to the DOM, which avoids repeated layout recalculation.
export function measure(fn) {
  return enqueue(reads, fn);
}

export function mutate(fn) {
  return enqueue(writes, fn);
}
