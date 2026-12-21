import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "./harness.js";
import { compile } from "../src/compiler/index.js";
import { imageDimensions, imageSize } from "../src/compiler/images.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "img");

function png(width, height) {
  const b = Buffer.alloc(33);
  b.writeUInt32BE(0x89504e47, 0);
  b.writeUInt32BE(0x0d0a1a0a, 4);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

function gif(width, height) {
  const b = Buffer.alloc(13);
  b.write("GIF89a", 0, "ascii");
  b.writeUInt16LE(width, 6);
  b.writeUInt16LE(height, 8);
  return b;
}

function jpeg(width, height) {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.alloc(16)]);
}

function webp(width, height) {
  const b = Buffer.alloc(30);
  b.write("RIFF", 0, "ascii");
  b.write("WEBP", 8, "ascii");
  b.write("VP8X", 12, "ascii");
  b.writeUIntLE(width - 1, 24, 3);
  b.writeUIntLE(height - 1, 27, 3);
  return b;
}

beforeAll(() => {
  mkdirSync(join(root, "photos"), { recursive: true });
  writeFileSync(join(root, "logo.png"), png(120, 40));
  writeFileSync(join(root, "anim.gif"), gif(16, 16));
  writeFileSync(join(root, "photos", "cat.jpg"), jpeg(800, 600));
  writeFileSync(join(root, "hero.webp"), webp(1920, 1080));
  writeFileSync(join(root, "icon.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 32"></svg>');
});

describe("imageSize", () => {
  it("reads dimensions from image headers", () => {
    expect(imageSize(png(120, 40))).toEqual({ width: 120, height: 40 });
    expect(imageSize(gif(16, 16))).toEqual({ width: 16, height: 16 });
    expect(imageSize(jpeg(800, 600))).toEqual({ width: 800, height: 600 });
    expect(imageSize(webp(1920, 1080))).toEqual({ width: 1920, height: 1080 });
    expect(imageSize(Buffer.from('<svg width="10" height="20"></svg>'))).toEqual({ width: 10, height: 20 });
    expect(imageSize(Buffer.from("not an image"))).toBeNull();
  });
});

describe("imageDimensions", () => {
  it("reads local files and never leaves the root", () => {
    const warnings = [];
    const warn = (w) => warnings.push(w);
    expect(imageDimensions("/logo.png", { root }, warn)).toEqual({ width: 120, height: 40 });
    expect(imageDimensions("photos/cat.jpg", { root }, warn)).toEqual({ width: 800, height: 600 });
    expect(imageDimensions("/icon.svg", { root }, warn)).toEqual({ width: 24, height: 32 });
    expect(warnings).toEqual([]);
    expect(imageDimensions("/missing.png", { root }, warn)).toBeNull();
    expect(imageDimensions("/../../package.json", { root }, warn)).toBeNull();
    expect(imageDimensions("https://cdn.example/x.png", { root }, warn)).toBeNull();
    expect(warnings).toHaveLength(3);
  });
});

describe("compile with images", () => {
  it("adds width and height to image elements and reports the rest with locations", () => {
    const code = `import { h } from "smearjs";\nexport const a = h("image", { src: "/logo.png" });\nexport const b = h("image", { src: "/nope.png" });`;
    const result = compile(code, { filename: "view.js", images: { root } });
    expect(result.code).toContain('"width":120,"height":40');
    expect(result.warnings).toEqual([expect.stringMatching(/image src="\/nope\.png"/)]);
    expect(compile(code, { images: false }).code).not.toContain('"width":120');
  });

  it("keeps explicit sizes", () => {
    const code = `import { h } from "smearjs";\nexport const a = h("image", { src: "/logo.png", width: 10, height: 5 });`;
    const result = compile(code, { images: { root } });
    expect(result.code).toContain('"width":10,"height":5');
  });
});
