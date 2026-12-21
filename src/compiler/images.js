// Reads the pixel size of images so the compiler can write width and height attributes into the generated markup. This avoids layout shift when an image loads. It understands the header format of common raster files and SVG.

import { closeSync, openSync, readSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";

const HEADER_BYTES = 64 * 1024;

function readHeader(file) {
  const fd = openSync(file, "r");
  try {
    const size = Math.min(statSync(file).size, HEADER_BYTES);
    const buffer = Buffer.alloc(size);
    readSync(fd, buffer, 0, size, 0);
    return buffer;
  } finally {
    closeSync(fd);
  }
}

function svgSize(text) {
  const root = /<svg\b[^>]*>/i.exec(text);
  if (root === null) return null;
  const attr = (name) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']+)["']`, "i").exec(root[0])?.[1];
  const px = (value) => (value !== undefined && /^\d+(\.\d+)?(px)?$/.test(value.trim()) ? Math.round(parseFloat(value)) : null);
  const width = px(attr("width"));
  const height = px(attr("height"));
  if (width !== null && height !== null) return { width, height };
  const box = attr("viewBox")?.trim().split(/[\s,]+/).map(Number);
  if (box?.length === 4 && box[2] > 0 && box[3] > 0) return { width: Math.round(box[2]), height: Math.round(box[3]) };
  return null;
}

// Reads the width and height from the header bytes of an image buffer. Returns null when the format is not recognised.
export function imageSize(buffer) {
  if (buffer.length >= 24 && buffer.readUInt32BE(0) === 0x89504e47) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer.length >= 10 && buffer.toString("ascii", 0, 3) === "GIF") {
    return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
  }
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = buffer[offset + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const length = buffer.readUInt16BE(offset + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) };
      }
      offset += 2 + length;
    }
    return null;
  }
  if (buffer.length >= 30 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    const chunk = buffer.toString("ascii", 12, 16);
    if (chunk === "VP8X") return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
    if (chunk === "VP8 ") return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
    if (chunk === "VP8L") {
      const bits = buffer.readUInt32LE(21);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
    }
    return null;
  }
  const text = buffer.toString("utf8", 0, Math.min(buffer.length, 4096));
  if (/<svg\b/i.test(text)) return svgSize(text);
  return null;
}

function localFile(src, root) {
  if (root === undefined || /^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith("//")) return null;
  const path = src.split(/[?#]/)[0];
  let decoded;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  const base = resolve(root);
  const file = resolve(base, `.${decoded.startsWith("/") ? decoded : `/${decoded}`}`);
  const inside = relative(base, file);
  if (inside.startsWith("..") || isAbsolute(inside)) return null;
  try {
    return statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

// Resolves an image path against the project root, reads its size once (results are cached per path) and warns when the file cannot be found.
export function imageDimensions(src, { root, cache = new Map() } = {}, warn = () => {}) {
  const file = localFile(src, root);
  let size = null;
  if (file !== null) {
    if (!cache.has(file)) cache.set(file, imageSize(readHeader(file)));
    size = cache.get(file);
  }
  if (size === null) warn(`image src="${src}" has no width/height and its size could not be read; the layout may shift while it loads`);
  return size;
}
