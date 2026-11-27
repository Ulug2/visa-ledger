// Serves a site folder with exactly the headers its vercel.json sends in production, so
// local checks run under the production Content-Security-Policy and CORS rules.
//
//   node tools/serve.mjs sites/sponsor-ledger --port 8090 [--host 127.0.0.1] [--log requests.jsonl]
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { readFileSync, appendFileSync } from "node:fs";
import { join, resolve, extname, sep } from "node:path";

const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const ROOT = resolve(process.argv[2] || ".");
const PORT = Number(arg("--port", 8080));
const HOST = arg("--host", "127.0.0.1");
const LOG = arg("--log", "");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".png": "image/png" };
const rules = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8")).headers.map((r) => ({
  re: new RegExp(`^${r.source.replace(/[.]/g, "\\.").replace(/\(\.\*\)/g, ".*")}$`),
  headers: r.headers,
}));

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (LOG) {
    appendFileSync(LOG, JSON.stringify({ time: Date.now(), method: req.method, path, origin: req.headers.origin || "", authorization: Boolean(req.headers.authorization), cookies: req.headers.cookie ? ["present"] : [] }) + "\n");
  }
  let file = resolve(ROOT, "." + path);
  if (!file.startsWith(ROOT + sep) && file !== ROOT) {
    res.writeHead(403).end();
    return;
  }
  try {
    if ((await stat(file)).isDirectory()) {
      file = join(file, "index.html");
    }
    const body = await readFile(file);
    const headers = { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" };
    for (const r of rules) {
      if (r.re.test(path)) {
        for (const h of r.headers) {
          if (h.key !== "Cache-Control") {
            headers[h.key] = h.value;
          }
        }
      }
    }
    res.writeHead(200, headers).end(req.method === "HEAD" ? undefined : body);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
  }
}).listen(PORT, HOST, () => console.log(`Serving ${ROOT} on http://${HOST.includes(":") ? `[${HOST}]` : HOST}:${PORT}/`));
