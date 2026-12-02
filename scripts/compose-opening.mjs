import { readFile } from "node:fs/promises";
import sharp from "sharp";

// With the camera exposed for a sunlit structure, the space beyond the limb
// stays dark. Use the same field inside a still and outside its bounds in CSS.
export const spaceColor = "#04070a";

export async function photographicSky({ width, height }, [cx, cy, radius], earth) {
  const diameter = Math.round(2 * width * radius);
  const x = Math.round(cx * width - diameter / 2),
    y = Math.round(cy * height - diameter / 2);
  const left = Math.max(0, -x),
    top = Math.max(0, -y);
  const visibleWidth = Math.min(diameter, width - x) - left;
  const visibleHeight = Math.min(diameter, height - y) - top;
  const frame = sharp({ create: { width, height, channels: 3, background: spaceColor } });
  if (visibleWidth <= 0 || visibleHeight <= 0) return frame.png().toBuffer();
  const disk = await sharp(earth)
    .resize(diameter, diameter)
    .extract({ left, top, width: visibleWidth, height: visibleHeight })
    .png()
    .toBuffer();
  return frame
    .composite([{ input: disk, left: Math.max(x, 0), top: Math.max(y, 0) }])
    .removeAlpha()
    .png()
    .toBuffer();
}

// Each photograph is complete on its own for static pages and reduced motion.
// In transit the same station sits in front of the separately occluded back rail.
export async function composeOpening(key, size, sky) {
  const base = "design/opening/registered/";
  const subject = await readFile(base + key + ".png");
  const metadata = await sharp(subject).metadata();
  if (!metadata.hasAlpha || metadata.width !== size.width || metadata.height !== size.height)
    throw Error("Registered foreground does not match the opening plate: " + key);
  const close = key.endsWith("window");
  if (!close) await writeSubjectMatte(subject, "registered-" + key);
  await writeSubjectMatte(close ? subject : base + "near-" + key + ".png", "front-" + key);
  return sharp(sky)
    .composite([{ input: subject }])
    .removeAlpha()
    .png()
    .toBuffer();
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
