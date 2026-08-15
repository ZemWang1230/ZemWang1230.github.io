import fs from "node:fs";
import path from "node:path";

const slug = process.argv[2];

if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) {
  console.error("Usage: npm run new:article -- <slug>");
  console.error("Slug must be kebab-case, e.g. my-new-post");
  process.exit(1);
}

const articleDir = path.join(process.cwd(), "content/articles", slug);
const indexPath = path.join(articleDir, "index.md");
const imagesDir = path.join(articleDir, "images");

if (fs.existsSync(indexPath)) {
  console.error(`Article already exists: ${indexPath}`);
  process.exit(1);
}

const title = slug
  .split("-")
  .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
  .join(" ");

const now = new Date();
const offsetMin = -now.getTimezoneOffset();
const sign = offsetMin >= 0 ? "+" : "-";
const abs = Math.abs(offsetMin);
const hh = String(Math.floor(abs / 60)).padStart(2, "0");
const mm = String(abs % 60).padStart(2, "0");
const localIso = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
  .toISOString()
  .slice(0, 19);
const date = `${localIso}${sign}${hh}:${mm}`;

const template = `---
date: '${date}'
title: '${title}'
author: ["Zem"]
summary: ""
tags: ["", ""]
series: [""]
---

`;

fs.mkdirSync(imagesDir, { recursive: true });
fs.writeFileSync(indexPath, template, "utf8");

console.log(`Created ${indexPath}`);
console.log(`Created ${imagesDir}/`);
console.log("Put images only under content/articles/<slug>/images/");
console.log('In markdown keep: ![alt](./images/your-file.png)');
