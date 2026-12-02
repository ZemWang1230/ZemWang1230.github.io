"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SiteIcon, type SiteIconData } from "@/components/SiteIcon";
import { icons } from "@/lib/site-icons";
import {
  SEARCH_QUERY_MAX_LENGTH,
  flattenSearchResults,
  searchSite,
  type SearchIndex,
  type SearchHitKind,
  type SearchResults,
} from "@/lib/search";

const kindIcons: Record<SearchHitKind, SiteIconData> = {
  article: icons.article,
  tag: icons.tag,
  series: icons.series,
};

const emptyResults: SearchResults = { articles: [], tags: [], series: [] };

let indexPromise: Promise<SearchIndex> | null = null;

function loadSearchIndex(): Promise<SearchIndex> {
  if (!indexPromise) {
    indexPromise = fetch("/search-index.json", { signal: AbortSignal.timeout(10000) })
      .then(async (response) => {
        if (!response.ok) throw new Error("unavailable");
        return asSearchIndex(await response.json());
      })
      .catch((error) => {
        indexPromise = null;
        throw error;
      });
  }
  return indexPromise;
}

function isMac(): boolean {
  return /Mac|iPhone|iPad/.test(navigator.userAgent);
}

function asSearchIndex(value: unknown): SearchIndex {
  if (!value || typeof value !== "object") throw new Error("invalid");
  const data = value as SearchIndex;
  if (!Array.isArray(data.articles) || !Array.isArray(data.tags) || !Array.isArray(data.series)) {
    throw new Error("invalid");
  }
  if (
    !data.articles.every(isArticleDoc) ||
    !data.tags.every(isTaxonomyDoc) ||
    !data.series.every(isTaxonomyDoc)
  ) {
    throw new Error("invalid");
  }
  return data;
}

function isArticleDoc(value: unknown): value is SearchIndex["articles"][number] {
  if (!value || typeof value !== "object") return false;
  const item = value as SearchIndex["articles"][number];
  return (
    typeof item.slug === "string" &&
    typeof item.title === "string" &&
    typeof item.summary === "string" &&
    typeof item.content === "string" &&
    Array.isArray(item.tags) &&
    Array.isArray(item.series) &&
    item.tags.every((name) => typeof name === "string") &&
    item.series.every((name) => typeof name === "string")
  );
}

function isTaxonomyDoc(value: unknown): value is SearchIndex["tags"][number] {
  if (!value || typeof value !== "object") return false;
  const item = value as SearchIndex["tags"][number];
  return typeof item.name === "string" && typeof item.count === "number";
}

