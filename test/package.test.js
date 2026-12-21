import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "./harness.js";
import pkg from "../package.json" with { type: "json" };
import { compile } from "../src/compiler/index.js";

const root = fileURLToPath(new URL("..", import.meta.url));

describe("package", () => {
  it("resolves every public entry point through the exports map", () => {
    const entries = Object.keys(pkg.exports).filter((key) => key !== "./package.json");
    const script = entries
      .map((key) => `await import(${JSON.stringify(key === "." ? pkg.name : `${pkg.name}${key.slice(1)}`)});`)
      .join("");
    expect(() => execFileSync(process.execPath, ["--input-type=module", "-e", script], { cwd: root })).not.toThrow();
  });

  it("has no runtime dependencies", () => {
    expect(pkg.dependencies ?? {}).toEqual({});
  });

});
