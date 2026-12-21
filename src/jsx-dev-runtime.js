// The development version of the JSX runtime. It has the same API as jsx-runtime.js and is selected by the jsx-dev-runtime package export.

import { create, Fragment } from "./ui/elements.js";

const NO_CHILDREN = [];

export { Fragment };

// Same behaviour as in jsx-runtime.js. Kept as a separate file so bundlers can pick the development build.
export function jsx(type, props) {
  return create(type, props ?? {}, NO_CHILDREN);
}

export const jsxs = jsx;
export const jsxDEV = jsx;
