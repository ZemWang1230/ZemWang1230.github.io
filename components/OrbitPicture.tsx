import type { ReactEventHandler } from "react";

function candidates(name: string) {
  const base = "/orbit/" + name + "-";
  if (name.endsWith("-portrait")) {
    const fullWidth = name === "ring-portrait" ? 934 : 929;
    return base + "720.webp 720w, " + base + "full.webp " + fullWidth + "w";
  }
  return base + "720.webp 720w, " + base + "1280.webp 1280w, " + base + "full.webp 2172w";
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
  const jpeg = (key: string) => "/orbit/" + key + "-fallback.jpg";
  return (
    <picture className={className}>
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
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        onLoad={onLoad}
        onError={onError}
      />
    </picture>
  );
}
