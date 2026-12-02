"use client";
import { useState, type RefObject } from "react";
import plates from "@/public/opening/plates.json";
import {
  avifCandidates,
  openingDesktopSizes,
  type CameraLayer,
  type OpeningArt,
} from "@/lib/opening-camera";

function Sources({
  art,
  media,
  sizes,
  tier,
}: {
  art: OpeningArt;
  media?: string;
  sizes: string;
  tier: number;
}) {
  const base = "/opening/" + art + "-",
    width = plates[art].width;
  const webp = new Map<number, string>([
    [Math.min(720, width), "720"],
    [Math.min(1280, width), "1280"],
    [width, "full"],
  ]);
  return (
    <>
      {tier === 0 && (
        <source type="image/avif" media={media} sizes={sizes} srcSet={avifCandidates(art)} />
      )}
      {tier <= 1 && (
        <source
          type="image/webp"
          media={media}
          sizes={sizes}
          srcSet={[...webp].map(([w, k]) => base + k + ".webp " + w + "w").join(", ")}
        />
      )}
      {media && <source type="image/jpeg" media={media} srcSet={base + "fallback.jpg"} />}
    </>
  );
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
  onReady: (layer: CameraLayer, src: string) => void;
  onFailed: (layer: CameraLayer) => void;
}) {
  const [tier, setTier] = useState(0);
  const reduce = "(prefers-reduced-motion: reduce)",
    phone = "(max-width: 700px)";
  return (
    <picture className={"opening-" + layer} ref={element}>
      {layer === "near" && (
        <>
          <Sources art="phone-orbit" media={reduce + " and " + phone} sizes="100vw" tier={tier} />
          <Sources art="orbit" media={reduce} sizes="100vw" tier={tier} />
        </>
      )}
      {portrait && <Sources art={portrait} media={phone} sizes="100vw" tier={tier} />}
      <Sources art={scene} sizes={layer === "wide" ? "100vw" : openingDesktopSizes} tier={tier} />
      <img
        src={"/opening/" + scene + "-fallback.jpg"}
        alt=""
        width={plates[scene].width}
        height={plates[scene].height}
        decoding="async"
        fetchPriority={priority ? "high" : "low"}
        onLoad={async (event) => {
          const i = event.currentTarget,
            src = i.currentSrc;
          try {
            await i.decode();
          } catch {
            if (!i.complete || !i.naturalWidth) return;
          }
          if (i.isConnected && i.currentSrc === src) onReady(layer, src);
        }}
        onError={(event) => {
          const bad = event.currentTarget.currentSrc;
          if (tier === 0 && bad.endsWith(".avif")) setTier(1);
          else if (tier < 2 && !bad.endsWith(".jpg")) setTier(2);
          else onFailed(layer);
        }}
      />
    </picture>
  );
}
