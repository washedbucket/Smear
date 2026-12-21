// Adapter for running a Smear app inside the LwLaF host. It exposes the host's bridge as a few small helpers: call a command, read a reactive command result, and listen to host events.

import { signal, onCleanup } from "../reactivity/core.js";
import { resource } from "../reactivity/resource.js";

const bridge = () => {
  if (!globalThis.lwlaf) throw new Error("Smear: not running inside an LwLaF app");
  return globalThis.lwlaf;
};

// Calls a named command on the host and returns its promise. Throws when the app is not running inside LwLaF.
export function invoke(name, args) {
  return bridge().invoke(name, args);
}

// Returns a reactive resource for a command. When args is a function, the command runs again whenever the values it reads change.
export function command(name, args) {
  return typeof args === "function" ? resource(args, (a) => invoke(name, a)) : resource(() => invoke(name, args));
}

// Returns a signal that updates each time the host emits the named event. The listener is removed when the owning scope is cleaned up.
export function event(name, initial) {
  const value = signal(initial);
  const stop = bridge().listen(name, (e) => value.set(() => e.payload));
  onCleanup(() => stop());
  return value;
}
