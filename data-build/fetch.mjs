// Downloads the newest government files into raw/ for build.mjs.
//
//   node data-build/fetch.mjs [--raw raw]
//
// USCIS H-1B Employer Data Hub (yearly CSVs), the UK register (found through GOV.UK's content
// API), the Dutch IND register page, and Canada's last four quarters of positive LMIA
// employers (found through open.canada.ca's API). DOL's LCA files refuse scripted downloads:
// download them in a browser into raw/lca/ (see README).
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const RAW = resolve(process.argv.includes("--raw") ? process.argv[process.argv.indexOf("--raw") + 1] : join(here, "..", "raw"));
const UA = "Mozilla/5.0 (compatible; SponsorLedgerDataBuild/1.0; open data refresh)";
mkdirSync(join(RAW, "lmia"), { recursive: true });

async function get(url, as = "text") {
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(120000) });
  if (!res.ok) {
    throw new Error(`${url} answered ${res.status}`);
  }
  return as === "bytes" ? Buffer.from(await res.arrayBuffer()) : as === "json" ? res.json() : res.text();
}

async function step(name, fn) {
  try {
    console.log(`${name}: ${await fn()}`);
  } catch (error) {
    console.log(`${name}: FAILED, keeping the old file (${error.message})`);
    process.exitCode = 1;
  }
}

await step("USCIS H-1B", async () => {
  const got = [];
  for (const fy of [2021, 2022, 2023, 2024, 2025, 2026]) {
    const url = `https://www.uscis.gov/sites/default/files/document/data/h1b_datahubexport-${fy}.csv`;
    try {
      writeFileSync(join(RAW, `uscis-${fy}.csv`), await get(url));
      got.push(fy);
    } catch {
      // USCIS has not published that year's file.
    }
  }
  if (!got.length) {
    throw new Error("no yearly file could be read");
  }
  return `fiscal years ${got.join(", ")}`;
});

await step("UK register", async () => {
  const meta = await get("https://www.gov.uk/api/content/government/publications/register-of-licensed-sponsors-workers", "json");
  const att = (meta.details?.attachments || []).find((a) => /\.csv$/i.test(a.url || "") && /worker/i.test(`${a.title} ${a.url}`));
  if (!att) {
    throw new Error("GOV.UK lists no CSV attachment");
  }
  const date = att.url.match(/(\d{4}-\d{2}-\d{2})/)?.[1] || String(meta.public_updated_at).slice(0, 10);
  writeFileSync(join(RAW, `uk-register-${date}.csv`), await get(att.url));
  return `register of ${date}`;
});

await step("IND register", async () => {
  const html = await get("https://ind.nl/en/public-register-recognised-sponsors/public-register-regular-labour-and-highly-skilled-migrants");
  const m = html.match(/last updated on (\d{1,2}) (\w+) (\d{4})/i);
  const date = m ? new Date(`${m[1]} ${m[2]} ${m[3]} UTC`).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
  writeFileSync(join(RAW, `ind-register-${date}.html`), html);
  return `updated ${date}`;
});

await step("Canada LMIA", async () => {
  const pkg = await get("https://open.canada.ca/data/api/action/package_show?id=90fed587-1364-4f33-a9ee-208181dc0b97", "json");
  const english = pkg.result.resources
    .filter((r) => /_pos_en\.xlsx$/i.test(r.url))
    .map((r) => ({ url: r.url, q: r.url.match(/(\d{4})q(\d)/i) }))
    .filter((r) => r.q)
    .sort((a, b) => `${a.q[1]}${a.q[2]}`.localeCompare(`${b.q[1]}${b.q[2]}`))
    .slice(-4);
  for (const r of english) {
    const file = join(RAW, "lmia", `${r.q[1]}q${r.q[2]}.xlsx`);
    if (!existsSync(file)) {
      writeFileSync(file, await get(r.url, "bytes"));
    }
  }
  return `quarters ${english.map((r) => `${r.q[1]} Q${r.q[2]}`).join(", ")}`;
});
