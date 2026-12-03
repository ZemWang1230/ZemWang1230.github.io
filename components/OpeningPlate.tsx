"use client";
import { useCallback, useEffect, useState, type RefObject } from "react";
import { artUrl, artSet } from "@/lib/orbit-art";
import plates from "@/public/opening/plates.json";
import {
  avifCandidates,
  openingDesktopSizes,
  openingPortraitMedia,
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
          srcSet={artSet(
            base,
            [...webp].map(([w, k]) => [k + ".webp", w]),
          )}
        />
      )}
      <source type="image/jpeg" media={media} srcSet={artUrl(base + "fallback.jpg")} />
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
  onFailed: (layer: CameraLayer, src: string) => void;
}) {
  const [tier, setTier] = useState(0);
  const failedCandidate = useCallback(
    (src: string) => {
      const file = src.split("?", 1)[0];
      if (file.endsWith(".avif")) setTier((current) => Math.max(current, 1));
      else if (file.endsWith(".webp")) setTier(2);
      else if (src) onFailed(layer, src);
    },
    [layer, onFailed],
  );
  useEffect(() => {
    const img = element.current?.querySelector("img");
    if (img?.complete && !img.naturalWidth) failedCandidate(img.currentSrc);
  }, [element, tier, failedCandidate]);
  const reduce = "(prefers-reduced-motion: reduce)",
    phone = openingPortraitMedia;
  return (
    <picture className={"opening-" + layer} ref={element}>
      {layer === "near" && (
        <>
          <Sources
            art="phone-orbit"
            media={`${reduce} and ${phone}, (scripting: none) and ${phone}`}
            sizes="100vw"
            tier={tier}
          />
          <Sources art="orbit" media={reduce + ", (scripting: none)"} sizes="100vw" tier={tier} />
        </>
      )}
      {portrait && <Sources art={portrait} media={phone} sizes="100vw" tier={tier} />}
      <Sources art={scene} sizes={layer === "wide" ? "100vw" : openingDesktopSizes} tier={tier} />
      <img
        loading={priority ? "eager" : "lazy"}
        src={priority ? artUrl("/opening/" + scene + "-fallback.jpg") : undefined}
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
        onError={(event) => failedCandidate(event.currentTarget.currentSrc)}
      />
    </picture>
  );
}
