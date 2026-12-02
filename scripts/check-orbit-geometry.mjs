import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import sharp from "sharp";

// Calibrated centers are normalized to pixel coordinates in the production paintings.
// The measurements below read the encoded image, independently of the art-generation mesh.
const globes = [
  ["opening/sky-wide-full.webp", 0.5007, 0.49817, 0.25993],
  ["opening/sky-phone-full.webp", 0.49046, 0.49391, 0.33862],
  ["orbit/ring-full.webp", 1085.574 / 2172, 352.271 / 724, 316.831 / 2172],
  ["orbit/ring-portrait-full.webp", 476.425 / 934, 782.205 / 1685, 348.2 / 934],
];
const tracks = [
  // native width, center, horizontal semi-axis, tilt and vertical semi-axis
  ["wide", "orbit", 2880, 1477, 903, 1268, -14, 220],
  ["phone", "phone-orbit", 1344, 690, 1475, 533, -16, 131],
];

export async function assertFramedGlobe(page, selector) {
  const picture = page.locator(selector);
  await picture.evaluate((img) => img.decode());
  const clear = await picture.evaluate((img, centers) => {
    if (!/\/opening\/(phone-)?orbit-/.test(new URL(img.currentSrc).pathname)) return null;
    const [, cx, cy, radius] = centers[img.currentSrc.includes("/phone-orbit-") ? 1 : 0];
    const box = img.getBoundingClientRect();
    const fit = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
    const w = img.naturalWidth * fit,
      h = img.naturalHeight * fit;
    const x = box.left + (box.width - w) / 2 + w * cx;
    const y = box.top + (box.height - h) / 2 + h * cy;
    const r = w * radius;
    const mast = document.querySelector(".site-mast").getBoundingClientRect().bottom;
    return Math.min(x - r, innerWidth - x - r, y - r - mast, innerHeight - y - r);
  }, globes.slice(0, 2));
  assert.ok(clear !== null && clear >= 5, "Full-ring shot clips the planetary limb: " + clear);
}

async function raster(file, width) {
  const { data, info } = await sharp(file)
    .resize({ width })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}
function offset(image, x, y) {
  return (
    4 *
    (Math.max(0, Math.min(image.h - 1, Math.round(y))) * image.w +
      Math.max(0, Math.min(image.w - 1, Math.round(x))))
  );
}
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// The daylit photographic limb is strong; the night-side limb can disappear into
// space. Match radial profiles of the real cloud fields as well, so invisibility
// is never mistaken for a circular edge. Search well outside the design radius.
function photographicScale(image, earth, nx, ny, nr) {
  function light(im, x, y) {
    if (x < 0 || y < 0 || x >= im.w - 1 || y >= im.h - 1) return NaN;
    const i = offset(im, Math.floor(x), Math.floor(y)),
      dx = x - Math.floor(x),
      dy = y - Math.floor(y),
      row = 4 * im.w;
    const luma = (k) => 0.2 * im.data[k] + 0.48 * im.data[k + 1] + 0.32 * im.data[k + 2];
    return (
      (1 - dy) * ((1 - dx) * luma(i) + dx * luma(i + 4)) +
      dy * ((1 - dx) * luma(i + row) + dx * luma(i + row + 4))
    );
  }
  const cx = nx * image.w - 0.5,
    cy = ny * image.h - 0.5,
    radius = nr * image.w;
  const sectors = Array.from({ length: 24 }, () => []);
  for (let degree = 0; degree < 360; degree += 3) {
    const t = (degree * Math.PI) / 180,
      u = Math.cos(t),
      v = Math.sin(t),
      probe = [];
    for (let i = 0; i < 60; i++) {
      const d = 0.32 + (0.68 * i) / 60;
      const expected = light(
        earth,
        (0.5 + 0.5 * d * u) * earth.w - 0.5,
        (0.5 + 0.5 * d * v) * earth.h - 0.5,
      );
      probe.push({ d, expected });
    }
    const levels = probe.map((q) => q.expected);
    if (Math.max(...levels) - Math.min(...levels) < 14) continue;
    const samples = [];
    for (let i = 0; i <= Math.ceil(radius * 1.65 * 2) + 1; i++)
      samples.push(light(image, cx + i * 0.5 * u, cy + i * 0.5 * v));
    let best = Infinity,
      scale = NaN;
    for (let percent = 110; percent <= 330; percent++) {
      const candidate = percent / 200;
      let error = 0,
        seen = 0;
      for (const q of probe) {
        const index = q.d * radius * candidate * 2,
          k = Math.floor(index),
          weight = index - k;
        const actual = (1 - weight) * samples[k] + weight * samples[k + 1];
        if (!Number.isFinite(actual)) continue;
        // A dock crossing a short part of a ray must not drag the fitted planet toward it.
        error += Math.min(32, Math.abs(actual - q.expected));
        seen++;
      }
      if (seen >= 52 && error / seen < best) {
        best = error / seen;
        scale = candidate;
      }
    }
    if (best < 12) sectors[Math.floor(degree / 15)].push(scale);
  }
  const measured = sectors.filter((s) => s.length >= 2).map(median);
  if (measured.length < 16) return Infinity;
  const errors = measured.map((s) => Math.abs(s - 1)).sort((a, b) => a - b);
  return errors[Math.floor(0.85 * errors.length)];
}

