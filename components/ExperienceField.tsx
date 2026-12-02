"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import type { ExperienceChapter, ExperienceProject } from "@/lib/experience";
import type { StationPosition } from "@/lib/orbit-config";
import { icons } from "@/lib/site-icons";
import { OrbitPicture } from "./OrbitPicture";
import { SiteIcon } from "./SiteIcon";

function plainClick(event: MouseEvent<HTMLAnchorElement>) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function StationInterior({ project }: { project: ExperienceProject }) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);

  return (
    <div className={`station-interior interior-${status}`} aria-busy={status === "loading"}>
      <OrbitPicture
        key={attempt}
        scene={`${project.id}-room`}
        alt={project.room}
        fallbackOnly={attempt > 0}
        onLoad={() => setStatus("ready")}
        onError={() => setStatus("error")}
      />
      {status === "loading" && (
        <span className="scene-status" role="status">
          Opening {project.room.toLowerCase()}…
        </span>
      )}
      {status === "error" && (
        <div className="scene-status" role="status">
          <span>Station image unavailable.</span>
          <button
            type="button"
            onClick={() => {
              setStatus("loading");
              setAttempt((n) => n + 1);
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
    let source = history.state?.orbitalOrigin;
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
        {project && <StationInterior key={project.id} project={project} />}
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
