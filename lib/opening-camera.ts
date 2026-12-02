import plates from "@/public/opening/plates.json";
import avif from "@/public/opening/avif-sources.json";

export type OpeningArt = keyof typeof plates;
export const subjectMattes: Record<OpeningArt, string> = {
  window: "window-edge",
  approach: "registered-approach-edge",
  orbit: "registered-orbit",
  "phone-window": "phone-window-edge",
  "phone-orbit": "registered-phone-orbit",
};
export const openingDesktopSizes = "(max-aspect-ratio: 8/5) 160vh, 100vw";
export function avifCandidates(art: OpeningArt) {
  return avif[art].map((width) => `/opening/${art}-${width}.avif ${width}w`).join(", ");
}
export type CameraLayer = "near" | "mid" | "wide";
export type Landmarks = Record<OpeningArt, { x: number; y: number; band: number }>;
export type PlanetFraming = Record<OpeningArt, { x: number; y: number; rx: number; ry: number }>;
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

export function cameraPlanes(w: number, h: number, portrait: boolean, landmarks: Landmarks) {
  function plane(layer: CameraLayer, art: OpeningArt): CameraPlane {
    const source = plates[art],
      mark = landmarks[art];
    const fit = (layer === "wide" ? Math.min : Math.max)(w / source.width, h / source.height);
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
      targetY: (h - height) / 2 + pinY,
    };
  }
  return {
    near: plane("near", portrait ? "phone-window" : "window"),
    mid: plane("mid", "approach"),
    wide: plane("wide", portrait ? "phone-orbit" : "orbit"),
  };
}

// The planetary limb has a different parallax from the much closer dock.
// One clean background moves through all shots, independently of the registered foreground.
export function planetPose(
  planes: Record<CameraLayer, CameraPlane>,
  marks: PlanetFraming,
  shot: ReturnType<typeof cameraShot>,
) {
  function framing(p: CameraPlane, pose: Pick<typeof shot.detail, "x" | "y" | "scale">) {
    const mark = marks[p.art];
    return {
      x: pose.x + p.width * mark.x * pose.scale,
      y: pose.y + p.height * mark.y * pose.scale,
      rx: p.width * mark.rx * pose.scale,
      ry: p.height * mark.ry * pose.scale,
    };
  }
  const source = planes.wide,
    base = marks[source.art];
  const inner = planes[shot.detail.layer],
    outer = planes[shot.exterior.layer];
  const start = framing(inner, {
    x: inner.targetX - inner.pinX,
    y: inner.targetY - inner.pinY,
    scale: 1,
  });
  const outerScale = inner.band / outer.band;
  const projectedStart = framing(outer, {
    x: inner.targetX - outer.pinX * outerScale,
    y: inner.targetY - outer.pinY * outerScale,
    scale: outerScale,
  });
  const current = framing(outer, shot.exterior);
  // The initial parallax offset vanishes before the outer ring becomes visible.
  // Beyond that point its rear trusses and the planetary limb share one projection.
  const lock = outer.layer !== "wide" ? 1 : inner.layer === "mid" ? 0.52 : 0.62;
  const s = clamp(shot.t / lock),
    residual = (1 - s) * (1 - s * s);
  const sx = (current.rx * Math.pow(start.rx / projectedStart.rx, residual)) / (source.width * base.rx);
  const sy = (current.ry * Math.pow(start.ry / projectedStart.ry, residual)) / (source.height * base.ry);
  return {
    x: current.x + (start.x - projectedStart.x) * residual - source.width * base.x * sx,
    y: current.y + (start.y - projectedStart.y) * residual - source.height * base.y * sy,
    sx,
    sy,
  };
}

// All plates project the very same window brace to the very same screen pixel.
// Interpolate its angular size in log space: pushing back reverses the identical camera path.
export function cameraShot(planes: Record<CameraLayer, CameraPlane>, progress: number, two: boolean) {
  const { near, mid, wide } = planes;
  const split = clamp(Math.log(near.band / mid.band) / Math.log(near.band / wide.band), 0.25, 0.75);
  const firstLeg = !two && progress < split;
  const from = two || firstLeg ? near : mid;
  const to = two || !firstLeg ? wide : mid;
  const t = clamp(two ? progress : firstLeg ? progress / split : (progress - split) / (1 - split));
  const band = from.band * Math.pow(to.band / from.band, t);
  const pan = ease(t, 0, 1);
  const anchorX = from.targetX + (to.targetX - from.targetX) * pan;
  const anchorY = from.targetY + (to.targetY - from.targetY) * pan;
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
    detail: pose(from, from.layer === "mid" ? 1 - ease(t, 0.08, 0.49) : 1 - ease(t, 0.49, 0.96)),
    exterior: pose(to, ease(t, 0, 0.12)),
  };
}
