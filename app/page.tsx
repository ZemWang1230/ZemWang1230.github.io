import Link from "next/link";
import { ArticleList } from "@/components/ArticleList";
import { OrbitOpening } from "@/components/OrbitOpening";
import { OrbitPicture } from "@/components/OrbitPicture";
import { SiteDrawer } from "@/components/SiteDrawer";
import { SiteIcon } from "@/components/SiteIcon";
import { HomePosition, StationEntry } from "@/components/StationEntry";
import { listArticles } from "@/lib/articles";
import { currentRole, projects } from "@/lib/experience";
import { openingSettings } from "@/lib/orbit-config";
import { icons } from "@/lib/site-icons";
import "./orbit.css";

export const viewport = { themeColor: "#0a1116" };

export default function HomePage() {
  return (
    <div className="orbit-home immersive">
      <HomePosition />
      <SiteDrawer immersive />
      <main>
        <OrbitOpening settings={openingSettings} />
        <section
          id="current-role"
          className="role-section orbit-container"
          aria-labelledby="experience-title"
        >
          <div className="role-label">
            <h2 id="experience-title">Experience</h2>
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
                  <OrbitPicture
                    scene={`${project.id}-port`}
                    lazy
                    sizes="(max-width: 700px) 174vw, 95vw"
                    alt={`${project.room} station on the orbital ring`}
                  />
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
