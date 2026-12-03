import Link from "next/link";
import { ArticleList } from "@/components/ArticleList";
import { OrbitOpening } from "@/components/OrbitOpening";
import { PortArtwork } from "@/components/PortArtwork";
import { SiteDrawer } from "@/components/SiteDrawer";
import { SiteIcon } from "@/components/SiteIcon";
import { HomePosition, StationEntry } from "@/components/StationEntry";
import { listArticles } from "@/lib/articles";
import { currentRole, projects } from "@/lib/experience";
import { openingSettings } from "@/lib/orbit-config";
import { avifCandidates, openingDesktopSizes, openingPortraitMedia } from "@/lib/opening-camera";
import { icons } from "@/lib/site-icons";
import "./orbit.css";

export const viewport = { themeColor: "#0a1116" };
const animatedOpening = "(prefers-reduced-motion: no-preference) and (scripting: enabled)";

export default function HomePage() {
  return (
    <div className="orbit-home immersive">
      <link
        rel="preload"
        as="image"
        type="image/avif"
        media={`${openingPortraitMedia} and ${animatedOpening}`}
        imageSrcSet={avifCandidates("phone-window")}
        imageSizes="100vw"
        fetchPriority="high"
      />
      <link
        rel="preload"
        as="image"
        type="image/avif"
        media={`(width > 700px) and ${animatedOpening}, (orientation: landscape) and ${animatedOpening}`}
        imageSrcSet={avifCandidates("window")}
        imageSizes={openingDesktopSizes}
        fetchPriority="high"
      />
      <HomePosition />
      <SiteDrawer immersive />
      <main id="main-content" tabIndex={-1}>
        <OrbitOpening settings={openingSettings} />
        <section
          id="current-role"
          className="role-section orbit-container"
          aria-labelledby="experience-title"
        >
          <div className="role-label">
            <h2 id="experience-title" tabIndex={-1}>
              Experience
            </h2>
            <p>{currentRole.period}</p>
          </div>
          <div className="role-detail">
            <p>{currentRole.org}</p>
            <h3>{currentRole.role}</h3>
            <p className="role-summary">{currentRole.summary}</p>
            <Link className="text-link" href="/experience/" prefetch={false}>
              Open star map <SiteIcon icon={icons.enter} size={16} />
            </Link>
          </div>
        </section>
        <div className="stations orbit-container">
          {projects.map((project, index) => (
            <section
              id={`project-${project.id}`}
              aria-labelledby={`title-${project.id}`}
              className="station-stop"
              key={project.id}
            >
              <div className="station-art">
                <StationEntry id={project.id} title={project.title}>
                  <PortArtwork id={project.id} room={project.room} />
                </StationEntry>
              </div>
              <div className="station-copy">
                <p className="station-position">
                  <span>
                    Station {String(index + 1).padStart(2, "0")} /{" "}
                    {String(projects.length).padStart(2, "0")}
                  </span>
                  <span>{project.kind}</span>
                </p>
                <h3 id={`title-${project.id}`}>{project.title}</h3>
                <p className="project-summary">{project.summary}</p>
                <StationEntry id={project.id} title={project.title} />
              </div>
            </section>
          ))}
        </div>
        <section id="articles" className="home-articles" aria-labelledby="writing-title">
          <div className="orbit-container">
            <header className="writing-head">
              <h2 id="writing-title">Articles</h2>
              <Link className="text-link" href="/archives/">
                Archive <SiteIcon icon={icons.enter} size={16} />
              </Link>
            </header>
            <ArticleList articles={listArticles()} />
            <footer className="reading-footer">
              <Link href="/">Zem Wang</Link>
              <a href="#current-role">Experience</a>
            </footer>
          </div>
        </section>
      </main>
    </div>
  );
}
