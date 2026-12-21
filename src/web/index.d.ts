// Type declarations for the web runner entry point. They describe the options and result of runWeb, the window and document helpers, and the simulated DOM classes so editors can check calls made against them.

import type { Host } from "../index.js";

export interface RunWebOptions {
  html?: string;
  readFile?: (path: string) => string;
  execute?: (code: string, name: string, window: object) => void;
  host?: Host;
  viewport?: { width: number; height: number };
  scheme?: "dark" | "light";
  globals?: Record<string, unknown>;
}

export interface WebApp {
  document: object;
  window: Record<string, unknown>;
  host: Host;
  errors: { name: string; error: unknown }[];
  flush(): void;
  tree(): unknown;
}

// Function signatures matching the implementation in index.js, html.js and css.js.
export function runWeb(options?: RunWebOptions): WebApp;
export function createWindow(document: object, extra?: Record<string, unknown>): Record<string, unknown>;
export function parseHtml(source: string): { tag: string; attrs: Record<string, string>; children: unknown[] };
export function parseCss(text: string, env: { width: number; height: number; scheme: string }): unknown[];
// Class declarations for the simulated document, element and event types.
export class DDocument {}
export class DElement {}
export class DEvent {}
