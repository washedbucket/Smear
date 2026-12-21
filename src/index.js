// The main entry point of the library, exported as the package root. It collects the reactivity primitives, the UI element factories, the control-flow helpers, stores, animation, the Nrl bridge, snapshot rendering and the HTML and CSS converters into one import surface.
//
// re-exports:
// Reactivity: signal, computed, effect, batch, untrack, onCleanup, createRoot, selector, context helpers, catchError and onUncaughtError. Data: resource, store and unwrap. UI: createHost, Host, mount, the element factories and KINDS. Control flow: when, match, each, awaitBlock, errorBoundary, suspense, portal and transition. Lifecycle: onMount, onDestroy, tick and watch. Components: read, slot, snippet, mergeProps and splitProps. Stores: writable, readable, derived, get, fromStore and toStore. Animation: tween, spring, curves, setClock and manualClock. Native: connectNrl, mountNrl and REQUIRED_NRL_API. Snapshots: renderSnapshot, renderPixmap and dump. Development: setDev and onWarn. Converters: htmlToNrl, cssToNrl and isHtmlTag.

export {
  signal,
  computed,
  effect,
  batch,
  untrack,
  onCleanup,
  createRoot,
  selector,
  createContext,
  provide,
  useContext,
  catchError,
  getOwner,
  runWithOwner,
  onUncaughtError,
} from "./reactivity/core.js";
export { resource } from "./reactivity/resource.js";
export { store, unwrap } from "./reactivity/store.js";
export { createHost, Host } from "./ui/host.js";
export {
  h,
  Fragment,
  bind,
  div,
  row,
  column,
  stack,
  grid,
  text,
  button,
  input,
  textarea,
  image,
  icon,
  checkbox,
  switch_,
  slider,
  radio,
  select,
  tabs,
  dialog,
  list,
  deferred,
  elementCompiled,
  KINDS,
} from "./ui/elements.js";
export { mount } from "./ui/mount.js";
export { when, match, each, awaitBlock, errorBoundary, suspense, portal, transition } from "./ui/control.js";
export { onMount, onDestroy, tick, watch } from "./ui/lifecycle.js";
export { read, slot, snippet, mergeProps, splitProps } from "./ui/component.js";
export { writable, readable, derived, get, fromStore, toStore } from "./ui/stores.js";
export { tween, spring, curves, setClock, manualClock } from "./ui/anim.js";
export { connectNrl, mountNrl, REQUIRED_NRL_API } from "./ui/nrl.js";
export { renderSnapshot, renderPixmap, dump } from "./ui/snapshot.js";
export { setDev, onWarn } from "./ui/dev.js";
export { translate as htmlToNrl, style as cssToNrl, isHtmlTag } from "./ui/compat.js";
