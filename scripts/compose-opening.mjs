import { readFile } from "node:fs/promises";
import sharp from "sharp";

// Assemble a still that works on its own, in print, in reduced motion and when
// the browser cannot composite masks. Its subject is the same one used in transit.
export async function composeOpening(key, size, planet) {
  const subject = await readFile("design/opening/registered/" + key + ".png");
  const metadata = await sharp(subject).metadata();
  if (!metadata.hasAlpha || metadata.width !== size.width || metadata.height !== size.height)
    throw Error("Registered foreground does not match the opening plate: " + key);
  const phone = key.startsWith("phone-");
  const base = planet[phone ? "phone-orbit" : "orbit"];
  const target = planet[key];
  const w = Math.round((size.width * target[2]) / base[2]);
  const h = Math.round((size.height * target[3]) / base[3]);
  const x = Math.round(target[0] * size.width - base[0] * w);
  const y = Math.round(target[1] * size.height - base[1] * h);
  const left = Math.max(0, -x),
    top = Math.max(0, -y);
  const width = Math.min(w, size.width - x) - left,
    height = Math.min(h, size.height - y) - top;
  const sky = await sharp("design/opening/compositing/sky-" + (phone ? "phone" : "wide") + ".png")
    .resize(w, h, { fit: "fill" })
    .extract({ left, top, width, height })
    .png()
    .toBuffer();
  const painting = await sharp({ create: { ...size, channels: 3, background: "#080e13" } })
    .composite([{ input: sky, left: Math.max(0, x), top: Math.max(0, y) }, { input: subject }])
    .removeAlpha()
    .png()
    .toBuffer();
  const mask = await sharp(subject)
    .resize({ width: 1080 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let i = 0; i < mask.data.length; i += 4) mask.data[i] = mask.data[i + 1] = mask.data[i + 2] = 255;
  await sharp(mask.data, { raw: mask.info })
    .png({ palette: true, colours: 256, dither: 0 })
    .toFile("public/opening/masks/registered-" + key + ".png");
  return painting;
}
