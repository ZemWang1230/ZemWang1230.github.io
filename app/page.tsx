import { AvatarField } from "@/components/AvatarField";
import { SiteDrawer } from "@/components/SiteDrawer";
import { SocialLinks } from "@/components/SocialLinks";

export default function HomePage() {
  return (
    <div className="page-shell">
      <AvatarField />
      <SiteDrawer />
      <main className="identity">
        <h1>
          Zem Wang <span>Developer</span>
        </h1>
        <SocialLinks />
      </main>
    </div>
  );
}
