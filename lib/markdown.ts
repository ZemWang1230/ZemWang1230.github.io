import { remark } from "remark";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkRehype from "remark-rehype";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from "rehype-sanitize";
import rehypeShiki from "@shikijs/rehype";
import rehypeStringify from "rehype-stringify";
import { createCssVariablesTheme } from "shiki/core";
import { visit } from "unist-util-visit";
import type { Root as MdastRoot } from "mdast";
import type { Element, Root as HastRoot } from "hast";
import { join } from "node:path";
import sharp from "sharp";

export type ArticleHeading = {
  id: string;
  text: string;
  level: 1 | 2 | 3 | 4;
};

const codeLangs = ["solidity", "bash", "shell", "go", "c", "cpp", "json"] as const;

const drakeVueTheme = createCssVariablesTheme({
  name: "drake-vue",
  variablePrefix: "--shiki-",
});

const sanitizeSchema: SanitizeSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), "button"],
  attributes: {
    ...defaultSchema.attributes,
    code: [...(defaultSchema.attributes?.code ?? []), "className", "style"],
    pre: [...(defaultSchema.attributes?.pre ?? []), "className", "style", "tabIndex"],
    span: [...(defaultSchema.attributes?.span ?? []), "className", "style", "ariaHidden"],
    div: [...(defaultSchema.attributes?.div ?? []), "className", "style", "ariaHidden", "dataLanguage"],
    img: [...(defaultSchema.attributes?.img ?? []), "src", "alt", "title", "style"],
    button: [["type", "button"], ["className", "code-block-copy"], "ariaLabel"],
    "*": [...(defaultSchema.attributes?.["*"] ?? []), "className"],
    h1: [...(defaultSchema.attributes?.h1 ?? []), "id"],
    h2: [...(defaultSchema.attributes?.h2 ?? []), "id"],
    h3: [...(defaultSchema.attributes?.h3 ?? []), "id"],
    h4: [...(defaultSchema.attributes?.h4 ?? []), "id"],
  },
  required: {
    ...defaultSchema.required,
    button: { type: "button" },
  },
};

function isLocalArticleImage(url: string): boolean {
  return url.startsWith("./images/") || url.startsWith("images/");
}

