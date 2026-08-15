import { ExperienceField } from "@/components/ExperienceField";
import { SiteDrawer } from "@/components/SiteDrawer";
import { chapters, orbitHub, projects } from "@/lib/experience";

export const metadata = {
  title: "Experience · Zem Wang",
};

export default function ExperiencePage() {
  return (
    <div className="experience-shell">
      <SiteDrawer title="Experience" floating />
      <ExperienceField chapters={chapters} hub={orbitHub} projects={projects} />
    </div>
  );
}
