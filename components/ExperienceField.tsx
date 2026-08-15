"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  EXPERIENCE_VIEW,
  type ExperienceChapter,
  type ExperienceHub,
  type ExperienceProject,
} from "@/lib/experience";

type Mode = "sol" | "orbit";

type Selection =
  | { kind: "chapter"; id: string }
  | { kind: "hub" }
  | { kind: "project"; id: string };

const MAX_DPR = 1.5;
const NARROW_QUERY = "(max-width: 800px)";

const OWN_GITHUB_HREF = /^https:\/\/github\.com\/ZemWang1230\/[A-Za-z0-9_.-]+$/;

type Point = { x: number; y: number };

function useNarrow() {
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    const media = window.matchMedia(NARROW_QUERY);
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return narrow;
}

function viewBoxForNodes(nodes: Point[], pad: number, labelPad: number) {
  if (nodes.length === 0) {
    return `0 0 ${EXPERIENCE_VIEW.width} ${EXPERIENCE_VIEW.height}`;
  }

  const xs = nodes.map((node) => node.x);
  const ys = nodes.map((node) => node.y);
  const minX = Math.min(...xs) - pad;
  const maxX = Math.max(...xs) + pad + labelPad;
  const minY = Math.min(...ys) - pad;
  const maxY = Math.max(...ys) + pad;
  return `${minX} ${minY} ${Math.max(1, maxX - minX)} ${Math.max(1, maxY - minY)}`;
}

function projectHref(href: string | undefined): string | null {
  if (!href || !OWN_GITHUB_HREF.test(href)) return null;
  return href;
}

function activateOnKey(event: KeyboardEvent, action: () => void) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    action();
  }
}

