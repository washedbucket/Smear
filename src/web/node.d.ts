// Type declarations for the Node.js helpers of the web runner. They give the signatures of nodeExecutor and loadFrontend.

import type { RunWebOptions, WebApp } from "./index.js";

// Returns the script execute function that runWeb expects.
export function nodeExecutor(extra?: Record<string, unknown>): NonNullable<RunWebOptions["execute"]>;
// Loads a frontend from disk and returns a WebApp.
export function loadFrontend(entry: string, options?: Partial<RunWebOptions>): WebApp;