function toArticleImageUrl(slug: string, url: string): string | null {
  if (!isLocalArticleImage(url)) return null;
  const suffixAt = url.search(/[?#]/);
  const pathname = suffixAt < 0 ? url : url.slice(0, suffixAt);
  const parts = pathname
    .replace(/^\.?\/?images\//, "")
    .split("/")
    .filter(Boolean);
  if (parts.length === 0 || parts.some((part) => part === "." || part === ".." || part.includes("\0"))) {
    return null;
  }
  return (
    `/articles/${slug}/${parts.map(encodeURIComponent).join("/")}` +
    (suffixAt < 0 ? "" : url.slice(suffixAt))
  );
}

export function articleImagePath(src: unknown): string | null {
  if (typeof src !== "string" || !src.startsWith("/articles/")) return null;
  const pathname = src.split(/[?#]/, 1)[0].slice("/articles/".length);
  let parts: string[];
  try {
    parts = pathname.split("/").map(decodeURIComponent);
  } catch {
    return null;
  }
  if (
    parts.length < 2 ||
    parts.some((part) => !part || part === "." || part === ".." || /[\\/\0]/.test(part))
  )
    return null;
  return join(...parts);
}

function rewriteMarkdownImages(slug: string) {
  return () => (tree: MdastRoot) => {
    visit(tree, "image", (node) => {
      if (!node.url || !isLocalArticleImage(node.url)) return;
      node.url = toArticleImageUrl(slug, node.url) ?? "";
    });
  };
}

function rewriteHtmlImages(slug: string) {
  return () => (tree: HastRoot) => {
    visit(tree, "element", (node) => {
      if (node.tagName !== "img") return;
      const src = node.properties?.src;
      if (typeof src === "string" && isLocalArticleImage(src)) {
        const next = toArticleImageUrl(slug, src);
        if (next) node.properties.src = next;
        else delete node.properties.src;
      }
      rewriteTyporaZoom(node);
    });
  };
}

function rewriteTyporaZoom(node: Element) {
  const style = node.properties?.style;
  if (typeof style !== "string" || !/zoom\s*:/i.test(style)) return;

  const cleaned = style
    .replace(/(?:^|;)\s*zoom\s*:\s*[^;]+;?/i, ";")
    .replace(/;{2,}/g, ";")
    .replace(/^;|;$/g, "")
    .trim();
  if (cleaned) node.properties.style = cleaned;
  else delete node.properties.style;
}

function setMathValue(node: { value: string; data?: { hChildren?: unknown[] } }, value: string) {
  node.value = value;
  const kids = node.data?.hChildren;
  if (!kids?.length) {
    if (!node.data) node.data = {};
    node.data.hChildren = [{ type: "text", value }];
    return;
  }

  const first = kids[0];
  if (first && typeof first === "object" && "type" in first && first.type === "text") {
    Object.assign(first, { value });
    return;
  }

  if (!first || typeof first !== "object" || !("children" in first) || !Array.isArray(first.children))
    return;
  const text = first.children[0];
  if (text && typeof text === "object" && text.type === "text") text.value = value;
  else first.children = [{ type: "text", value }];
}

function braceMultiDigitScripts(value: string): string {
  return value.replace(/([_^])(\d{2,})/g, "$1{$2}");
}

function wrapCjkAsText(value: string): string {
  return value.replace(/[\u4e00-\u9fff\u3001-\u303f\uff01-\uff60]+/g, (chunk, offset, source) => {
    const before = source.slice(Math.max(0, offset - 6), offset);
    if (/\\text\{$/.test(before)) return chunk;
    return `\\,\\text{${chunk}}\\,`;
  });
}

function normalizeArrows(value: string): string {
  return value.replace(/=>/g, "\\Rightarrow ").replace(/(?<!-)->/g, "\\to ");
}

function displayMathRows(value: string): string[] {
  return value
    .split("\n")
    .flatMap((line) => line.split(/\\\\(?:\[[^\]]*\])?/))
    .map((row) => row.trim())
    .filter(Boolean);
}

function normalizeMathSource(value: string, display: boolean): string {
  let next = braceMultiDigitScripts(value.trim());
  next = wrapCjkAsText(next);
  next = normalizeArrows(next);
  if (!display || /\\begin\{/.test(next)) return next;

  const rows = displayMathRows(next);
  if (rows.length <= 1) return next;
  const body = rows.some((row) => row.includes("&"))
    ? rows.join(" \\\\[0.8em]\n")
    : rows.map((row) => `& ${row}`).join(" \\\\[0.8em]\n");
  return `\\begin{aligned}\n${body}\n\\end{aligned}`;
}

function normalizeMath() {
  return (tree: MdastRoot) => {
    visit(tree, "math", (node) => {
      setMathValue(node, normalizeMathSource(node.value, true));
    });
    visit(tree, "inlineMath", (node) => {
      setMathValue(node, normalizeMathSource(node.value, false));
    });
  };
}

function classList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") return value.split(/\s+/).filter(Boolean);
  return [];
}

function languageFromPre(pre: Element): string {
  const code = pre.children.find(
    (child): child is Element => child.type === "element" && child.tagName === "code",
  );
  const classes = [...classList(pre.properties?.className), ...classList(code?.properties?.className)];
  const language = classes
    .find((name) => name.startsWith("language-"))
    ?.slice("language-".length)
    .trim()
    .toLowerCase();
  return language || "text";
}

function codeBlockBar(language: string): Element {
  return {
    type: "element",
    tagName: "div",
    properties: { className: ["code-block-bar"] },
    children: [
      {
        type: "element",
        tagName: "span",
        properties: { className: ["code-block-lang"] },
        children: [{ type: "text", value: language }],
      },
      {
        type: "element",
        tagName: "button",
        properties: {
          type: "button",
          className: ["code-block-copy"],
          ariaLabel: "复制代码",
        },
        children: [{ type: "text", value: "复制" }],
      },
    ],
  };
}

function wrapCodeBlocks() {
  return (tree: HastRoot) => {
    const targets: Array<{ parent: HastRoot | Element; index: number }> = [];

    visit(tree, "element", (node, index, parent) => {
      if (node.tagName !== "pre" || parent == null || index == null) return;
      if (parent.type === "element" && classList(parent.properties?.className).includes("code-block"))
        return;
      if (parent.type !== "root" && parent.type !== "element") return;
      if (languageFromPre(node) === "math") return;
      targets.push({ parent, index });
    });

    for (const { parent, index } of targets) {
      const pre = parent.children[index];
      if (!pre || pre.type !== "element") continue;
      const language = languageFromPre(pre);
      parent.children[index] = {
        type: "element",
        tagName: "div",
        properties: {
          className: ["code-block"],
          dataLanguage: language,
        },
        children: [codeBlockBar(language), pre],
      };
    }
  };
}

function wrapTables() {
  return (tree: HastRoot) => {
    const targets: Array<{ parent: HastRoot | Element; index: number }> = [];

    visit(tree, "element", (node, index, parent) => {
      if (node.tagName !== "table" || parent == null || index == null) return;
      if (parent.type !== "root" && parent.type !== "element") return;
      targets.push({ parent, index });
    });

    for (const { parent, index } of targets) {
      const table = parent.children[index];
      if (!table || table.type !== "element") continue;
      parent.children[index] = {
        type: "element",
        tagName: "div",
        properties: { className: ["table-wrap"] },
        children: [table],
      };
    }
  };
}

function headingText(node: Element): string {
  const parts: string[] = [];
  visit(node, "text", (child) => {
    parts.push(child.value);
  });
  return parts.join("").replace(/\s+/g, " ").trim();
}

function slugifyHeading(text: string): string {
  const slug = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}-]+/gu, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || "section";
}

function attachHeadingIds(headings: ArticleHeading[]) {
  return () => (tree: HastRoot) => {
    const used = new Map<string, number>();

    visit(tree, "element", (node) => {
      if (!/^h[1-4]$/.test(node.tagName)) return;
      const text = headingText(node);
      if (!text) return;

      const level = Number(node.tagName.slice(1)) as ArticleHeading["level"];
      let id = slugifyHeading(text);
      const seen = used.get(id) ?? 0;
      used.set(id, seen + 1);
      if (seen > 0) id = `${id}-${seen + 1}`;

      node.properties = { ...node.properties, id };
      headings.push({ id, text, level });
    });
  };
}

// Reserve the local illustration's space before it downloads. This also keeps deep links
// and the reading line stable while diagrams above them are still loading.
function sizeArticleImages() {
  return async (tree: HastRoot) => {
    const pictures: Element[] = [];
    visit(tree, "element", (node) => {
      if (node.tagName === "img") pictures.push(node);
    });
    for (const node of pictures) {
      const src = node.properties.src;
      const path = articleImagePath(src);
      if (!path) continue;
      try {
        const meta = await sharp(join(process.cwd(), "public/articles", path)).metadata();
        if (!meta.width || !meta.height) continue;
        const rotated = meta.orientation !== undefined && meta.orientation >= 5 && meta.orientation <= 8;
        const w = rotated ? meta.height : meta.width,
          h = rotated ? meta.width : meta.height;
        const specifiedWidth = Number(node.properties.width),
          specifiedHeight = Number(node.properties.height);
        const width =
          specifiedWidth > 0
            ? specifiedWidth
            : specifiedHeight > 0
              ? Math.round((specifiedHeight * w) / h)
              : w;
        const height = specifiedHeight > 0 ? specifiedHeight : Math.round((width * h) / w);
        Object.assign(node.properties, { width, height, loading: "lazy", decoding: "async" });
      } catch (error) {
        throw new Error("Cannot read article image dimensions for " + src, { cause: error });
      }
    }
  };
}

export async function renderMarkdown(
  slug: string,
  markdown: string,
): Promise<{ html: string; headings: ArticleHeading[] }> {
  const headings: ArticleHeading[] = [];
  const file = await remark()
    .use(remarkGfm)
    .use(remarkMath)
    .use(normalizeMath)
    .use(rewriteMarkdownImages(slug))
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rewriteHtmlImages(slug))
    .use(rehypeKatex, { strict: false, output: "html" })
    .use(wrapCodeBlocks)
    .use(rehypeShiki, {
      theme: drakeVueTheme,
      langs: [...codeLangs],
      langAlias: { C: "c" },
      defaultLanguage: "text",
      fallbackLanguage: "text",
      addLanguageClass: true,
    })
    .use(wrapTables)
    .use(rehypeSanitize, sanitizeSchema)
    .use(sizeArticleImages)
    .use(attachHeadingIds(headings))
    .use(rehypeStringify)
    .process(markdown);

  return { html: String(file), headings };
}
