import assert from "node:assert/strict";
import {
  buildConnectedBackgroundMask,
  classifyPixel,
  coreAlphaForTier,
  isFlatBackgroundTone,
  matchesOpaqueBackground,
} from "../lib/pixel-color.ts";

assert.equal(
  matchesOpaqueBackground(0, 0, 0, { r: 0, g: 0, b: 0, a: 0 }),
  false,
  "transparent black corner must not classify opaque black outlines as background",
);

const black = classifyPixel(0, 0, 0, false);
assert.deepEqual(
  [black.r, black.g, black.b],
  [0, 0, 0],
  `black outline was remapped to rgb(${black.r}, ${black.g}, ${black.b})`,
);
assert.ok(
  coreAlphaForTier(black.tier) >= 0.95,
  `black outline core alpha was ${coreAlphaForTier(black.tier)}`,
);

const softInk = classifyPixel(72, 70, 68, false);
assert.deepEqual(
  [softInk.r, softInk.g, softInk.b],
  [0, 0, 0],
  `dark ink should snap to pure black, got rgb(${softInk.r}, ${softInk.g}, ${softInk.b})`,
);
assert.equal(softInk.tier, 0, "dark ink must stay in the dark particle tier");

const aaGray = classifyPixel(118, 116, 114, false);
assert.deepEqual(
  [aaGray.r, aaGray.g, aaGray.b],
  [14, 14, 14],
  `mid gray should remap to deep gray, got rgb(${aaGray.r}, ${aaGray.g}, ${aaGray.b})`,
);
assert.equal(aaGray.tier, 0, "deep gray must stay in the dark particle tier");

const softHair = classifyPixel(138, 135, 136, false);
assert.deepEqual(
  [softHair.r, softHair.g, softHair.b],
  [14, 14, 14],
  `soft hair AA gray should remap to deep gray, got rgb(${softHair.r}, ${softHair.g}, ${softHair.b})`,
);

const shirtRed = classifyPixel(223, 109, 109, false);
assert.ok(shirtRed.r >= 200, `shirt red became too dark (${shirtRed.r})`);
assert.ok(shirtRed.g <= 95 && shirtRed.b <= 95, "shirt red should deepen / gain chroma");
assert.ok(shirtRed.r - shirtRed.g >= 100, "shirt red lost contrast against green channel");
assert.ok(coreAlphaForTier(shirtRed.tier) >= 0.95, "shirt color core is too transparent");

const skin = classifyPixel(211, 209, 208, false);
assert.ok(Math.abs(skin.r - skin.b) <= 4, `skin fill should stay near-neutral (Δrb=${skin.r - skin.b})`);
assert.ok((skin.r + skin.g + skin.b) / 3 < 205, "skin fill should darken enough to read on white");

assert.equal(isFlatBackgroundTone(248, 241, 241, 255), true, "studio white wash should count as background tone");
assert.equal(isFlatBackgroundTone(32, 28, 28, 255), false, "dark subject pixels must not count as background tone");

// 5x5: white border around a light-gray subject island (same brightness family as skin/clothes).
const width = 5;
const height = 5;
const pixels = new Uint8ClampedArray(width * height * 4);
for (let y = 0; y < height; y += 1) {
  for (let x = 0; x < width; x += 1) {
    const index = (y * width + x) * 4;
    const inside = x >= 1 && x <= 3 && y >= 1 && y <= 3;
    const tone = inside ? 224 : 248;
    pixels[index] = tone;
    pixels[index + 1] = inside ? 224 : 241;
    pixels[index + 2] = inside ? 224 : 241;
    pixels[index + 3] = 255;
  }
}
// Dark ring so the inner light gray is not edge-connected through flat wash.
for (const [x, y] of [[1, 1], [2, 1], [3, 1], [1, 2], [3, 2], [1, 3], [2, 3], [3, 3]]) {
  const index = (y * width + x) * 4;
  pixels[index] = 40;
  pixels[index + 1] = 36;
  pixels[index + 2] = 36;
}
pixels[(2 * width + 2) * 4] = 224;
pixels[(2 * width + 2) * 4 + 1] = 224;
pixels[(2 * width + 2) * 4 + 2] = 224;

const mask = buildConnectedBackgroundMask(pixels, width, height);
assert.equal(mask[0], 1, "edge white must be removed");
assert.equal(mask[2 * width + 2], 0, "enclosed light subject pixel must be kept");
assert.equal(mask[1 * width + 1], 0, "subject outline must be kept");

console.log("Avatar particle colors map ink→black / gray→deep-gray and deepen subject chroma.");
console.log("Connected white backdrop is removed without eating the subject core.");