export function ExperienceField({
  chapters,
  hub,
  projects,
}: {
  chapters: ExperienceChapter[];
  hub: ExperienceHub;
  projects: ExperienceProject[];
}) {
  const labelId = useId();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const narrow = useNarrow();
  const [mode, setMode] = useState<Mode>("sol");
  const [selection, setSelection] = useState<Selection>({
    kind: "chapter",
    id: chapters[0]?.id ?? "",
  });

  const selectedChapter =
    selection.kind === "chapter"
      ? chapters.find((chapter) => chapter.id === selection.id) ?? chapters[0]
      : null;
  const selectedProject =
    selection.kind === "project"
      ? projects.find((project) => project.id === selection.id) ?? null
      : null;
  const showProjects = mode === "orbit" && projects.length > 0;
  const halo = showProjects ? hub : chapters.find((chapter) => chapter.current) ?? chapters[0];
  const hubActive = selection.kind === "hub";
  const selectedProjectHref = projectHref(selectedProject?.href);
  const skyViewBox = narrow
    ? viewBoxForNodes(projects.length > 0 ? [hub, ...projects] : chapters, 160, 100)
    : `0 0 ${EXPERIENCE_VIEW.width} ${EXPERIENCE_VIEW.height}`;
  const starHit = narrow ? 28 : 18;
  const projectHit = narrow ? 24 : 16;
  const projectCore = narrow ? 6 : 4.5;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const motes = Array.from({ length: 48 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.6 + Math.random() * 1.1,
      a: 0.04 + Math.random() * 0.08,
      vx: (Math.random() - 0.5) * 0.00012,
      vy: (Math.random() - 0.5) * 0.00012,
    }));

    let frameId = 0;
    let disposed = false;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      ctx.clearRect(0, 0, width, height);
      for (const mote of motes) {
        ctx.fillStyle = `rgba(224, 122, 122, ${mote.a})`;
        ctx.beginPath();
        ctx.arc(mote.x * width, mote.y * height, mote.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const tick = () => {
      if (disposed) return;
      for (const mote of motes) {
        mote.x += mote.vx;
        mote.y += mote.vy;
        if (mote.x < 0 || mote.x > 1) mote.vx *= -1;
        if (mote.y < 0 || mote.y > 1) mote.vy *= -1;
      }
      draw();
      frameId = window.requestAnimationFrame(tick);
    };

    resize();
    draw();
    window.addEventListener("resize", resize);
    if (!reduceMotion) frameId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.removeEventListener("resize", resize);
      window.cancelAnimationFrame(frameId);
    };
  }, []);

  const selectChapter = (id: string) => {
    setSelection({ kind: "chapter", id });
  };

  const selectProject = (id: string) => {
    setSelection({ kind: "project", id });
  };

  const setView = (next: Mode) => {
    setMode(next);
    setSelection(
      next === "orbit" ? { kind: "hub" } : { kind: "chapter", id: chapters[0]?.id ?? "" },
    );
  };

  return (
    <div className={`experience-field${showProjects ? " is-orbit" : ""}`}>
      <canvas ref={canvasRef} className="experience-dust" aria-hidden="true" />

      {projects.length > 0 ? (
        <div className="experience-modes" role="tablist" aria-label="Experience view">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "sol"}
            className={mode === "sol" ? "is-on" : undefined}
            onClick={() => setView("sol")}
          >
            Sol
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "orbit"}
            className={mode === "orbit" ? "is-on" : undefined}
            onClick={() => setView("orbit")}
          >
            Orbit
          </button>
        </div>
      ) : null}

      <svg
        className="experience-sky"
        viewBox={skyViewBox}
        preserveAspectRatio="xMidYMid meet"
        aria-labelledby={labelId}
      >
        <title id={labelId}>Experience constellation</title>
        {halo ? (
          <>
            <circle className="experience-halo" cx={halo.x} cy={halo.y} r="86" />
            <circle className="experience-halo is-late" cx={halo.x} cy={halo.y} r="148" />
          </>
        ) : null}

        {showProjects
          ? projects.map((project) => (
              <line
                key={`${hub.id}-${project.id}`}
                className="experience-edge"
                x1={hub.x}
                y1={hub.y}
                x2={project.x}
                y2={project.y}
              />
            ))
          : null}

        {showProjects ? (
          <g
            className={`experience-node is-star${hubActive ? " is-active" : ""}`}
            transform={`translate(${hub.x} ${hub.y})`}
            role="button"
            tabIndex={0}
            aria-pressed={hubActive}
            aria-label={hub.title}
            onClick={() => setSelection({ kind: "hub" })}
            onKeyDown={(event) => activateOnKey(event, () => setSelection({ kind: "hub" }))}
          >
            <circle className="experience-node-hit" r={starHit} />
            <circle className="experience-node-core" r="8" />
            <text x="18" y="5">
              {hub.label}
            </text>
          </g>
        ) : (
          chapters.map((chapter) => {
            const active = selection.kind === "chapter" && selection.id === chapter.id;
            return (
              <g
                key={chapter.id}
                className={`experience-node is-star${active ? " is-active" : ""}`}
                transform={`translate(${chapter.x} ${chapter.y})`}
                role="button"
                tabIndex={0}
                aria-pressed={active}
                aria-label={chapter.role}
                onClick={() => selectChapter(chapter.id)}
                onKeyDown={(event) => activateOnKey(event, () => selectChapter(chapter.id))}
              >
                <circle className="experience-node-hit" r={starHit} />
                <circle className="experience-node-core" r="8" />
                <text x="18" y="5">
                  {chapter.label}
                </text>
              </g>
            );
          })
        )}

        {showProjects
          ? projects.map((project) => {
              const active = selection.kind === "project" && selection.id === project.id;
              return (
                <g
                  key={project.id}
                  className={`experience-node${active ? " is-active" : ""}`}
                  transform={`translate(${project.x} ${project.y})`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={active}
                  aria-label={project.title}
                  onClick={() => selectProject(project.id)}
                  onKeyDown={(event) => activateOnKey(event, () => selectProject(project.id))}
                >
                  <circle className="experience-node-hit" r={projectHit} />
                  <circle className="experience-node-core" r={projectCore} />
                  <text x="12" y="4">
                    {project.label}
                  </text>
                </g>
              );
            })
          : null}
      </svg>

      <aside className="experience-panel" aria-live="polite">
        {selectedProject ? (
          <>
            <p className="kicker">Project</p>
            <h2>{selectedProject.title}</h2>
            {selectedProject.kind ? <p className="experience-panel-org">{selectedProject.kind}</p> : null}
            {selectedProject.summary ? (
              <p className="experience-panel-copy">{selectedProject.summary}</p>
            ) : null}
            {selectedProjectHref ? (
              <a
                className="experience-panel-link"
                href={selectedProjectHref}
                target="_blank"
                rel="noreferrer"
              >
                Open repo
              </a>
            ) : null}
          </>
        ) : hubActive ? (
          <>
            <p className="kicker">Orbit</p>
            <h2>{hub.title}</h2>
            <p className="experience-panel-copy">{hub.summary}</p>
          </>
        ) : selectedChapter ? (
          <>
            {selectedChapter.period ? <p className="kicker">{selectedChapter.period}</p> : null}
            <h2>{selectedChapter.role}</h2>
            {selectedChapter.org ? <p className="experience-panel-org">{selectedChapter.org}</p> : null}
            {selectedChapter.summary ? (
              <p className="experience-panel-copy">{selectedChapter.summary}</p>
            ) : null}
          </>
        ) : null}
      </aside>

      <p className="experience-hint">
        {showProjects
          ? "The work that found its orbit."
          : "A single star, still burning."}
      </p>
    </div>
  );
}
