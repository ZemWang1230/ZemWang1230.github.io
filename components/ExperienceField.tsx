"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from "react";
import type { ExperienceChapter, ExperienceProject } from "@/lib/experience";
import type { StationPosition } from "@/lib/orbit-config";
import { icons } from "@/lib/site-icons";
import { OrbitPicture } from "./OrbitPicture";
import { SiteIcon } from "./SiteIcon";
import { takeHomeOrigin } from "./StationEntry";

function plainClick(event: MouseEvent<HTMLAnchorElement>) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function StationInterior({
  project,
  projects,
}: {
  project?: ExperienceProject;
  projects: ExperienceProject[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const id = project?.id ?? null;
  const [frames, setFrames] = useState<{ front: string | null; back: string | null }>({
    front: null,
    back: null,
  });
  const [failure, setFailure] = useState<string | null>(null);
  const [retry, setRetry] = useState({ id: "", count: 0 });
  const attempt = retry.id === id ? retry.count : 0;
  const keys = [
    ...new Set([frames.back, frames.front, id].filter((key): key is string => key !== null)),
  ];

  useLayoutEffect(() => {
    setFailure(null);
    if (!id) return;
    let cancelled = false;
    const image = box.current?.querySelector<HTMLImageElement>(`[data-room="${id}"] img`);
    if (!image) return;
    async function loaded() {
      if (!image) return;
      try {
        await image.decode();
      } catch {
        if (!image.complete || !image.naturalWidth) return;
      }
      if (!cancelled) setFrames((old) => (old.front === id ? old : { front: id, back: old.front }));
    }
    const error = () => {
      if (!cancelled) setFailure(id);
    };
    image.addEventListener("load", loaded);
    image.addEventListener("error", error);
    if (image.complete) {
      if (image.naturalWidth) void loaded();
      else if (image.currentSrc) error();
    }
    return () => {
      cancelled = true;
      image.removeEventListener("load", loaded);
      image.removeEventListener("error", error);
    };
  }, [id, attempt]);

  useEffect(() => {
    if (id && !frames.back) return;
    // Keep the decoded outgoing image until the incoming dissolve (or map return) finishes.
    const expiry = setTimeout(
      () => setFrames((old) => (id ? { front: old.front, back: null } : { front: null, back: null })),
      340,
    );
    return () => clearTimeout(expiry);
  }, [id, frames.back, frames.front]);
  const error = !!id && failure === id;
  const pending = !!id && frames.front !== id && !error;
  return (
    <div
      ref={box}
      className={`station-interior ${!id ? "interior-leaving" : pending ? "interior-loading" : error ? "interior-error" : "interior-ready"}`}
      aria-busy={pending}
    >
      {keys.map((key) => {
        const item = projects.find((p) => p.id === key)!;
        return (
          <div
            key={key}
            data-room={key}
            className={
              "room-plate " +
              (key === frames.front ? "room-front" : key === frames.back ? "room-back" : "room-pending")
            }
          >
            <OrbitPicture
              scene={key + "-room"}
              alt={key === id ? item.room : ""}
              fallbackOnly={retry.id === key && retry.count > 0}
              key={retry.id === key ? retry.count : 0}
              sizes="(max-width: 700px) max(100vw, 117svh), max(100vw, 159svh)"
            />
          </div>
        );
      })}
      {pending && (
        <span className="scene-status loading-status" role="status">
          Opening {project?.room.toLowerCase()}…
        </span>
      )}
      {error && (
        <div className="scene-status" role="status">
          <span>Station image unavailable.</span>
          <button
            type="button"
            onClick={() => {
              setFailure(null);
              setRetry({ id: id!, count: attempt + 1 });
            }}
          >
            Retry image
          </button>
        </div>
      )}
    </div>
  );
}

export function ExperienceField({
  role,
  projects,
  positions,
}: {
  role: ExperienceChapter;
  projects: ExperienceProject[];
  positions: Record<string, StationPosition>;
}) {
  const [active, setActive] = useState<string | null>(null);
  const [origin, setOrigin] = useState<string | null>(null);
  const map = useRef<HTMLDivElement>(null);
  const viewTitle = useRef<HTMLHeadingElement>(null);
  const nextFocus = useRef<string | null>(null);
  const project = projects.find((p) => p.id === active);
  const index = projects.findIndex((p) => p.id === active);

  useLayoutEffect(() => {
    const known = (value: unknown) => projects.some((p) => p.id === value);
    const initial = location.hash.slice(1);
    let source = history.state?.orbitalOrigin ?? takeHomeOrigin(initial);
    if (known(source)) history.replaceState({ ...history.state, orbitalOrigin: source }, "");
    if (!known(source) && known(initial) && document.referrer) {
      const previous = new URL(document.referrer);
      if (previous.origin === location.origin && previous.pathname === "/") {
        source = initial;
        history.replaceState({ ...history.state, orbitalOrigin: source }, "");
      }
    }
    setOrigin(known(source) ? source : null);
    function sync() {
      const id = location.hash.slice(1);
      setActive(known(id) ? id : null);
      if (id && !known(id)) history.replaceState(history.state, "", location.pathname + location.search);
    }
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, [projects]);

  useLayoutEffect(() => {
    const target = nextFocus.current;
    if (!target) return;
    nextFocus.current = null;
    if (target === "room") viewTitle.current?.focus({ preventScroll: true });
    else
      map.current
        ?.querySelector<HTMLAnchorElement>(`[data-station="${target}"]`)
        ?.focus({ preventScroll: true });
  }, [active]);

  function choose(event: MouseEvent<HTMLAnchorElement>, id: string | null) {
    if (!plainClick(event)) return;
    event.preventDefault();
    if (id === active) return;
    nextFocus.current = id === null ? active : active === null ? "room" : null;
    history.replaceState(history.state, "", location.pathname + location.search + (id ? `#${id}` : ""));
    setActive(id);
  }

  const position = active && positions[active];
  const focal = position
    ? ({
        "--landing-x": `${position.wide[0]}%`,
        "--landing-y": `${position.wide[1]}%`,
        "--phone-landing-x": `${position.portrait[0]}%`,
        "--phone-landing-y": `${position.portrait[1]}%`,
      } as CSSProperties)
    : undefined;

  return (
    <main className={`atlas${project ? " in-station" : ""}`} style={focal}>
      <div className="atlas-heading orbit-container">
        <div>
          {project && (
            <a className="map-return" href="/experience/" onClick={(event) => choose(event, null)}>
              <SiteIcon icon={icons.back} size={16} /> Star map
            </a>
          )}
          <h1 ref={viewTitle} tabIndex={-1}>
            {project?.title ?? "Experience"}
          </h1>
        </div>
        <div className="atlas-context">
          {project ? (
            <>
              <span>{project.kind}</span>
              <p>{project.room}</p>
            </>
          ) : (
            <>
              <span>{role.period}</span>
              <p>
                {role.org} · {role.role}
              </p>
            </>
          )}
        </div>
      </div>
      <div className="atlas-stage">
        <div className="map-plane" ref={map}>
          <OrbitPicture
            scene="ring"
            portrait="ring-portrait"
            className="map-art"
            priority
            alt="Four ports on an engineered ring encircling a blue planet"
          />
          <nav className="beacons" aria-label="Choose a station" hidden={!!project}>
            {projects.map((p, i) => {
              const { wide, portrait } = positions[p.id];
              return (
                <a
                  key={p.id}
                  href={`#${p.id}`}
                  data-station={p.id}
                  aria-label={`Enter ${p.title}`}
                  className={`beacon beacon-${p.id}`}
                  onClick={(event) => choose(event, p.id)}
                  style={
                    {
                      "--x": `${wide[0]}%`,
                      "--y": `${wide[1]}%`,
                      "--px": `${portrait[0]}%`,
                      "--py": `${portrait[1]}%`,
                    } as CSSProperties
                  }
                >
                  <span className="beacon-name">
                    <span>{String(i + 1).padStart(2, "0")}</span>
                    {p.label}
                  </span>
                </a>
              );
            })}
          </nav>
        </div>
        <StationInterior project={project} projects={projects} />
      </div>
      <div className="atlas-bottom orbit-container">
        {project ? (
          <>
            <nav className="station-switcher" aria-label="Switch station">
              {projects.map((p, i) => (
                <a
                  key={p.id}
                  href={`#${p.id}`}
                  aria-current={p.id === active ? "location" : undefined}
                  onClick={(event) => choose(event, p.id)}
                >
                  <small>{String(i + 1).padStart(2, "0")}</small>
                  {p.label}
                </a>
              ))}
            </nav>
            <div className="station-details" aria-live="polite" aria-atomic="true">
              <span className="detail-index">
                Station {String(index + 1).padStart(2, "0")} / {String(projects.length).padStart(2, "0")}
              </span>
              <div>
                <p>{project.summary}</p>
                {project.href &&
                  /^https:\/\/github\.com\/ZemWang1230\/[\w.-]+\/?$/.test(project.href) && (
                    <a className="text-link" href={project.href} target="_blank" rel="noreferrer">
                      Open repository <SiteIcon icon={icons.enter} size={16} />
                    </a>
                  )}
              </div>
            </div>
          </>
        ) : (
          <div className="atlas-key">
            <p>Select a station to explore its project.</p>
            <span>{projects.length} stations</span>
          </div>
        )}
        {origin && (
          <a
            className="home-return"
            href={`/#project-${origin}`}
            onClick={(event) => {
              if (plainClick(event) && history.state?.orbitalOrigin === origin && history.length > 1) {
                event.preventDefault();
                history.back();
              }
            }}
          >
            <SiteIcon icon={icons.back} size={16} /> Back to{" "}
            {projects.find((p) => p.id === origin)?.label} on the homepage
          </a>
        )}
        <noscript>
          <ul>
            {projects.map((p) => (
              <li key={p.id}>
                <strong>{p.title}</strong> — {p.summary}
              </li>
            ))}
          </ul>
        </noscript>
      </div>
    </main>
  );
}
