import type { ReactEventHandler } from "react";

export function OrbitPicture({
  scene,
  portrait,
  reducedScene,
  className,
  alt = "",
  priority = false,
  lazy = false,
  fallbackOnly = false,
  onLoad,
  onError,
}: {
  scene: string;
  portrait?: string;
  reducedScene?: string;
  className?: string;
  alt?: string;
  priority?: boolean;
  lazy?: boolean;
  fallbackOnly?: boolean;
  onLoad?: ReactEventHandler<HTMLImageElement>;
  onError?: ReactEventHandler<HTMLImageElement>;
}) {
  const file = (name: string, size: string) => `/orbit/${name}-${size}.webp`;
  const jpeg = (name: string) => `/orbit/${name}-fallback.jpg`;
  return (
    <picture className={className}>
      {reducedScene && (
        <>
          <source
            type="image/webp"
            media="(prefers-reduced-motion: reduce) and (max-width: 700px)"
            srcSet={file(`${reducedScene}-portrait`, "720")}
          />
          <source
            type="image/jpeg"
            media="(prefers-reduced-motion: reduce) and (max-width: 700px)"
            srcSet={jpeg(`${reducedScene}-portrait`)}
          />
          <source
            type="image/webp"
            media="(prefers-reduced-motion: reduce)"
            srcSet={file(reducedScene, "full")}
          />
          <source
            type="image/jpeg"
            media="(prefers-reduced-motion: reduce)"
            srcSet={jpeg(reducedScene)}
          />
        </>
      )}
      {!fallbackOnly && (
        <>
          <source type="image/webp" media="(max-width: 700px)" srcSet={file(portrait ?? scene, "720")} />
          {portrait && <source type="image/jpeg" media="(max-width: 700px)" srcSet={jpeg(portrait)} />}
          <source type="image/webp" media="(max-width: 1200px)" srcSet={file(scene, "1280")} />
          <source type="image/webp" srcSet={file(scene, "full")} />
        </>
      )}
      <img
        src={jpeg(scene)}
        width={2172}
        height={724}
        alt={alt}
        loading={lazy ? "lazy" : "eager"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        onLoad={onLoad}
        onError={onError}
      />
    </picture>
  );
}
