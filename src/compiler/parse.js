// The parser entry point the compiler uses. It also holds the default runtime module names that the compiler writes into generated imports.

import { parseSource } from "./parser.js";

// Object that maps roles (core, css, lazy, hmr, jsx) to the package paths the compiler imports from. Overrides can be passed to compile().
export const DEFAULT_RUNTIME = { core: "smearjs", css: "smearjs/css", lazy: "smearjs/lazy", hmr: "smearjs/hmr", jsx: "smearjs/jsx-runtime" };

// Parses source text as an ECMAScript module with location information so later steps can point at exact lines.
export function parseModule(code) {
  return parseSource(code);
}