export function SiteSearch({ onOpen }: { onOpen?: () => void }) {
  const pathname = usePathname();
  const panel = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const restoreResultScroll = useRef<number | null>(null);
  const keyboardSelection = useRef(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<SearchIndex | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState(0);
  const [shortcut, setShortcut] = useState("Ctrl+K");
  const results = useMemo(() => (index ? searchSite(query, index) : emptyResults), [index, query]);
  const hits = flattenSearchResults(results);

  const closeSearch = useCallback((returnFocus = true) => {
    panel.current?.close();
    setOpen(false);
    setQuery("");
    setSelected(0);
    if (returnFocus && history.state?.orbitalSearch) {
      const state = { ...history.state };
      delete state.orbitalSearch;
      history.replaceState(state, "");
    }
    if (returnFocus && opener.current?.isConnected) opener.current.focus({ preventScroll: true });
  }, []);

  const openSearch = useCallback(
    (from?: HTMLElement) => {
      if (!panel.current || panel.current.open) return;
      const active = from ?? document.activeElement;
      onOpen?.();
      opener.current =
        active instanceof HTMLElement &&
        active !== document.body &&
        !active.closest("dialog:not([open])")
          ? active
          : trigger.current;
      keyboardSelection.current = false;
      panel.current.showModal();
      setOpen(true);
      input.current?.focus({ preventScroll: true });
    },
    [onOpen],
  );

  useEffect(() => {
    function restore() {
      const memo = history.state?.orbitalSearch;
      if (
        panel.current?.open ||
        pathname?.replace(/\/$/, "") !== location.pathname.replace(/\/$/, "") ||
        !memo ||
        memo.path !== location.pathname + location.search ||
        typeof memo.query !== "string" ||
        !Number.isInteger(memo.selected) ||
        memo.selected < 0 ||
        !Number.isFinite(memo.top)
      )
        return;
      openSearch();
      setQuery(memo.query.slice(0, SEARCH_QUERY_MAX_LENGTH));
      setSelected(memo.selected);
      restoreResultScroll.current = Math.max(0, memo.top);
    }
    let frame = 0;
    const back = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(restore);
    };
    restore();
    window.addEventListener("pageshow", back);
    window.addEventListener("popstate", back);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pageshow", back);
      window.removeEventListener("popstate", back);
    };
  }, [pathname, openSearch]);

  useEffect(() => {
    if (!open || status !== "ready" || restoreResultScroll.current === null) return;
    const list = panel.current?.querySelector(".search-results");
    if (list) list.scrollTop = restoreResultScroll.current;
    restoreResultScroll.current = null;
  }, [open, status, hits.length]);

  function chooseResult(href: string, position: number) {
    if (
      new URL(href, location.href).pathname.replace(/\/$/, "") === location.pathname.replace(/\/$/, "")
    ) {
      closeSearch();
      return;
    }
    history.replaceState(
      {
        ...history.state,
        orbitalSearch: {
          path: location.pathname + location.search,
          query,
          selected: position,
          top: panel.current?.querySelector(".search-results")?.scrollTop ?? 0,
        },
      },
      "",
    );
    closeSearch(false);
  }

  useEffect(() => {
    setShortcut(isMac() ? "⌘K" : "Ctrl+K");
    const toggle = (event: KeyboardEvent) => {
      if (
        event.isComposing ||
        event.repeat ||
        event.key.toLowerCase() !== "k" ||
        !(event.metaKey || event.ctrlKey) ||
        event.altKey
      )
        return;
      event.preventDefault();
      if (panel.current?.open) closeSearch();
      else openSearch(event.target instanceof HTMLElement ? event.target : undefined);
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [closeSearch, openSearch]);

  useEffect(() => {
    if (!open || index) return;
    let cancelled = false;
    setStatus("loading");
    loadSearchIndex()
      .then((data) => {
        if (!cancelled) {
          setIndex(data);
          setStatus("ready");
        }
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [open, index, attempt]);

  useEffect(() => {
    if (open && keyboardSelection.current) {
      panel.current?.querySelector(`#search-hit-${selected}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [selected, open]);

  function changeQuery(value: string) {
    keyboardSelection.current = false;
    setSelected(0);
    setQuery(value);
    const list = panel.current?.querySelector(".search-results");
    if (list) list.scrollTop = 0;
  }
  function hover(position: number) {
    keyboardSelection.current = false;
    setSelected(position);
  }
  return (
    <>
      <button
        ref={trigger}
        className="menu-button"
        type="button"
        aria-label="Search"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="site-search-dialog"
        onClick={(event) => openSearch(event.currentTarget)}
      >
        <SiteIcon icon={icons.search} size={24} />
      </button>
      <dialog
        ref={panel}
        id="site-search-dialog"
        className="search-panel"
        aria-label="Search the site"
        onCancel={(event) => {
          event.preventDefault();
          closeSearch();
        }}
        onKeyDownCapture={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            closeSearch();
          }
        }}
        onClose={() => {
          if (panel.current?.open) return;
          setOpen(false);
        }}
        onClick={(event) => {
          if (event.target !== panel.current) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom
          )
            closeSearch();
        }}
      >
        <div className="search-bar">
          <label className="search-field">
            <SiteIcon icon={icons.search} size={22} />
            <input
              ref={input}
              className="search-input"
              type="search"
              value={query}
              maxLength={SEARCH_QUERY_MAX_LENGTH}
              placeholder="Search the site"
              aria-label="Search query"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              role="combobox"
              aria-expanded={open}
              aria-controls="site-search-results"
              aria-autocomplete="list"
              aria-activedescendant={hits[selected] ? `search-hit-${selected}` : undefined}
              onChange={(event) => changeQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || !hits.length) return;
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  keyboardSelection.current = true;
                  const step = event.key === "ArrowDown" ? 1 : -1;
                  setSelected((n) => (n + step + hits.length) % hits.length);
                } else if (event.key === "Enter" && hits[selected]) {
                  event.preventDefault();
                  panel.current?.querySelector<HTMLAnchorElement>(`#search-hit-${selected}`)?.click();
                }
              }}
            />
          </label>
          <button
            className="menu-button"
            type="button"
            onClick={() => closeSearch()}
            aria-label="Close search"
          >
            <SiteIcon icon={icons.close} size={18} />
          </button>
        </div>
        <div
          id="site-search-results"
          className="search-results"
          role="listbox"
          aria-label="Search results"
        >
          {open && status === "loading" && (
            <div className="search-empty" role="status">
              Gathering pages…
            </div>
          )}
          {open && status === "error" && (
            <div className="search-empty" role="status">
              <p>Search is unavailable.</p>
              <button
                type="button"
                className="search-retry"
                onClick={() => {
                  setAttempt((n) => n + 1);
                  input.current?.focus();
                }}
              >
                Retry search
              </button>
            </div>
          )}
          {open && status === "ready" && !query.trim() && (
            <div className="search-empty">Search articles, tags and series.</div>
          )}
          {open && status === "ready" && query.trim() && !hits.length && (
            <div className="search-empty" role="status">
              <p>Nothing matches</p>
              <span>Try a title, tag, or series name.</span>
            </div>
          )}
          {open && status === "ready" && (
            <>
              <ResultGroup
                label="Articles"
                hits={results.articles}
                offset={0}
                selected={selected}
                onChoose={chooseResult}
                onHover={hover}
              />
              <ResultGroup
                label="Tags"
                hits={results.tags}
                offset={results.articles.length}
                selected={selected}
                onChoose={chooseResult}
                onHover={hover}
              />
              <ResultGroup
                label="Series"
                hits={results.series}
                offset={results.articles.length + results.tags.length}
                selected={selected}
                onChoose={chooseResult}
                onHover={hover}
              />
            </>
          )}
        </div>
        <div className="search-hint">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> move
          </span>
          <span>
            <kbd>↵</kbd> open
          </span>
          <span>
            <kbd>esc</kbd> close
          </span>
          <span className="search-hint-toggle">
            <kbd>{shortcut}</kbd>
          </span>
        </div>
      </dialog>
    </>
  );
}

function ResultGroup({
  label,
  hits,
  offset,
  selected,
  onChoose,
  onHover,
}: {
  label: string;
  hits: SearchResults["articles"];
  offset: number;
  selected: number;
  onChoose: (href: string, position: number) => void;
  onHover: (index: number) => void;
}) {
  if (hits.length === 0) return null;

  return (
    <section className="search-group">
      <h2>{label}</h2>
      {hits.map((hit, index) => {
        const itemIndex = offset + index;
        return (
          <Link
            key={`${hit.kind}-${hit.href}`}
            id={`search-hit-${itemIndex}`}
            href={hit.href}
            role="option"
            aria-selected={selected === itemIndex}
            className={selected === itemIndex ? "is-active" : undefined}
            onClick={(event) => {
              if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
                return;
              onChoose(hit.href, itemIndex);
            }}
            onPointerMove={(event) => {
              if (event.pointerType === "mouse" && (event.movementX || event.movementY))
                onHover(itemIndex);
            }}
          >
            <span className="search-hit-mark">
              <SiteIcon icon={kindIcons[hit.kind]} size={18} />
            </span>
            <span className="search-hit-copy">
              <span className="search-hit-title">{hit.title}</span>
              {hit.snippet ? <span className="search-hit-snippet">{hit.snippet}</span> : null}
            </span>
          </Link>
        );
      })}
    </section>
  );
}
