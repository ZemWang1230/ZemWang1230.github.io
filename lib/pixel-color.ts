export type ClassifiedPixel = {
  r: number;
  g: number;
  b: number;
  tier: number;
};

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

/** Push subject colors darker / more chromatic so sparse particles read on #fafafa. */
function deepenSubjectColor(r: number, g: number, b: number, saturation: number, brightness: number) {
  const satMul = saturation > 0.2 ? 1.42 : 1.28;
  const darken = brightness > 170 ? 0.9 : 0.84;

  let nr = brightness + (r - brightness) * satMul;
  let ng = brightness + (g - brightness) * satMul;
  let nb = brightness + (b - brightness) * satMul;

  return {
    r: clampByte(nr * darken),
    g: clampByte(ng * darken),
    b: clampByte(nb * darken),
  };
}

export function classifyPixel(r: number, g: number, b: number, isBackground: boolean): ClassifiedPixel {
  const brightness = (r + g + b) / 3;

  if (isBackground) {
    return {
      r: Math.min(255, Math.round(1.15 * r)),
      g: Math.min(255, Math.round(1.15 * g)),
      b: Math.min(255, Math.round(1.15 * b)),
      tier: 3,
    };
  }

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const saturation = max === 0 ? 0 : (max - min) / max;

  // Low-chroma neutrals only: dark ink → pure black, softer AA gray → deep gray.
  // Do not densify/enlarge particles; just remap the sampled tone.
  if (isOutlineTone(r, g, b)) {
    if (brightness < 90) {
      return { r: 0, g: 0, b: 0, tier: 0 };
    }
    return { r: 14, g: 14, b: 14, tier: 0 };
  }

  const deepened = deepenSubjectColor(r, g, b, saturation, brightness);
  if (brightness > 170) return { ...deepened, tier: 2 };

  return { ...deepened, tier: 1 };
}

function isOutlineTone(r: number, g: number, b: number, a = 255): boolean {
  if (a < 80) return false;
  const brightness = (r + g + b) / 3;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const saturation = max === 0 ? 0 : (max - min) / max;
  if (saturation <= 0.18 && brightness < 150) return true;
  return brightness < 55;
}

export function coreAlphaForTier(tier: number): number {
  if (tier !== 3) return 1;
  return 0.45;
}

export function matchesOpaqueBackground(
  r: number,
  g: number,
  b: number,
  background: { r: number; g: number; b: number; a: number },
): boolean {
  if (background.a < 80) return false;
  return Math.abs(r - background.r) + Math.abs(g - background.g) + Math.abs(b - background.b) < 90;
}

/** Near-white / flat wash tones that can form a studio backdrop. */
export function isFlatBackgroundTone(r: number, g: number, b: number, a = 255): boolean {
  if (a < 80) return true;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const saturation = max === 0 ? 0 : (max - min) / max;
  const brightness = (r + g + b) / 3;
  return brightness >= 220 && saturation <= 0.12;
}

/**
 * Mask pixels connected to the image edge through flat background tones.
 * Keeps light skin/clothes inside the subject, since those are not edge-connected.
 */
export function buildConnectedBackgroundMask(
  pixels: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const trySeed = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const index = y * width + x;
    if (mask[index]) return;
    const pixel = index * 4;
    if (!isFlatBackgroundTone(pixels[pixel], pixels[pixel + 1], pixels[pixel + 2], pixels[pixel + 3])) {
      return;
    }
    mask[index] = 1;
    queue[tail++] = index;
  };

  for (let x = 0; x < width; x += 1) {
    trySeed(x, 0);
    trySeed(x, height - 1);
  }
  for (let y = 0; y < height; y += 1) {
    trySeed(0, y);
    trySeed(width - 1, y);
  }

  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    const y = (index / width) | 0;
    trySeed(x - 1, y);
    trySeed(x + 1, y);
    trySeed(x, y - 1);
    trySeed(x, y + 1);
  }

  return mask;
}
