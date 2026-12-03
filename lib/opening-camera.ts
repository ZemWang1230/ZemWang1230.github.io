import plates from "@/public/opening/plates.json";
import avif from "@/public/opening/avif-sources.json";
import { artSet } from "./orbit-art";

export type OpeningArt = keyof typeof plates;
export const subjectMattes: Record<OpeningArt, string> = {
  window: "front-window-edge",
  approach: "front-approach-edge",
  orbit: "front-orbit",
  "phone-window": "front-phone-window-edge",
  "phone-orbit": "front-phone-orbit",
};
export const openingDesktopSizes = "(max-aspect-ratio: 8/5) 160vh, 100vw";
export const openingPortraitMedia = "(max-width: 700px) and (orientation: portrait)";
export function avifCandidates(art: OpeningArt) {
  return artSet(
    "/opening/" + art + "-",
    avif[art].map((w) => [w + ".avif", w]),
  );
}
export type CameraLayer = "near" | "mid" | "wide";
export type Landmarks = Record<OpeningArt, { x: number; y: number; band: number }>;
export type PlanetFraming = Record<OpeningArt, { x: number; y: number; radius: number }>;
export type CameraPlane = {
  art: OpeningArt;
  layer: CameraLayer;
  width: number;
  height: number;
  pinX: number;
  pinY: number;
  targetX: number;
  targetY: number;
  band: number;
};

export const clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n));
export function ease(value: number, start: number, end: number) {
  const p = clamp((value - start) / (end - start));
  return p * p * (3 - 2 * p);
}

export function cameraPlanes(
  w: number,
  h: number,
  portrait: boolean,
  landmarks: Landmarks,
  mastHeight: number,
) {
  function plane(layer: CameraLayer, art: OpeningArt): CameraPlane {
    const source = plates[art],
      mark = landmarks[art];
    // The full-ring plate has 8% clear sky at its crown. Let the mast cover at most
    // 5% of the viewport, retaining the scale of the ring on taller displays.
    const top = layer === "wide" ? Math.max(0, mastHeight - 0.05 * h) : 0;
    const fit = (layer === "wide" ? Math.min : Math.max)(w / source.width, (h - top) / source.height);
    const width = source.width * fit,
      height = source.height * fit;
    const pinX = width * mark.x,
      pinY = height * mark.y;
    return {
      layer,
      art,
      width,
      height,
      pinX,
      pinY,
      band: width * mark.band,
      targetX: (w - width) / 2 + pinX,
      targetY: top + (h - top - height) / 2 + pinY,
    };
  }
  return {
    near: plane("near", portrait ? "phone-window" : "window"),
    mid: plane("mid", "approach"),
    wide: plane("wide", portrait ? "phone-orbit" : "orbit"),
  };
}

// A single C1 path goes through the photographed stops. The same tangent on
// both sides of the detail handoff avoids a catch or a change of pan direction.
// A weighted harmonic mean preserves monotonicity for unevenly spaced stops.
function cameraValue(p: number, split: number, two: boolean, start: number, mid: number, end: number) {
  if (two) return start + (end - start) * p;
  const left = (mid - start) / split,
    right = (end - mid) / (1 - split);
  const tangent = left * right <= 0 ? 0 : 3 / ((2 - split) / left + (1 + split) / right);
  const first = p < split,
    span = first ? split : 1 - split;
  const u = first ? p / split : (p - split) / span,
    u2 = u * u,
    u3 = u2 * u;
  const a = first ? start : mid,
    b = first ? mid : end;
  return (
    (2 * u3 - 3 * u2 + 1) * a +
    (u3 - 2 * u2 + u) * span * (first ? left : tangent) +
    (-2 * u3 + 3 * u2) * b +
    (u3 - u2) * span * (first ? tangent : right)
  );
}

export function planetPose(
  planes: Record<CameraLayer, CameraPlane>,
  marks: PlanetFraming,
  shot: ReturnType<typeof cameraShot>,
) {
  const { near, mid, wide } = planes;
  function framing(plane: CameraPlane) {
    const disk = marks[plane.art];
    return {
      x: plane.targetX - plane.pinX + plane.width * disk.x,
      y: plane.targetY - plane.pinY + plane.height * disk.y,
      radius: plane.width * disk.radius,
    };
  }
  const a = framing(near),
    b = framing(mid),
    c = framing(wide);
  const sample = (x: number, y: number, z: number) =>
    cameraValue(shot.progress, shot.split, shot.twoStops, x, y, z);
  const radius = Math.exp(sample(Math.log(a.radius), Math.log(b.radius), Math.log(c.radius)));
  return {
    x: sample(a.x, b.x, c.x) - radius,
    y: sample(a.y, b.y, c.y) - radius,
    scale: radius / c.radius,
    diameter: 2 * c.radius,
  };
}

// All plates project the very same window brace to the very same screen pixel.
// Resolution handoff and optical movement are independent. If the middle image arrives
// late the position, apparent size and direction of the rail still follow the same path.
export function cameraShot(
  planes: Record<CameraLayer, CameraPlane>,
  progress: number,
  twoPlates: boolean,
  twoStops = twoPlates,
) {
  const { near, mid, wide } = planes;
  const split = clamp(Math.log(near.band / mid.band) / Math.log(near.band / wide.band), 0.25, 0.75);
  const firstLeg = !twoPlates && progress < split;
  const from = twoPlates || firstLeg ? near : mid;
  const to = twoPlates || !firstLeg ? wide : mid;
  const t = clamp(twoPlates ? progress : firstLeg ? progress / split : (progress - split) / (1 - split));
  const at = (a: number, b: number, c: number) => cameraValue(progress, split, twoStops, a, b, c);
  const band = Math.exp(at(Math.log(near.band), Math.log(mid.band), Math.log(wide.band)));
  const anchorX = at(near.targetX, mid.targetX, wide.targetX),
    anchorY = at(near.targetY, mid.targetY, wide.targetY);
  const pose = (plane: CameraPlane, opacity: number) => {
    const scale = band / plane.band;
    return {
      layer: plane.layer,
      scale,
      x: anchorX - plane.pinX * scale,
      y: anchorY - plane.pinY * scale,
      opacity,
    };
  };
  return {
    split,
    t,
    twoStops,
    progress,
    ring: pose(wide, 1),
    detail: pose(from, from.layer === "mid" ? 1 - ease(t, 0.08, 0.49) : 1 - ease(t, 0.49, 0.96)),
    exterior: pose(to, ease(t, 0, 0.12)),
  };
}
