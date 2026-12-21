// Animation support for the UI layer. It provides a clock that can be replaced by a manual clock for tests, easing curves, a tween that moves a value over time, and a spring that settles with physical parameters.

import { effect, onCleanup, signal, untrack } from "../reactivity/core.js";

const realClock = {
  now: () => (typeof performance !== "undefined" ? performance.now() : Date.now()) / 1000,
  frame: (fn) => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(() => fn()) : setTimeout(fn, 16)),
  timeout: (fn, ms) => setTimeout(fn, ms),
};

let clock = realClock;

// Replace or read the clock used by all animations.
export function setClock(next) {
  clock = next ?? realClock;
}

export function getClock() {
  return clock;
}

// Returns a clock that only advances when told to, which makes animation tests deterministic.
export function manualClock(start = 0) {
  let time = start;
  const frames = [];
  const timers = [];
  return {
    now: () => time,
    frame: (fn) => frames.push(fn),
    timeout: (fn, ms) => timers.push({ at: time + ms / 1000, fn }),
    advance(seconds, step = 1 / 60) {
      const end = time + seconds;
      while (time < end - 1e-9) {
        time = Math.min(end, time + step);
        for (const t of timers.splice(0)) {
          if (t.at <= time + 1e-9) t.fn();
          else timers.push(t);
        }
        for (const f of frames.splice(0)) f();
      }
    },
  };
}

function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (t) => ((ax * t + bx) * t + cx) * t;
  const sy = (t) => ((ay * t + by) * t + cy) * t;
  return (x) => {
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sx(t) - x;
      const d = (3 * ax * t + 2 * bx) * t + cx;
      if (Math.abs(err) < 1e-6 || Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    return sy(Math.min(1, Math.max(0, t)));
  };
}

// A table of named easing curves, built from cubic bezier control points. resolveCurve picks one by name, defaulting to easeOut.
export const curves = {
  linear: (t) => t,
  easeIn: bezier(0.42, 0, 1, 1),
  easeOut: bezier(0, 0, 0.58, 1),
  easeInOut: bezier(0.42, 0, 0.58, 1),
  back: (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
};

export function resolveCurve(curve = "easeOut") {
  if (typeof curve === "function") return curve;
  if (typeof curve === "string") return curves[curve] ?? curves.easeOut;
  if (Array.isArray(curve)) return bezier(...curve);
  if (curve?.bezier !== undefined) return bezier(...curve.bezier);
  if (curve?.spring !== undefined) {
    const { stiffness = 170, damping = 1 } = curve.spring;
    const w = Math.sqrt(stiffness);
    return (t) => {
      const x = t * 3;
      if (damping >= 1) return 1 - Math.exp(-w * x) * (1 + w * x);
      const wd = w * Math.sqrt(1 - damping * damping);
      return 1 - Math.exp(-damping * w * x) * (Math.cos(wd * x) + ((damping * w) / wd) * Math.sin(wd * x));
    };
  }
  return curves.easeOut;
}

function mix(a, b, t) {
  if (typeof a === "number") return a + (b - a) * t;
  return a.map((v, i) => v + (b[i] - v) * t);
}

// Returns a read function over a signal. The value moves from its current state to the source value over the given duration, delay and curve.
export function tween(source, { duration = 0.3, delay = 0, curve = "easeOut", clock: own } = {}) {
  const ease = resolveCurve(curve);
  const initial = untrack(source);
  const value = signal(initial);
  let from = initial;
  let to = initial;
  let started = 0;
  let version = 0;
  const step = (id) => {
    if (id !== version) return;
    const c = own ?? clock;
    const t = (c.now() - started - delay) / duration;
    if (t >= 1) {
      value.set(() => to);
      return;
    }
    value.set(() => mix(from, to, ease(Math.max(0, t))));
    c.frame(() => step(id));
  };
  effect(() => {
    const next = source();
    untrack(() => {
      if (Object.is(next, to)) return;
      from = value.peek();
      to = next;
      const c = own ?? clock;
      started = c.now();
      const id = ++version;
      step(id);
    });
  });
  onCleanup(() => version++);
  const read = () => value();
  read.peek = value.peek;
  return read;
}

// Returns a read function over a signal. The value follows the source with a spring, controlled by stiffness, damping, mass and precision.
export function spring(source, { stiffness = 170, damping = 26, mass = 1, precision = 0.001, clock: own } = {}) {
  const initial = untrack(source);
  const value = signal(initial);
  let velocity = 0;
  let target = initial;
  let last = 0;
  let version = 0;
  const step = (id) => {
    if (id !== version) return;
    const c = own ?? clock;
    const now = c.now();
    const dt = Math.min(0.064, Math.max(0.001, now - last));
    last = now;
    const x = value.peek();
    const force = -stiffness * (x - target) - damping * velocity;
    velocity += (force / mass) * dt;
    const next = x + velocity * dt;
    if (Math.abs(next - target) < precision && Math.abs(velocity) < precision) {
      velocity = 0;
      value.set(() => target);
      return;
    }
    value.set(() => next);
    c.frame(() => step(id));
  };
  effect(() => {
    const next = source();
    untrack(() => {
      if (Object.is(next, target)) return;
      target = next;
      last = (own ?? clock).now();
      const id = ++version;
      step(id);
    });
  });
  onCleanup(() => version++);
  const read = () => value();
  read.peek = value.peek;
  return read;
}
