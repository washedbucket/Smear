// Connects the UI layer to the native Nrl renderer. The native side exposes three functions, listed in REQUIRED_NRL_API, and this module checks that the bridge provides them before connecting.

import { setClock } from "./anim.js";
import { Host } from "./host.js";
import { mount } from "./mount.js";

// The list of native functions the bridge must provide: applying a JSON operation batch, polling for events, and rendering a snapshot to a pixmap.
export const REQUIRED_NRL_API = [
  "nrl_ui_apply(ptr, len): apply a JSON op batch (c create, s set, i insert/move, r remove, l listen) to a retained element tree",
  "nrl_ui_poll_event(): pop one {id, name, args} produced by the Ui event model for listened handlers",
  "nrl_ui_render_json(ptr, len, w, h, scale, background): render a snapshot tree to a pixmap (headless)",
];

export function connectNrl(bridge, options = {}) {
  const missing = ["apply", "onEvent"].filter((name) => typeof bridge?.[name] !== "function");
  if (missing.length > 0) {
    throw new Error(`Smear: the Nrl bridge has no ${missing.join(" or ")}; Nrl needs a node-level API first:\n  ${REQUIRED_NRL_API.join("\n  ")}`);
  }
  const clock = options.clock ?? bridge.clock;
  if (clock !== undefined) setClock(clock);
  const host = new Host({ sink: (ops) => bridge.apply(JSON.stringify(ops)), clock });
  bridge.onEvent((id, name, ...args) => host.dispatch(id, name, ...args));
  return host;
}

// Connects to the bridge and mounts the app with that host.
export function mountNrl(app, bridge, options = {}) {
  // Checks the bridge has apply and onEvent, sets the clock when one is given, and creates a Host that sends its operations to the bridge. Events from the bridge are passed to the host.
  return mount(app, { ...options, host: connectNrl(bridge, options) });
}