function checkEarthAlpha(disk) {
  assert.equal(disk.w, disk.h, "The astronomical globe must be a square plate");
  for (let deg = 0; deg < 360; deg++) {
    const t = (deg * Math.PI) / 180;
    for (const factor of [0.995, 1.005]) {
      const x = disk.w * (0.5 + 0.5 * factor * Math.cos(t)) - 0.5,
        y = disk.h * (0.5 + 0.5 * factor * Math.sin(t)) - 0.5;
      const alpha = x < 0 || y < 0 || x >= disk.w || y >= disk.h ? 0 : disk.data[offset(disk, x, y) + 3];
      assert.ok(
        factor < 1 ? alpha >= 245 : alpha <= 10,
        "Photographic limb departed from its circular mask",
      );
    }
  }
}

function stretchVertically(image, cy, scale) {
  const data = Buffer.allocUnsafe(image.data.length),
    stride = 4 * image.w;
  for (let y = 0; y < image.h; y++) {
    const from = Math.round(cy + (y - cy) / scale) * stride;
    image.data.copy(data, y * stride, from, from + stride);
  }
  return { ...image, data };
}

// Two plates can have the same perfect centerline while both stringers sag in
// opposite directions. Trace the delivered cross-section on the uninterrupted
// front span, ignoring isolated bolt heads, and measure at the scale of a bay.
function flangeSurvey(material, [layout, scene, nativeW, cx, cy, a, s, b], corrugate = false) {
  const scale = a / 1268,
    extent = Math.ceil(82 * scale),
    smooth = Math.max(2, Math.round(7 * scale));
  const top = [],
    bottom = [];
  for (let x = Math.ceil(cx - 0.62 * a); x <= cx - 0.025 * a; x++) {
    const u = (x - cx) / a,
      center = cy + s * u + b * Math.sqrt(1 - u * u),
      weights = [];
    const variation = corrugate ? 1 + 0.2 * Math.sin((2 * Math.PI * x) / (97 * scale)) : 1;
    let total = 0;
    for (let d = -extent; d <= extent; d++) {
      total += material.data[offset(material, x, center + d / variation) + 3];
      weights.push(total);
    }
    assert.ok(total > 255 * 3, `${layout}: missing front cross-section at ${x}`);
    top.push(weights.findIndex((v) => v >= 0.03 * total) - extent);
    bottom.push(weights.findIndex((v) => v >= 0.97 * total) - extent);
  }
  const span = Math.round(48 * scale);
  const deviations = (trace) => {
    const line = trace.slice(smooth, -smooth).map((_, i) => median(trace.slice(i, i + 2 * smooth + 1)));
    const residual = line
      .slice(span, -span)
      .map((v, i) => Math.abs(v - (line[i] + line[i + 2 * span]) / 2));
    return residual.sort((a, b) => a - b)[Math.floor(0.95 * residual.length)];
  };
  const thickness = bottom.map((v, i) => v - top[i]),
    allowance = Math.max(1.5, 0.035 * median(thickness));
  return Math.max(deviations(top), deviations(bottom), deviations(thickness)) / allowance;
}

