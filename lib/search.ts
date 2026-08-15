export const SEARCH_QUERY_MAX_LENGTH = 80;
const ARTICLE_HIT_LIMIT = 8;
const TAXONOMY_HIT_LIMIT = 8;

export type SearchArticleDoc = {
  slug: string;
  title: string;
  summary: string;
  content: string;
  date: string;
  tags: string[];
  series: string[];
};

export type SearchTaxonomyDoc = {
  name: string;
  count: number;
};

export type SearchIndex = {
  articles: SearchArticleDoc[];
  tags: SearchTaxonomyDoc[];
  series: SearchTaxonomyDoc[];
};

export type SearchHitKind = "article" | "tag" | "series";

export type SearchHit = {
  kind: SearchHitKind;
  href: string;
  title: string;
  snippet: string;
};

export type SearchResults = {
  articles: SearchHit[];
  tags: SearchHit[];
  series: SearchHit[];
};

const SAFE_ARTICLE_SLUG = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

export function normalizeQuery(raw: string): string {
  return raw.normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, SEARCH_QUERY_MAX_LENGTH).toLowerCase();
}

export function toPlainText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]+`/g, " ")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[#>*_~-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function flattenSearchResults(results: SearchResults): SearchHit[] {
  return [...results.articles, ...results.tags, ...results.series];
}

export function searchSite(query: string, index: SearchIndex): SearchResults {
  const q = normalizeQuery(query);
  if (!q) {
    return { articles: [], tags: [], series: [] };
  }

  const articles = index.articles
    .map((article) => scoreArticle(article, q))
    .filter((item): item is { score: number; hit: SearchHit } => item !== null)
    .sort((a, b) => b.score - a.score || a.hit.title.localeCompare(b.hit.title, "zh"))
    .slice(0, ARTICLE_HIT_LIMIT)
    .map((item) => item.hit);

  return {
    articles,
    tags: collectTaxonomyHits(index.tags, q, "tag"),
    series: collectTaxonomyHits(index.series, q, "series"),
  };
}

function collectTaxonomyHits(
  items: SearchTaxonomyDoc[],
  query: string,
  kind: "tag" | "series",
): SearchHit[] {
  const prefix = kind === "tag" ? "/tags" : "/series";
  const hits: Array<{ score: number; hit: SearchHit }> = [];

  for (const item of items) {
    const score = scoreLabel(item.name, query);
    if (score <= 0) continue;
    hits.push({
      score,
      hit: {
        kind,
        href: `${prefix}/${encodeURIComponent(item.name)}`,
        title: item.name,
        snippet: item.count === 1 ? "1 article" : `${item.count} articles`,
      },
    });
  }

  return hits
    .sort((a, b) => b.score - a.score || a.hit.title.localeCompare(b.hit.title, "zh"))
    .slice(0, TAXONOMY_HIT_LIMIT)
    .map((item) => item.hit);
}

function scoreArticle(article: SearchArticleDoc, query: string): { score: number; hit: SearchHit } | null {
  if (!SAFE_ARTICLE_SLUG.test(article.slug)) return null;

  const titleScore = scoreLabel(article.title, query);
  const summary = article.summary.toLowerCase();
  const content = article.content.toLowerCase();
  const tagged =
    article.tags.some((name) => name.toLowerCase().includes(query)) ||
    article.series.some((name) => name.toLowerCase().includes(query));

  let score = titleScore;
  if (summary.includes(query)) score = Math.max(score, 50);
  if (tagged) score = Math.max(score, 40);
  if (content.includes(query)) score = Math.max(score, 20);
  if (score <= 0) return null;

  const snippetSource =
    titleScore > 0
      ? article.summary || article.content
      : summary.includes(query)
        ? article.summary
        : article.content || article.summary;

  return {
    score,
    hit: {
      kind: "article",
      href: `/articles/${article.slug}`,
      title: article.title,
      snippet: makeSnippet(snippetSource, query),
    },
  };
}

function scoreLabel(label: string, query: string): number {
  const value = label.toLowerCase();
  if (value === query) return 100;
  if (value.startsWith(query)) return 90;
  if (value.includes(query)) return 80;
  return 0;
}

function makeSnippet(text: string, query: string, radius = 48): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (!compact) return "";
  const lower = compact.toLowerCase();
  const index = lower.indexOf(query);
  if (index === -1) {
    return compact.length > radius * 2 ? `${compact.slice(0, radius * 2).trim()}…` : compact;
  }
  const start = Math.max(0, index - radius);
  const end = Math.min(compact.length, index + query.length + radius);
  return `${start > 0 ? "…" : ""}${compact.slice(start, end).trim()}${end < compact.length ? "…" : ""}`;
}
