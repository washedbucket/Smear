import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { afterAll, describe, expect, it } from "./harness.js";
import { precompress } from "../src/compiler/index.js";

const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "img", "dist");

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("precompress", () => {
  it("writes smaller .br and .gz files next to text assets", () => {
    mkdirSync(join(dir, "assets"), { recursive: true });
    const js = "export const words = " + JSON.stringify(Array.from({ length: 2000 }, (_, i) => `word${i % 50}`)) + ";";
    writeFileSync(join(dir, "assets", "app.js"), js);
    writeFileSync(join(dir, "tiny.css"), "a{}");
    writeFileSync(join(dir, "photo.png"), Buffer.alloc(5000));
    try {
      symlinkSync(join(dir, "assets", "app.js"), join(dir, "link.js"));
    } catch (error) {
      if (error.code !== "EPERM") throw error;
    }
    const report = precompress(dir);
    expect(report.map((r) => r.file)).toEqual([join("assets", "app.js")]);
    const [entry] = report;
    expect(entry.brotli).toBeLessThan(entry.gzip);
    expect(entry.gzip).toBeLessThan(entry.size);
    expect(brotliDecompressSync(readFileSync(join(dir, "assets", "app.js.br"))).toString()).toBe(js);
    expect(gunzipSync(readFileSync(join(dir, "assets", "app.js.gz"))).toString()).toBe(js);
    expect(existsSync(join(dir, "tiny.css.br"))).toBe(false);
    expect(existsSync(join(dir, "photo.png.br"))).toBe(false);
    expect(existsSync(join(dir, "link.js.br"))).toBe(false);
  });
});
