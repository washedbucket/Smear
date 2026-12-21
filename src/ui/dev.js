// Development switch and warning channel for the UI layer. Warnings are printed once per key so the same problem does not flood the console.

let dev = !(typeof process !== "undefined" && process.env?.NODE_ENV === "production");
let sink = (message) => console.warn(message);
const seen = new Set();

// Turn development mode on or off and read the current setting.
export function setDev(on) {
  dev = on === true;
}

export function isDev() {
  return dev;
}

// Registers a handler that receives every warning.
export function onWarn(fn) {
  sink = typeof fn === "function" ? fn : (message) => console.warn(message);
  seen.clear();
}

// Reports a warning once for the given key while development mode is on.
export function warn(key, message) {
  if (!dev || seen.has(key)) return;
  seen.add(key);
  sink(`Smear: ${message}`);
}
