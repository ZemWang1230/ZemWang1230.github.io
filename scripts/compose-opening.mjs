import { readFile } from "node:fs/promises";
import sharp from "sharp";

// Rectify just the painted globe and its atmosphere. The sun and the surrounding
// star field keep their original pixels. All subsequent camera scaling is uniform.
export async function sphericalSky(layout, { width, height }, [x, y, rx], nativeDisk) {
  const file = "design/opening/compositing/sky-" + layout + ".png";
  const [a, b] = nativeDisk.semiaxes;
  const radius = rx * width,
    angle = (nativeDisk.majorAxisDegrees * Math.PI) / 180;
  const u = Math.cos(angle),
    v = Math.sin(angle),
    k = radius / a,
    m = radius / b;
  const cross = (k - m) * u * v;
  const halo = Math.ceil(Math.max(radius, a, b) * 1.08);
  const source = Math.ceil(Math.max(radius, a, b) * 1.14);
  const side = 2 * halo + 1;
  // A linear map takes the measured principal axes to equal radii. Keeping the
  // patch centered preserves its rotation and avoids resampling the rest of space.
  const rectified = await sharp(file)
    .extract({
      left: Math.round(nativeDisk.center[0]) - source,
      top: Math.round(nativeDisk.center[1]) - source,
      width: 2 * source + 1,
      height: 2 * source + 1,
    })
    .affine(
      [
        [k * u * u + m * v * v, cross],
        [cross, k * v * v + m * u * u],
      ],
      { interpolator: sharp.interpolators.bicubic },
    )
    .png()
    .toBuffer({ resolveWithObject: true });
  const patch = await sharp(rectified.data)
    .extract({
      left: Math.round((rectified.info.width - side) / 2),
      top: Math.round((rectified.info.height - side) / 2),
      width: side,
      height: side,
    })
    .ensureAlpha()
    .raw()
    .toBuffer();
  const inner = Math.max(radius, a, b) + 0.015 * radius;
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const t = Math.max(0, Math.min(1, (halo - Math.hypot(col - halo, row - halo)) / (halo - inner)));
      patch[4 * (row * side + col) + 3] = Math.round(255 * t * t * (3 - 2 * t));
    }
  }
  return sharp(file)
    .composite([
      {
        input: patch,
        raw: { width: side, height: side, channels: 4 },
        left: Math.round(width * x) - halo,
        top: Math.round(height * y) - halo,
      },
    ])
    .png()
    .toBuffer();
}

// Assemble a still that works on its own, in print, in reduced motion and when
// the browser cannot composite masks. Its subject is the same one used in transit.
export async function composeOpening(key, size, planet, skyMaster) {
  const subject = await readFile("design/opening/registered/" + key + ".png");
  const metadata = await sharp(subject).metadata();
  if (!metadata.hasAlpha || metadata.width !== size.width || metadata.height !== size.height)
    throw Error("Registered foreground does not match the opening plate: " + key);
  const phone = key.startsWith("phone-");
  const base = planet[phone ? "phone-orbit" : "orbit"];
  const target = planet[key];
  const w = Math.round((size.width * target[2]) / base[2]);
  const background = await sharp(skyMaster).metadata();
  const h = Math.round((w * background.height) / background.width);
  const x = Math.round(target[0] * size.width - base[0] * w);
  const y = Math.round(target[1] * size.height - base[1] * h);
  const left = Math.max(0, -x),
    top = Math.max(0, -y);
  const width = Math.min(w, size.width - x) - left,
    height = Math.min(h, size.height - y) - top;
  const sky = await sharp(skyMaster)
    .resize(w, h, { fit: "fill" })
    .extract({ left, top, width, height })
    .png()
    .toBuffer();
  const painting = await sharp({ create: { ...size, channels: 3, background: "#080e13" } })
    .composite([{ input: sky, left: Math.max(0, x), top: Math.max(0, y) }, { input: subject }])
    .removeAlpha()
    .png()
    .toBuffer();
  // Only structures in front of the sphere are cut from the photographic still.
  // The unbroken rear half of the same ring has its own layer behind the planet.
  await writeSubjectMatte(subject, "registered-" + key);
  await writeSubjectMatte("design/opening/registered/near-" + key + ".png", "front-" + key);
  return painting;
}

async function writeSubjectMatte(input, name) {
  const mask = await sharp(input)
    .resize({ width: 1080 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let i = 0; i < mask.data.length; i += 4) mask.data[i] = mask.data[i + 1] = mask.data[i + 2] = 255;
  await sharp(mask.data, { raw: mask.info })
    .png({ palette: true, colours: 256, dither: 0 })
    .toFile("public/opening/masks/" + name + ".png");
}
