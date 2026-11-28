// Points the two sites at each other and writes their hosting headers.
//
//   node tools/configure.mjs --ledger https://ledger.example/ --roles https://roles.example/
//   node tools/configure.mjs --local            (http://127.0.0.1:8090/ and http://localhost:8091/)
//
// It sets, in each site: the partner's network URL in the agent's tools and link_labels
// (.hocon), the partner's origin in allowed_peers (agent-manifest.json), Open Roles'
// link to the ledger (data/site.json); rebuilds the networks with the skill's
// build_network.mjs; and writes vercel.json and _headers with CORS on the public agent
// files only, the sandbox worker's policy, and a strict Content-Security-Policy.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
const local = process.argv.includes("--local");
const ledger = new URL(local ? "http://127.0.0.1:8090/" : arg("--ledger"));
const roles = new URL(local ? "http://localhost:8091/" : arg("--roles"));
const SKILL = resolve(process.env.AGENTIFY_SKILL || join(root, "..", "agentic-web", "skills", "agentify-website"));

const sites = [
  { dir: "sponsor-ledger", network: "sponsor_ledger", self: ledger, partner: new URL("open_roles", roles).href, partnerLabel: "Open Roles job board", partnerOrigin: roles.origin, extraConnect: [] },
  { dir: "open-roles", network: "open_roles", self: roles, partner: new URL("sponsor_ledger", ledger).href, partnerLabel: "Sponsor Ledger", partnerOrigin: ledger.origin, extraConnect: ["https://boards-api.greenhouse.io", "https://api.lever.co", "https://api.eu.lever.co", "https://api.ashbyhq.com"] },
];

/** Replace the partner URL in a .hocon file's tools and link_labels. */
function setHocon(file, partner, label) {
  let text = readFileSync(file, "utf8");
  text = text.replace(/"link_labels": \{[^}]*\}/, `"link_labels": {\n        "${partner}": "${label}"\n    }`);
  text = text.replace(/"https?:\/\/[^"\s]+\/(open_roles|sponsor_ledger)"(\s*\n\s*\])/, `"${partner}"$2`);
  writeFileSync(file, text);
}

function csp(site) {
  const connect = ["'self'", "https:", "http://localhost:*", "http://127.0.0.1:*", site.partnerOrigin, ...site.extraConnect];
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${[...new Set(connect)].join(" ")}`,
    `frame-src 'self' ${site.partnerOrigin}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "require-trusted-types-for 'script'",
    "trusted-types agentify-website default",
  ].join("; ");
}

const PUBLIC = (network) => ["/agent-manifest.json", `/${network}.network.json`, "/links.json", "/agent-mcp.json", "/.well-known/nsdeploy.json", "/.well-known/nsdeploy-agent.json"];
const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

for (const site of sites) {
  const dir = join(root, "sites", site.dir);
  setHocon(join(dir, `${site.network}.hocon`), site.partner, site.partnerLabel);
  const manifestFile = join(dir, "agent-manifest.json");
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  manifest.allowed_peers = [site.partnerOrigin];
  writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
  if (site.dir === "open-roles") {
    writeFileSync(join(dir, "data", "site.json"), JSON.stringify({ ledgerUrl: ledger.href }) + "\n");
  }
  const page = csp(site);
  const vercel = {
    cleanUrls: false,
    headers: [
      ...PUBLIC(site.network).map((source) => ({ source, headers: [{ key: "Access-Control-Allow-Origin", value: "*" }, { key: "Cache-Control", value: "public, max-age=300" }] })),
      { source: "/runtime/sandbox-worker.js", headers: [{ key: "Content-Security-Policy", value: WORKER_CSP }] },
      { source: "/data/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=300" }] },
      { source: "/data/shards/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }] },
      { source: "/data/meta.json", headers: [{ key: "Cache-Control", value: "no-cache" }] },
      { source: "/", headers: [{ key: "Content-Security-Policy", value: page }, { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }, { key: "X-Content-Type-Options", value: "nosniff" }] },
      { source: "/index.html", headers: [{ key: "Content-Security-Policy", value: page }] },
    ],
  };
  writeFileSync(join(dir, "vercel.json"), JSON.stringify(vercel, null, 2) + "\n");
  const lines = [
    ...PUBLIC(site.network).flatMap((p) => [p, "  Access-Control-Allow-Origin: *"]),
    "/runtime/sandbox-worker.js", `  Content-Security-Policy: ${WORKER_CSP}`,
    "/", `  Content-Security-Policy: ${page}`,
    "/index.html", `  Content-Security-Policy: ${page}`,
  ];
  writeFileSync(join(dir, "_headers"), lines.join("\n") + "\n");
  execFileSync("node", [join(SKILL, "scripts", "build_network.mjs"), join(dir, `${site.network}.hocon`), "--manifest", manifestFile], { stdio: ["ignore", "ignore", "inherit"] });
  console.log(`${site.dir}: calls ${site.partner}; headers written`);
}
