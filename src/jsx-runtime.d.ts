// Type declarations for the JSX runtime. They give editors the types for jsx, jsxs, jsxDEV and Fragment.

import type { Child, Component, Elements, NodeHandle } from "./index.js";

// Typed as functions that take a component or tag and its props and return an element.
export function jsx(type: keyof Elements | Component<any>, props: Record<string, unknown> | null, key?: string): Child;
export const jsxs: typeof jsx;
export const jsxDEV: typeof jsx;
export { Fragment } from "./index.js";

export namespace JSX {
  type Element = Child;
  interface IntrinsicElements extends Elements {}
  interface ElementChildrenAttribute {
    children: {};
  }
}
