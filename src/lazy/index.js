// The public entry for the lazy module. It re-exports the feature loader helpers so applications can import them from the lazy package export.

export * from "./core.js";
// Re-exported from features.js.
export { loadFeature, featureNames, preloadFeatures } from "./features.js";
