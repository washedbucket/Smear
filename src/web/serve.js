// A small process entry point that runs a frontend in Node and talks to its parent process over standard input and output. Each line of input is a JSON message for the bridge, and each output message is written as a JSON line. Errors are reported as error messages instead of crashing the process.
//
// command line:
// Run with the path of a config module. The config supplies the HTML, the file reader and the viewport. Development mode is turned off, and logging goes to standard error so it does not mix with the message stream.

import { createInterface } from "node:readline";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createBridge } from "./bridge.js";
import { nodeExecutor } from "./node.js";
import { setDev } from "../ui/dev.js";

const file = process.argv[2];
if (file === undefined) {
  process.stderr.write("usage: node src/web/serve.js <config.mjs>\n");
  process.exit(2);
}
const config = (await import(pathToFileURL(resolve(file)).href)).default;
setDev(false);
const out = process.stdout;
const send = (message) => out.write(`${JSON.stringify(message)}\n`);
const log = (...args) => process.stderr.write(`${args.join(" ")}\n`);
const quiet = { log, info: log, warn: log, error: log, debug() {}, trace() {} };
process.on("uncaughtException", (error) => send({ t: "error", message: String(error?.stack ?? error) }));
process.on("unhandledRejection", (error) => send({ t: "error", message: String(error?.stack ?? error) }));

const bridge = createBridge({ send, html: config.html(), readFile: config.readFile, execute: nodeExecutor({ console: quiet }), viewport: config.viewport });
const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  if (line.trim() === "") return;
  try {
    bridge.receive(JSON.parse(line));
  } catch (error) {
    send({ t: "error", message: String(error?.stack ?? error) });
  }
});
lines.on("close", () => process.exit(0));
