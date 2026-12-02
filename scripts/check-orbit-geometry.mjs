import assert from "node:assert/strict";
import { join } from "node:path";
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
function blue(image, x, y) {
  const i = offset(image, x, y);
  return 0.72 * image.data[i + 2] + 0.28 * image.data[i + 1];
}
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// Follow a real brightness drop into dark space, over a generous radial search.
// A ray with no supported limb is missing data, never a vote for the expected radius.
function measureGlobe(image, nx, ny, nr) {
  const cx = nx * image.w,
    cy = ny * image.h,
    r = nr * image.w,
    step = 0.5,
    start = r * 0.5;
  const length = Math.ceil((1.18 * r) / step),
    profiles = [];
  for (let deg = 0; deg < 360; deg++) {
    const t = (deg * Math.PI) / 180,
      u = Math.cos(t),
      v = Math.sin(t),
      row = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      const d = start + i * step,
        x = cx + d * u,
        y = cy + d * v;
      row[i] = x >= 0 && y >= 0 && x < image.w && y < image.h ? blue(image, x, y) : NaN;
    }
    profiles.push(row);
  }
  const radii = [];
  for (let deg = 0; deg < 360; deg++) {
    // The angular median removes isolated stars and small fittings.
    const row = new Float32Array(length);
    for (let i = 0; i < length; i++)
      row[i] = median([-2, -1, 0, 1, 2].map((n) => profiles[(deg + n + 360) % 360][i]));
    const at = (i, delta) => row[i + Math.round((delta * r) / step)];
    let edge = NaN,
      best = 0;
    for (let i = Math.ceil((0.045 * r) / step); i < length - Math.ceil((0.066 * r) / step); i++) {
      const outside = (at(i, 0.02) + at(i, 0.04) + at(i, 0.065)) / 3;
      const inside = (at(i, -0.012) + at(i, -0.023) + at(i, -0.042)) / 3;
      const drop = at(i, -0.006) - at(i, 0.006);
      if (!(outside < 43 && inside > outside * 1.35 + 9 && drop > 2)) continue;
      const score = drop / Math.max(1, outside * 0.14);
      if (score > best) {
        best = score;
        edge = start + i * step;
      }
    }
    radii.push(edge);
  }
  let sectors = 0;
  for (let i = 0; i < 360; i += 15) {
    const support = radii
      .slice(i, i + 15)
      .filter((d) => Number.isFinite(d) && Math.abs(d / r - 1) < 0.037);
    if (support.length >= 8) sectors++;
  }
  if (sectors < 16) return Infinity;
  // Opposing rays cancel small center errors. Uniform sector sampling keeps the
  // result independent of the direction of the ellipse's major axis.
  const diameters = [];
  for (let deg = 0; deg < 180; deg += 5) {
    const pairs = [];
    for (let j = 0; j < 5; j++) {
      const a = radii[deg + j],
        b = radii[deg + j + 180];
      if (Math.abs(a / r - 1) < 0.06 && Math.abs(b / r - 1) < 0.06) pairs.push(a + b);
    }
    diameters.push(pairs.length ? median(pairs) : NaN);
  }
  const observed = diameters.filter(Number.isFinite);
  if (observed.length < 22) return Infinity;
  const center = median(observed);
  let a = 0,
    b = 0;
  for (const [i, d] of diameters.entries()) {
    if (!Number.isFinite(d)) continue;
    const phi = (2 * (i * 5 + 2) * Math.PI) / 180;
    a += (d - center) * Math.cos(phi);
    b += (d - center) * Math.sin(phi);
  }
  const amplitude = (2 * Math.hypot(a, b)) / observed.length;
  return (center + amplitude) / (center - amplitude);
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

export async function checkOrbitGeometry(root) {
  for (const [file, x, y, r] of globes) {
    const image = await raster(join(root, file), 900);
    const ratio = measureGlobe(image, x, y, r);
    assert.ok(Number.isFinite(ratio), file + ": too few sectors contain a supported planetary limb");
    if (file.includes("ring-portrait"))
      assert.ok(
        measureGlobe(stretchVertically(image, y * image.h, 1.5), x, y, r) > 1.1,
        "The limb detector missed a vertically stretched star map",
      );
    assert.ok(ratio < 1.012, `${file}: measured planetary major/minor ratio ${ratio.toFixed(4)}`);
  }
  for (const [layout, scene, nativeW, cx, cy, a, s, b] of tracks) {
    const dir = join(root, "opening"),
      rear = await raster(join(dir, "rear-" + layout + "-full.webp"), nativeW);
    const still = await raster(join(dir, scene + "-full.webp"), nativeW);
    const sky = await raster(join(dir, "sky-" + layout + "-full.webp"), nativeW);
    const [, gx, gy, gr] = globes[layout === "wide" ? 0 : 1];
    const front = await raster(join(dir, "masks", "front-" + scene + ".png"), nativeW);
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
        sky = document.querySelector(".opening-environment"),
        rear = document.querySelector(".opening-rear");
      const clip = /^circle\(([\d.]+)px at ([\d.]+)% ([\d.]+)%\)$/.exec(style.clipPath);
      if (!clip || Math.abs(m.a - m.d) > 0.0001 || style.transform !== getComputedStyle(sky).transform)
        throw Error("Globe and occulting circle do not share one uniform projection");
      if (
        !(rear.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) ||
        !(
          el.compareDocumentPosition(document.querySelector(".opening-wide")) &
          Node.DOCUMENT_POSITION_FOLLOWING
        )
      )
        throw Error("Rear rail, planet and front station are out of depth order");
      return {
        x: box.x + (box.width * Number(clip[2])) / 100,
        y: box.y + (box.height * Number(clip[3])) / 100,
        r: Number(clip[1]) * m.a,
      };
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
      withoutPlanet = await hide(".opening-planet");
    const { width: w, height: h } = normal.info;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = 3 * (y * w + x),
          d = (x + 0.5 - disk.x) ** 2 + (y + 0.5 - disk.y) ** 2;
        const changed = (image) =>
          Math.abs(normal.data[i] - image[i]) +
            Math.abs(normal.data[i + 1] - image[i + 1]) +
            Math.abs(normal.data[i + 2] - image[i + 2]) >
          30;
        if (d < (disk.r - 3) ** 2) {
          if (changed(withoutRail)) leaked++;
          if (changed(withoutPlanet)) behind++;
        } else if (d > (disk.r + 3) ** 2 && changed(withoutRail)) exposed++;
      }
  }
  assert.equal(leaked, 0, "The far rail painted through the moving hemisphere");
  assert.ok(
    exposed > 20 && behind > 20,
    `No meaningful front/back occlusion sample: outside=${exposed}, hidden=${behind}`,
  );
}
