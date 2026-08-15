import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildSearchIndex } from "../lib/search-index.ts";

const dest = path.join(process.cwd(), "public", "search-index.json");
mkdirSync(path.dirname(dest), { recursive: true });
writeFileSync(dest, `${JSON.stringify(buildSearchIndex())}\n`);
console.log("Wrote public/search-index.json");
