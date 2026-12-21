// The JSX runtime for the automatic JSX transform. It lets JSX written in a project compile to calls that create Smear elements.

import { create, Fragment } from "./ui/elements.js";

const NO_CHILDREN = [];

export { Fragment };

// Creates one element or component by calling create() from the elements module with the given props and no children. The children are passed through props.
export function jsx(type, props) {
  return create(type, props ?? {}, NO_CHILDREN);
}

// Aliases of jsx. They exist because the transform expects these names in development and production builds.
export const jsxs = jsx;
export const jsxDEV = jsx;
