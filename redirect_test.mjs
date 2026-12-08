// Tests the mattmacy.github.io/theseus redirect site locally, like GitHub Pages: served under
// /theseus/, with 404.html for missing paths.
//  1. fresh visitor: /theseus/, /theseus/play.html?exe=dxd_prog, /theseus/some/deep?x=1 → retroludic.games
//  2. returning visitor: the old site (with its offline service worker) first, then the redirect
//     site swapped in; the old worker must be gone and its cache deleted afterwards.
// Usage: node redirect_test.mjs <old site dir> <redirect dir> <port>
import http from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { createRequire } from "node:module";
const require = createRequire("/home/mattmacy/claude-work/deusex-web/third_party/node/package.json");
const puppeteer = require("puppeteer-core");

const [oldDir, newDir, port] = process.argv.slice(2);
let root = oldDir;
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".wasm": "application/wasm", ".css": "text/css" };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/check.html") { res.writeHead(200, { "content-type": "text/html" }); return res.end("<p>check</p>"); }
  if (!u.pathname.startsWith("/theseus/") && u.pathname !== "/theseus") { res.writeHead(404); return res.end(); }
  let p = u.pathname.replace(/^\/theseus/, "") || "/";
  if (p.endsWith("/")) p += "index.html";
  let f = join(root, p);
  let status = 200;
  if (!existsSync(f) || statSync(f).isDirectory()) { f = join(root, "404.html"); status = 404; if (!existsSync(f)) { res.writeHead(404); return res.end(); } }
  res.writeHead(status, { "content-type": types[extname(f)] ?? "application/octet-stream", "cache-control": "no-cache" });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(+port, "127.0.0.1", r));
const base = `http://localhost:${port}`;
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
const fails = [];
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fails.push(what); };
const landed = async (page, url) => {
  await page.goto(url, { waitUntil: "domcontentloaded" }).catch(() => {});
  for (let i = 0; i < 40 && !page.url().startsWith("https://retroludic.games"); i++) await new Promise((r) => setTimeout(r, 250));
  return page.url();
};
const swState = async (page) => {
  await page.goto(`${base}/check.html`);
  return page.evaluate(async () => ({ regs: (await navigator.serviceWorker.getRegistrations()).length, caches: await caches.keys() }));
};
try {
  // 1. Fresh visitors (the redirect site from the start).
  root = newDir;
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  for (const [from, to] of [
    ["/theseus/", "https://retroludic.games/"],
    ["/theseus", "https://retroludic.games/"],
    ["/theseus/index.html", "https://retroludic.games/"],
    // Cloudflare Pages drops ".html" (a 308 to /play?..., /credits).
    ["/theseus/play.html?exe=dxd_prog", "https://retroludic.games/play?exe=dxd_prog"],
    ["/theseus/credits.html", "https://retroludic.games/credits"],
    ["/theseus/?game=duke#x", "https://retroludic.games/?game=duke#x"],
  ]) check((await landed(page, base + from)) === to, `fresh ${from} -> ${to} (got ${page.url()})`);
  await ctx.close();

  // 2. A returning visitor with the old site's service worker and page cache.
  root = oldDir;
  const ctx2 = await browser.createBrowserContext();
  const p2 = await ctx2.newPage();
  await p2.goto(`${base}/theseus/`, { waitUntil: "load" });
  await p2.evaluate(async () => { await navigator.serviceWorker.ready; });
  // The old page registers the worker; give it time to cache the page.
  await p2.goto(`${base}/theseus/`, { waitUntil: "load" });
  await new Promise((r) => setTimeout(r, 1500));
  const before = await swState(p2);
  check(before.regs === 1 && before.caches.length >= 1, `the old site installed its worker and cache (${JSON.stringify(before)})`);
  root = newDir;
  check((await landed(p2, `${base}/theseus/play.html?exe=thf_prog`)) === "https://retroludic.games/play?exe=thf_prog", `returning play.html -> retroludic.games (got ${p2.url()})`);
  const after = await swState(p2);
  check(after.regs === 0 && after.caches.length === 0, `the old worker and cache are gone (${JSON.stringify(after)})`);
  await ctx2.close();
} finally {
  await browser.close();
  server.close();
}
console.log(fails.length ? `FAILED ${fails.length}` : "all ok");
process.exit(fails.length ? 1 : 0);
