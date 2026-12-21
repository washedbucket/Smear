// A registry of optional library features. Each feature is a dynamic import, so the code for network, scheduler, worker or router is only downloaded when a program asks for it.

import { preloadWhenIdle } from "./core.js";

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const FEATURES = {
  network: () => import("../network/index.js"),
  scheduler: () => import("../scheduler/index.js"),
  worker: () => import("../worker/index.js"),
  router: () => import("../router/index.js"),
};

const loaded = new Map();

// Loads one feature by name and caches the promise, so repeated calls share one download. Unknown names reject with an error.
export function loadFeature(name) {
  const loader = hasOwn(FEATURES, name) ? FEATURES[name] : undefined;
  if (loader === undefined) return Promise.reject(new Error(`Smear: unknown feature ${String(name)}`));
  let promise = loaded.get(name);
  if (promise === undefined) {
    promise = loader().catch((error) => {
      loaded.delete(name);
      throw error;
    });
    loaded.set(name, promise);
  }
  return promise;
}

// The list of feature names that can be loaded.
export const featureNames = Object.keys(FEATURES);

// Schedules the named features to be preloaded when the browser is idle.
export function preloadFeatures(...names) {
  return preloadWhenIdle(...names.map((name) => () => loadFeature(name)));
}
