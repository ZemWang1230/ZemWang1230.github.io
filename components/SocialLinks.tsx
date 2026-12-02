import { SiteIcon } from "@/components/SiteIcon";
import { icons } from "@/lib/site-icons";

const socials = [
  {
    label: "Email",
    href: "mailto:zhemingwang123@gmail.com",
    icon: icons.email,
  },
  {
    label: "GitHub",
    href: "https://github.com/ZemWang1230",
    icon: icons.github,
  },
  {
    label: "Twitter",
    href: "https://x.com/wwzzmming",
    icon: icons.twitter,
  },
  {
    label: "Telegram",
    href: "https://t.me/ZemWangXXX",
    icon: icons.telegram,
  },
] as const;

export function SocialLinks() {
  return (
    <div className="social-links">
      {socials.map((social) => {
        const isMailto = social.href.startsWith("mailto:");
        return (
          <a
            key={social.label}
            href={social.href}
            target={isMailto ? undefined : "_blank"}
            rel={isMailto ? undefined : "noreferrer"}
            aria-label={social.label}
          >
            <SiteIcon icon={social.icon} size={28} />
          </a>
        );
      })}
    </div>
  );
}
