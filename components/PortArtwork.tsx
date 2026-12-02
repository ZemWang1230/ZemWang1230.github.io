"use client";

import { useEffect, useRef, useState } from "react";
import { OrbitPicture } from "./OrbitPicture";

export function PortArtwork({ id, room }: { id: string; room: string }) {
  const holder = useRef<HTMLSpanElement>(null);
  const [approaching, setApproaching] = useState(false);
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    const root = holder.current;
    if (!root) return;
    if (typeof IntersectionObserver === "undefined") {
      setApproaching(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setApproaching(true);
          observer.disconnect();
        }
      },
      { rootMargin: Math.round(Math.min(innerHeight * 0.9, 900)) + "px 0px" },
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  const scene = id + "-port",
    alt = room + " station on the orbital ring",
    sizes = "(max-width: 700px) 153vw, 94vw";
  return (
    <span className="port-artwork" ref={holder}>
      {approaching && (
        <OrbitPicture
          scene={scene}
          alt={alt}
          sizes={sizes}
          fallbackOnly={fallback}
          onError={() => setFallback(true)}
        />
      )}
      <noscript>
        <OrbitPicture scene={scene} alt={alt} sizes={sizes} lazy />
      </noscript>
    </span>
  );
}
