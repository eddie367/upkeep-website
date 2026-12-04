#!/usr/bin/env node
// Writes llms.txt (llmstxt.org format): a plain summary of the site plus a list of its
// pages, for AI assistants that read a site instead of crawling it. Built from the
// site's own finished HTML, so it never lists a page that does not exist and it picks
// up new articles on the next build.
//
//   node gen-llms.mjs [--root dist] [--config llms.config.json] [--out <root>/llms.txt]
//
// Skips any page marked noindex, anything matching config.exclude, and refuses to write
// if a config.forbid word shows up in the output (a guard for content that must never be
// promoted). MASTER COPY: ~/Claude/seo-research/site-audit/gen-llms.mjs. The Astro sites
// carry a copy in scripts/ so their host can run it at build time.
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const root = resolve(arg("--root", "dist"));
const cfg = JSON.parse(readFileSync(resolve(arg("--config", "llms.config.json")), "utf8"));
const out = resolve(arg("--out", join(root, "llms.txt")));
const SKIP_DIRS = new Set(["node_modules", ".git", ".netlify", "_astro", "fonts", "email", "preview", ...(cfg.skipDirs || [])]);

const decode = (s) => String(s || "")
  .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) { if (!SKIP_DIRS.has(f)) walk(p); }
    else if (f.endsWith(".html")) files.push(p);
  }
})(root);

const exclude = (cfg.exclude || []).map((r) => new RegExp(r, "i"));
const pages = [];
for (const f of files) {
  const html = readFileSync(f, "utf8");
  if (/<meta[^>]+name=["']robots["'][^>]+noindex/i.test(html)) continue;
  let path = "/" + relative(root, f).replace(/\\/g, "/");
  path = path.replace(/index\.html$/, "").replace(/\.html$/, "");
  const canon = (html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) || [])[1];
  const url = canon || cfg.origin + path;
  const title = decode((html.match(/<title>([^<]*)<\/title>/i) || [])[1]).split(" | ")[0].trim();
  const desc = decode((html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) || [])[1]);
  if (!title || /^(404|page not found)/i.test(title)) continue;
  if (exclude.some((r) => r.test(path) || r.test(title))) continue;
  pages.push({ path, url, title, desc });
}

const used = new Set();
const lines = [`# ${cfg.name}`, "", `> ${cfg.summary}`, ""];
for (const n of cfg.notes || []) lines.push(`- ${n}`);
if ((cfg.notes || []).length) lines.push("");
for (const sec of cfg.sections) {
  let list;
  if (sec.paths) list = sec.paths.map((p) => pages.find((x) => x.path === p)).filter(Boolean);
  else { const re = new RegExp(sec.match, "i"); list = pages.filter((x) => re.test(x.path)).sort((a, b) => a.path.localeCompare(b.path)); }
  list = list.filter((x) => !used.has(x.path));
  if (!list.length) continue;
  lines.push(`## ${sec.title}`, "");
  if (sec.intro) lines.push(sec.intro, "");
  for (const x of list) { used.add(x.path); lines.push(`- [${x.title}](${x.url})${x.desc ? ": " + x.desc : ""}`); }
  lines.push("");
}
const text = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
for (const w of cfg.forbid || []) {
  if (text.toLowerCase().includes(w.toLowerCase())) { console.error(`llms.txt NOT written: forbidden phrase "${w}" in the output`); process.exit(1); }
}
writeFileSync(out, text);
const left = pages.filter((x) => !used.has(x.path)).length;
console.log(`llms.txt: ${used.size} pages listed${left ? `, ${left} left out (no section matched)` : ""} -> ${out}`);
