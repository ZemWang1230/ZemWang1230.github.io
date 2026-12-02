import { readFile } from "node:fs/promises";
import sharp from "sharp";
import yaml from "js-yaml";

const marks = yaml.safeLoad(await readFile("config.yaml", "utf8")).opening.landmarks;
const art = JSON.parse(await readFile("public/opening/plates.json", "utf8"));
function ease(n, lo, hi) {
  const t = Math.max(0, Math.min(1, (n - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}
async function pack(key, suffix, weight) {
  const { data, info } = await sharp("public/opening/masks/" + key + ".png")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++) {
      const i = 4 * (y * info.width + x) + 3;
      data[i] = Math.round(data[i] * weight((x + 0.5) / info.width, (y + 0.5) / info.height));
    }
  await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png({ palette: true, colours: 256, dither: 0 })
    .toFile("public/opening/masks/" + key + "-" + suffix + ".png");
}
// All coverage is derived from the registered, hand-checked station alpha. The edge ramp
// only affects struts that leave the photographic frame as that level recedes.
for (const key of ["window", "approach", "phone-window"]) {
  await pack(
    key,
    "edge",
    (x, y) => ease(Math.min(x, 1 - x), 0, 0.065) * ease(Math.min(y, 1 - y), 0, 0.065),
  );
}
for (const [finer, parent] of [
  ["window", "approach"],
  ["approach", "orbit"],
  ["phone-window", "phone-orbit"],
]) {
  const widthRatio = marks[parent][2] / marks[finer][2];
  const heightRatio =
    (widthRatio * (art[parent].width / art[parent].height)) / (art[finer].width / art[finer].height);
  const [x0, y0] = marks[parent];
  const [pinX, pinY] = marks[finer];
  // Outer trusses may appear beyond the preceding photograph. Its whole field and the
  // exterior's corresponding station (including both mast tips) belong to the detail layer.
  const bounds = {
    approach: [0.41, 0.075, 0.91, 0.99],
    orbit: [0.52, 0.39, 0.77, 0.77],
    "phone-orbit": [0.49, 0.45, 0.78, 0.65],
  }[parent];
  const outside = (x, y, l, top, r, bottom) => Math.max(l - x, x - r, top - y, y - bottom);
  await pack(parent, "arms", (x, y) => {
    const u = (x - x0) / widthRatio + pinX,
      v = (y - y0) / heightRatio + pinY;
    return (
      ease(outside(u, v, 0.025, 0.025, 0.975, 0.975), 0, 0.09) * ease(outside(x, y, ...bounds), 0, 0.012)
    );
  });
}
console.log("Packed six static compositor mattes.");
