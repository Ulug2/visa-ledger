// Snapshots the Open Roles job board: reads every company board in
// sites/open-roles/data/companies.json through its public API and writes
// sites/open-roles/data/roles.json (each role's title, place, link, date and what its
// posting says about visa sponsorship; never the full text).
//
//   node data-build/roles.mjs
//
// Run it daily (see .github/workflows/refresh.yml). The page also refreshes one company
// live from its board.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { boardApi, parseBoard, toRole } from "../sites/open-roles/js/boards.js";

const here = dirname(fileURLToPath(import.meta.url));
const DATA = join(here, "..", "sites", "open-roles", "data");
const companies = JSON.parse(readFileSync(join(DATA, "companies.json"), "utf8"));

async function fetchBoard(c) {
  const res = await fetch(boardApi(c), { signal: AbortSignal.timeout(30000), headers: { "User-Agent": "OpenRolesSnapshot/1.0" } });
  if (!res.ok) {
    throw new Error(`${c.ats} answered ${res.status}`);
  }
  return parseBoard(c, await res.json());
}

const roles = [];
const status = [];
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < companies.length) {
    const c = companies[next++];
    try {
      const postings = await fetchBoard(c);
      roles.push(...postings.map(toRole));
      status.push({ name: c.name, ats: c.ats, board: c.board, roles: postings.length, ok: true });
    } catch (error) {
      status.push({ name: c.name, ats: c.ats, board: c.board, roles: 0, ok: false, error: error.message });
    }
  }
}));
roles.sort((a, b) => (b.postedAt || "").localeCompare(a.postedAt || ""));
status.sort((a, b) => a.name.localeCompare(b.name));
const out = { v: 1, builtAt: new Date().toISOString(), companies: status, roles };
writeFileSync(join(DATA, "roles.json"), JSON.stringify(out));
const failed = status.filter((s) => !s.ok);
const by = (v) => roles.filter((r) => r.visa === v).length;
console.log(`Roles: ${roles.length} from ${status.length - failed.length} boards; restricted ${by("restricted")}, refuses ${by("refuses")}, offers ${by("offers")}, silent ${by("silent")}`);
for (const f of failed) {
  console.log(`  failed: ${f.name} (${f.ats}/${f.board}): ${f.error}`);
}
console.log(`Size: ${(JSON.stringify(out).length / 1e6).toFixed(2)} MB`);
