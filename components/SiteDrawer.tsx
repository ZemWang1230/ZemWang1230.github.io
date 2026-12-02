"use client";

import { usePathname } from "next/navigation";
import { useRef, useState, type MouseEvent } from "react";
import { icons } from "@/lib/site-icons";
import { SiteIcon } from "./SiteIcon";
import { SiteSearch } from "./SiteSearch";

const links = [
  ["/", "Home"],
  ["/experience/", "Experience"],
  ["/articles/", "Articles"],
  ["/archives/", "Archive"],
  ["/series/", "Series"],
  ["/tags/", "Tags"],
] as const;

export function SiteDrawer({ immersive = false }: { immersive?: boolean }) {
  const pathname = usePathname() ?? "/";
  const drawer = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const active = (href: string) => (href === "/" ? pathname === "/" : (pathname + "/").startsWith(href));
  const close = () => {
    if (!drawer.current?.open) return;
    drawer.current.close();
    setOpen(false);
    menuButton.current?.focus({ preventScroll: true });
  };
  const startedOutside = useRef(false);
  function navigate(event: MouseEvent<HTMLAnchorElement>, destination: string) {
    if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    close();
    if (destination !== location.pathname) return;
    event.preventDefault();
    const shell = document.querySelector<HTMLElement>(".content-shell");
    // WebKit can otherwise restore the position from before a same-document Home action on reload.
    if (destination === "/") history.scrollRestoration = "manual";
    (shell ?? window).scrollTo({ top: 0, behavior: "instant" });
    const oldURL = location.href;
    history.replaceState(history.state, "", location.pathname + location.search);
    if (oldURL !== location.href) {
      window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: location.href }));
    }
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>("#main-content")?.focus({ preventScroll: true }),
    );
  }
  function outside(dialog: HTMLDialogElement, x: number, y: number) {
    const box = dialog.getBoundingClientRect();
    return x < box.left || x > box.right || y < box.top || y > box.bottom;
  }

  return (
    <>
      <header className={`site-mast${immersive ? " mast-space" : ""}`}>
        <a
          className="skip-content"
          href="#main-content"
          onClick={(event) => {
            const main = document.getElementById("main-content");
            if (!main) return;
            event.preventDefault();
            main.focus({ preventScroll: true });
            main.scrollIntoView({ block: "start" });
          }}
        >
          Skip to content
        </a>
        <a
          className="site-wordmark"
          href="/"
          aria-label="Zem Wang, home"
          onClick={(e) => navigate(e, "/")}
        >
          <span className="orbit-mark" aria-hidden="true" /> Zem Wang
        </a>
        <nav className="mast-links" aria-label="Primary">
          {links.slice(1, 3).map(([href, label]) => (
            <a
              key={href}
              href={href}
              onClick={(e) => navigate(e, href)}
              aria-current={active(href) ? "page" : undefined}
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="mast-tools">
          <SiteSearch onOpen={close} />
          <button
            ref={menuButton}
            type="button"
            className="menu-button"
            aria-label="Open navigation"
            aria-haspopup="dialog"
            aria-controls="site-navigation-dialog"
            aria-expanded={open}
            onClick={() => {
              drawer.current?.showModal();
              setOpen(true);
            }}
          >
            <SiteIcon icon={icons.menu} />
          </button>
        </div>
      </header>
      <dialog
        ref={drawer}
        id="site-navigation-dialog"
        className={`site-drawer${immersive ? " drawer-space" : ""}`}
        aria-label="Site navigation"
        onClose={() => {
          if (!drawer.current?.open) setOpen(false);
        }}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onKeyDownCapture={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
        onPointerDown={(event) => {
          startedOutside.current =
            event.target === event.currentTarget &&
            outside(event.currentTarget, event.clientX, event.clientY);
        }}
        onClick={(event) => {
          if (
            startedOutside.current &&
            event.target === event.currentTarget &&
            outside(event.currentTarget, event.clientX, event.clientY)
          )
            close();
        }}
      >
        <div className="drawer-top">
          <span>Zem Wang</span>
          <button type="button" className="menu-button" aria-label="Close navigation" onClick={close}>
            <SiteIcon icon={icons.close} />
          </button>
        </div>
        <nav>
          {links.map(([href, label]) => (
            <a
              key={href}
              href={href}
              onClick={(e) => navigate(e, href)}
              aria-current={active(href) ? "page" : undefined}
            >
              {label}
              <SiteIcon icon={icons.next} size={19} />
            </a>
          ))}
        </nav>
        {immersive && (
          <a className="drawer-photo-credit" href="https://science.nasa.gov/resource/the-blue-marble/">
            Earth photograph · Apollo 17 / NASA
          </a>
        )}
      </dialog>
    </>
  );
}