// A window anchor can agree perfectly even if the mast on the roof floats
// several pixels above its receiver. Follow alpha from the occupied cabin.
function checkMastSupports(mask) {
  const { w, h, data } = mask;
  const found = new Uint8Array(w * h),
    queue = new Int32Array(w * h);
  const start = Math.round(h * 0.5867) * w + Math.round(w * 0.6248);
  assert.ok(data[4 * start + 3] > 100, "Missing inhabited cabin in intermediate photograph");
  let head = 0,
    end = 1;
  queue[0] = start;
  found[start] = 1;
  while (head < end) {
    const i = queue[head++],
      x = i % w,
      y = Math.floor(i / w);
    for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++)
      for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
        const j = yy * w + xx;
        if (!found[j] && data[4 * j + 3] > 40) {
          found[j] = 1;
          queue[end++] = j;
        }
      }
  }
  let longest = 0;
  for (let x = Math.round(w * 0.46); x < w * 0.86; x++) {
    let run = 0;
    for (let y = 0; y < h * 0.46; y++) {
      const i = y * w + x;
      run = !found[i] && data[4 * i + 3] > 80 ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
  }
  assert.ok(longest < h * 0.04, "A rooftop mast is disconnected from the cabin");
}

export async function checkOrbitGeometry(root) {
  checkMastSupports(await raster(join(root, "opening/masks/front-approach.png"), 1080));
  const photo = join(root, "opening/earth-1920.webp");
  checkEarthAlpha(await raster(photo, 1100));
  for (const [file, x, y, r] of globes) {
    const image = await raster(join(root, file), 900);
    // Match spatial bandwidth: a 263 px disk cannot contain the same fine cloud
    // frequencies as the full film scan. Registration still searches all radii.
    const disk = await raster(photo, Math.round(2 * image.w * r));
    const error = photographicScale(image, disk, x, y, r);
    assert.ok(error < 0.016, `${file}: photographic radial registration error ${error}`);
    if (file.includes("ring-portrait"))
      assert.ok(
        photographicScale(stretchVertically(image, y * image.h, 1.5), disk, x, y, r) > 0.09,
        "Detector missed a 1.5× distortion of the actual portrait planet",
      );
  }
  const details = JSON.parse(await readFile(join(root, "opening/detail-frames.json"), "utf8"));
  for (const model of tracks) {
    const [layout, scene, nativeW, cx, cy, a, s, b] = model,
      dir = join(root, "opening");
    const still = await raster(join(dir, scene + "-full.webp"), nativeW);
    const sky = await raster(join(dir, "sky-" + layout + "-full.webp"), nativeW);
    const [, gx, gy, gr] = globes[layout === "wide" ? 0 : 1];
    // Measure the cropped, higher-density rear layer the live browser actually samples.
    const key = "rear-" + layout + "-detail",
      band = details[key],
      [left, top, width, height] = band.bbox;
    const strip = await sharp(join(dir, key + "-" + band.widths.at(-1) + ".webp"))
      .resize(width, height)
      .png()
      .toBuffer();
    const rear = await raster(
      await sharp({
        create: {
          width: still.w,
          height: still.h,
          channels: 4,
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        },
      })
        .composite([{ input: strip, left, top }])
        .png()
        .toBuffer(),
      nativeW,
    );
    const front = await raster(join(dir, "masks", "front-" + scene + ".png"), nativeW);
    assert.ok(
      flangeSurvey(front, model) <= 1,
      layout + ": the photographed front flange or its section ripples between bays",
    );
    assert.ok(
      flangeSurvey(front, model, true) > 1,
      layout + ": a wavy outline with an unchanged centerline escaped detection",
    );
    let blankRun = 0,
      longestGap = 0,
      missingOutside = 0,
      longestMissingOutside = 0,
      comparisons = 0,
      mismatches = 0;
    for (let i = 0; i < 1440; i++) {
      const t = (i * Math.PI) / 720,
        c = Math.cos(t),
        n = Math.sin(t);
      const x = cx + a * c,
        y = cy + s * c + b * n;
      const dx = -a * n,
        dy = -s * n + b * c,
        len = Math.hypot(dx, dy);
      const far = i >= 720,
        material = far ? rear : front;
      let metal = false,
        difference = 0;
      // The centerline can pass through a small opening in a truss section.
      for (let d = -3; d <= 3; d++) {
        const sx = x - (d * dy) / len,
          sy = y + (d * dx) / len;
        metal ||= material.data[offset(material, sx, sy) + 3] > 90;
        const k = offset(still, sx, sy);
        for (let ch = 0; ch < 3; ch++)
          difference = Math.max(difference, Math.abs(still.data[k + ch] - sky.data[k + ch]));
      }
      blankRun = metal ? 0 : blankRun + 1;
      longestGap = Math.max(longestGap, blankRun);
      if (!far) continue;
      const distance = Math.hypot(x - gx * sky.w, y - gy * sky.h),
        radius = gr * sky.w;
      // Just outside the limb the actual encoded still must contain its rail.
      // Just inside, only the matching planetary texture may be visible.
      missingOutside = distance > radius + 6 && difference < 20 ? missingOutside + 1 : 0;
      longestMissingOutside = Math.max(longestMissingOutside, missingOutside);
      if (distance < radius - 7 && distance > radius * 0.82) {
        comparisons++;
        if (difference > 25) mismatches++;
      }
    }
    assert.ok(
      longestGap < 8,
      `${layout}: structure leaves its projected circle for ${longestGap / 4} degrees`,
    );
    assert.ok(longestMissingOutside < 9, `${layout}: missing visible rear rail in the published still`);
    assert.ok(
      comparisons > 20 && mismatches / comparisons < 0.075,
      `${layout}: metal crosses the near planetary hemisphere (${mismatches}/${comparisons})`,
    );
  }
}

