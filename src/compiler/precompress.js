// Writes compressed copies of built files next to the originals so a web server can send them without compressing on every request. It is run after the build.

import { lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const DEFAULT_EXTENSIONS = [".js", ".mjs", ".css", ".html", ".json", ".svg", ".txt", ".xml", ".wasm"];

function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) walk(path, out);
    else if (stat.isFile()) out.push(path);
  }
  return out;
}

// Walks the folder, skips files smaller than minSize (1024 bytes by default) and writes .br and .gz copies for files with the listed extensions. Brotli and gzip can each be turned off.
export function precompress(dir, { extensions = DEFAULT_EXTENSIONS, minSize = 1024, brotli = true, gzip = true } = {}) {
  const root = resolve(dir);
  const report = [];
  for (const file of walk(root, [])) {
    if (!extensions.includes(extname(file).toLowerCase())) continue;
    const data = readFileSync(file);
    if (data.length < minSize) continue;
    const entry = { file: relative(root, file), size: data.length, brotli: null, gzip: null };
    if (brotli) {
      const packed = brotliCompressSync(data, {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length },
      });
      if (packed.length < data.length) {
        writeFileSync(`${file}.br`, packed);
        entry.brotli = packed.length;
      }
    }
    if (gzip) {
      const packed = gzipSync(data, { level: 9 });
      if (packed.length < data.length) {
        writeFileSync(`${file}.gz`, packed);
        entry.gzip = packed.length;
      }
    }
    report.push(entry);
  }
  return report;
}
