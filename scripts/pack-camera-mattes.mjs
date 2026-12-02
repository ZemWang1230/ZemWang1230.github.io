import sharp from "sharp";

function edgeFade(distance) {
  const t = Math.max(0, Math.min(1, distance / 0.065));
  return t * t * (3 - 2 * t);
}

// Feather trusses that exit a finer photograph as the wider exposure takes over.
for (const key of [
  "window",
  "registered-approach",
  "front-approach",
  "phone-window",
  "front-window",
  "front-phone-window",
]) {
  const base = "public/opening/masks/" + key;
  const { data, info } = await sharp(base + ".png")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let y = 0; y < info.height; y++) {
    const v = (y + 0.5) / info.height;
    for (let x = 0; x < info.width; x++) {
      const u = (x + 0.5) / info.width,
        alpha = 4 * (y * info.width + x) + 3;
      data[alpha] = Math.round(
        data[alpha] * edgeFade(Math.min(u, 1 - u)) * edgeFade(Math.min(v, 1 - v)),
      );
    }
  }
  await sharp(data, { raw: info })
    .png({ palette: true, colours: 256, dither: 0 })
    .toFile(base + "-edge.png");
}
console.log("Packed the camera edge mattes.");
