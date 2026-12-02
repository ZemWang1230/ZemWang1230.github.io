import { ExperienceField } from "@/components/ExperienceField";
import { SiteDrawer } from "@/components/SiteDrawer";
import { currentRole, projects } from "@/lib/experience";
import { stationPositions } from "@/lib/orbit-config";
import "../orbit.css";

export const viewport = { themeColor: "#0a1116" };

export const metadata = {
  title: "Experience · Zem Wang",
};

export default function ExperiencePage() {
  return (
    <div className="experience-shell immersive">
      <SiteDrawer immersive />
      <ExperienceField role={currentRole} projects={projects} positions={stationPositions} />
    </div>
  );
}
