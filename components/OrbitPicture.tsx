import type { ReactEventHandler } from "react";
import portraits from "@/public/opening/room-portraits.json";

import { artUrl, artSet } from "@/lib/orbit-art";

function candidates(name: string) {
  const base = "/orbit/" + name + "-";
  if (name.endsWith("-portrait"))
    return artSet(base, [
      ["720.webp", 720],
      ["full.webp", name === "ring-portrait" ? 934 : 929],
    ]);
  return artSet(base, [
    ["720.webp", 720],
    ["1280.webp", 1280],
    ["full.webp", 2172],
  ]);
}

export function OrbitPicture({
  scene,
  portrait,
  className,
  alt = "",
  priority = false,
  lazy = false,
  fallbackOnly = false,
  sizes = "100vw",
  onLoad,
  onError,
}: {
  scene: string;
  portrait?: string;
  className?: string;
  alt?: string;
  priority?: boolean;
  lazy?: boolean;
  fallbackOnly?: boolean;
  sizes?: string;
  onLoad?: ReactEventHandler<HTMLImageElement>;
  onError?: ReactEventHandler<HTMLImageElement>;
}) {
  const jpeg = (key: string) => artUrl("/orbit/" + key + "-fallback.jpg");
  const room = scene.endsWith("-room") ? scene.slice(0, -5) : "";
  const roomArt = Object.hasOwn(portraits, room) ? portraits[room as keyof typeof portraits] : null;
  const roomBase = "/opening/" + room + "-room-phone-";
  return (
    <picture className={className}>
      {roomArt && (
        <>
          {!fallbackOnly && (
            <source
              type="image/webp"
              media="(max-width: 700px) and (orientation: portrait)"
              srcSet={artSet(roomBase, [
                ["720.webp", 720],
                ["full.webp", roomArt.width],
              ])}
              sizes="max(100vw, 49svh)"
            />
          )}
          <source
            type="image/jpeg"
            media="(max-width: 700px) and (orientation: portrait)"
            srcSet={artUrl(roomBase + "fallback.jpg")}
          />
        </>
      )}
      {portrait && (
        <>
          {!fallbackOnly && (
            <source
              type="image/webp"
              media="(max-width: 700px)"
              srcSet={candidates(portrait)}
              sizes="100vw"
            />
          )}
          <source type="image/jpeg" media="(max-width: 700px)" srcSet={jpeg(portrait)} />
        </>
      )}
      {!fallbackOnly && <source type="image/webp" srcSet={candidates(scene)} sizes={sizes} />}
      <img
        src={jpeg(scene)}
        width={2172}
        height={724}
        alt={alt}
        loading={lazy ? "lazy" : "eager"}
        fetchPriority={priority ? "high" : lazy ? "low" : "auto"}
        decoding="async"
        onLoad={onLoad}
        onError={onError}
      />
    </picture>
  );
}