function changedPixel(a, b, i) {
  return Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 30;
}

// Compare browser pixels with and without the far rail. Hiding it must never
// change the cloudy hemisphere, even while the planet and the station move apart.
export async function checkMovingOcclusion(page, seek) {
  let exposed = 0,
    behind = 0,
    leaked = 0;
  const pixels = async () =>
    sharp(await page.screenshot({ scale: "css" }))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
  for (const t of [0.55, 0.86]) {
    await seek(t);
    const disk = await page.locator(".opening-planet").evaluate((el) => {
      const style = getComputedStyle(el),
        box = el.getBoundingClientRect();
      const m = new DOMMatrix(style.transform),
        rear = document.querySelector(".opening-rear");
      if (Math.abs(m.a - m.d) > 0.0001 || Math.abs(box.width - box.height) > 0.75)
        throw Error("The projected photographic disk is not round");
      if (
        !(rear.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) ||
        !(
          el.compareDocumentPosition(document.querySelector(".opening-wide")) &
          Node.DOCUMENT_POSITION_FOLLOWING
        )
      )
        throw Error("Rear rail, planet and front station are out of depth order");
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, r: box.width / 2 };
    });
    const normal = await pixels();
    async function hide(selector) {
      const style = await page.addStyleTag({ content: selector + " { visibility: hidden !important }" });
      try {
        return (await pixels()).data;
      } finally {
        await style.evaluate((el) => el.remove());
      }
    }
    const withoutRail = await hide(".opening-rear"),
      withoutPlanet = await hide(".opening-planet"),
      withoutEither = await hide(".opening-planet, .opening-rear");
    const { width: w, height: h } = normal.info;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = 3 * (y * w + x),
          d = (x + 0.5 - disk.x) ** 2 + (y + 0.5 - disk.y) ** 2;
        if (d < (disk.r - 3) ** 2) {
          if (changedPixel(normal.data, withoutRail, i)) leaked++;
          if (changedPixel(withoutPlanet, withoutEither, i)) behind++;
        } else if (d > (disk.r + 3) ** 2 && changedPixel(normal.data, withoutRail, i)) exposed++;
      }
  }
  assert.equal(leaked, 0, "The far rail painted through the moving hemisphere");
  assert.ok(
    exposed > 20 && behind > 20,
    `No meaningful front/back occlusion sample: outside=${exposed}, hidden=${behind}`,
  );
}
