"use client";

import { useState, type RefObject } from "react";
import plates from "@/public/opening/plates.json";

export type OpeningArt = keyof typeof plates;
export type CameraLayer = "near" | "mid" | "wide";

function sources(key: OpeningArt) {
  const { width } = plates[key];
  const options = new Map<number, string>([
    [Math.min(720, width), "720"],
    [Math.min(1280, width), "1280"],
    [width, "full"],
  ]);
  return [...options]
    .map(([pixels, version]) => "/opening/" + key + "-" + version + ".webp " + pixels + "w")
    .join(", ");
}

export function OpeningPlate({
  layer,
  element,
  scene,
  portrait,
  priority,
  onReady,
  onFailed,
}: {
  layer: CameraLayer;
  element: RefObject<HTMLPictureElement | null>;
  scene: OpeningArt;
  portrait?: OpeningArt;
  priority?: boolean;
  onReady: (layer: CameraLayer) => void;
  onFailed: (layer: CameraLayer) => void;
}) {
  const [backup, setBackup] = useState(false);
  const reduce = "(prefers-reduced-motion: reduce)";
  const phone = "(max-width: 700px)";
  const fallback = (name: OpeningArt) => "/opening/" + name + "-fallback.jpg";
  return (
    <picture className={"opening-" + layer} ref={element}>
      {layer === "near" && (
        <>
          {!backup && (
            <source
              type="image/webp"
              media={reduce + " and " + phone}
              srcSet={sources("phone-orbit")}
              sizes="100vw"
            />
          )}
          <source type="image/jpeg" media={reduce + " and " + phone} srcSet={fallback("phone-orbit")} />
          {!backup && (
            <source type="image/webp" media={reduce} srcSet={sources("orbit")} sizes="100vw" />
          )}
          <source type="image/jpeg" media={reduce} srcSet={fallback("orbit")} />
        </>
      )}
      {portrait && (
        <>
          {!backup && (
            <source
              type="image/webp"
              media={phone}
              srcSet={sources(portrait)}
              sizes="max(100vw, 48svh)"
            />
          )}
          <source type="image/jpeg" media={phone} srcSet={fallback(portrait)} />
        </>
      )}
      {!backup && <source type="image/webp" srcSet={sources(scene)} sizes="max(100vw, 160svh)" />}
      <img
        src={fallback(scene)}
        alt=""
        width={plates[scene].width}
        height={plates[scene].height}
        decoding="async"
        fetchPriority={priority ? "high" : "low"}
        onLoad={async (event) => {
          const image = event.currentTarget,
            url = image.currentSrc;
          try {
            await image.decode();
          } catch {
            if (!image.complete || !image.naturalWidth) return;
          }
          if (image.isConnected && image.currentSrc === url) onReady(layer);
        }}
        onError={() => {
          if (!backup) setBackup(true);
          else onFailed(layer);
        }}
      />
    </picture>
  );
}
