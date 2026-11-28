// Builds Sponsor Ledger's static data from the governments' own files.
//
//   node data-build/build.mjs [--raw raw] [--out sites/sponsor-ledger/data]
//
// Inputs (in --raw, downloaded by data-build/fetch.mjs or by hand):
//   uscis-<FY>.csv             USCIS H-1B Employer Data Hub, one file per fiscal year
//   uk-register-<date>.csv     UK Home Office register of licensed sponsors (workers)
//   ind-register-<date>.html   Netherlands IND public register, regular labour and highly skilled migrants
//   lmia/<year>q<n>.xlsx       Canada ESDC positive LMIA employers, one file per quarter
//   lca/<FY>*.xlsx|csv         US DOL OFLC LCA disclosure data (optional)
//
// Output: <out>/meta.json (sources, dates, counts) and <out>/shards/<key>.json, one file
// per first two letters of the normalized employer name (three for large ones).
import { readFileSync, readdirSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { gzipSync, gunzipSync } from "node:zlib";
import { normCompany, shardKey } from "../sites/sponsor-ledger/js/names.js";

const require = createRequire(import.meta.url);
const XLSX = require("xlsx");
const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const RAW = resolve(arg("--raw", join(here, "..", "raw")));
const OUT = resolve(arg("--out", join(here, "..", "sites", "sponsor-ledger", "data")));
const SPLIT_BYTES = 300_000;

/** Parse CSV text into rows (quotes and commas inside quotes handled). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") {
        i++;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const num = (v) => Number(String(v ?? "").replace(/[, ]/g, "")) || 0;
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
/** Title Case for names the registers write in capitals. */
const titleCase = (s) => (s === s.toUpperCase() ? s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()) : s);

/** Count a value in a {value: count} map. */
const bump = (map, k, by = 1) => {
  if (k) {
    map[k] = (map[k] || 0) + by;
  }
};
/** The top n entries of a {value: count} map, as [value, count] pairs. */
const top = (map, n) => Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, n);

const employers = new Map();
/** The record for a normalized name, created on first use. */
function employer(rawName) {
  const key = normCompany(rawName);
  if (!key || key.length < 2) {
    return null;
  }
  let e = employers.get(key);
  if (!e) {
    e = { k: key, names: {} };
    employers.set(key, e);
  }
  bump(e.names, clean(rawName));
  return e;
}

const sources = [];

// ---------- US: USCIS H-1B Employer Data Hub ----------
function buildUscis() {
  const files = readdirSync(RAW).filter((f) => /^uscis-\d{4}\.csv$/.test(f)).sort().reverse();
  const years = [];
  let rows = 0;
  const seen = new Set();
  for (const f of files) {
    const fy = f.match(/(\d{4})/)[1];
    const [head, ...data] = parseCsv(readFileSync(join(RAW, f), "utf8"));
    const col = (re) => head.findIndex((h) => re.test(h));
    const c = {
      emp: col(/^employer$/i), ia: col(/initial approval/i), id: col(/initial denial/i),
      ca: col(/continuing approval/i), cd: col(/continuing denial/i), st: col(/^state$/i), city: col(/^city$/i),
    };
    if (c.emp < 0 || c.ia < 0 || c.ca < 0) {
      throw new Error(`${f}: the USCIS columns changed (no Employer / Initial Approval / Continuing Approval).`);
    }
    years.push(fy);
    for (const r of data) {
      const e = employer(r[c.emp]);
      if (!e) {
        continue;
      }
      rows++;
      seen.add(e.k);
      e.us ??= { fy: {}, st: {}, city: {} };
      const y = (e.us.fy[fy] ??= [0, 0, 0, 0]);
      y[0] += num(r[c.ia]);
      y[1] += num(r[c.id]);
      y[2] += num(r[c.ca]);
      y[3] += num(r[c.cd]);
      const approvals = num(r[c.ia]) + num(r[c.ca]);
      bump(e.us.st, clean(r[c.st]), approvals || 1);
      bump(e.us.city, titleCase(clean(r[c.city])), approvals || 1);
    }
  }
  // A year whose approvals are under half of the year before is a partial file (USCIS's
  // FY2023 export holds only part of the year).
  const totals = {};
  for (const e of employers.values()) {
    for (const [fy, v] of Object.entries(e.us?.fy || {})) {
      totals[fy] = (totals[fy] || 0) + v[0] + v[2];
    }
  }
  const partial = years.filter((fy) => totals[fy - 1] && totals[fy] < totals[fy - 1] / 2);
  if (years.length) {
    sources.push({
      partial,
      totals,
      id: "uscis-h1b",
      country: "US",
      name: "H-1B Employer Data Hub",
      publisher: "U.S. Citizenship and Immigration Services (USCIS)",
      url: "https://www.uscis.gov/tools/reports-and-studies/h-1b-employer-data-hub",
      coverage: `Fiscal years ${years.slice().reverse().map((y) => (partial.includes(y) ? `${y} (partial year, as published)` : y)).join(", ")}`,
      years,
      rows,
      employers: seen.size,
      means: "USCIS approved (or denied) H-1B petitions this employer filed. Initial = new H-1B employment, usually a new hire; continuing = extensions, amendments and transfers.",
    });
  }
}

// ---------- UK: Home Office register of licensed sponsors ----------
function buildUk() {
  const f = readdirSync(RAW).filter((x) => /^uk-register-.*\.csv$/.test(x)).sort().pop();
  if (!f) {
    return;
  }
  const date = f.match(/(\d{4}-\d{2}-\d{2})/)?.[1];
  const [head, ...data] = parseCsv(readFileSync(join(RAW, f), "utf8"));
  const col = (re) => head.findIndex((h) => re.test(h.trim()));
  const c = { name: col(/organisation name/i), town: col(/town/i), rating: col(/type.*rating/i), route: col(/^route$/i) };
  if (c.name < 0 || c.route < 0) {
    throw new Error(`${f}: the UK register's columns changed (no Organisation Name / Route).`);
  }
  let rows = 0;
  const seen = new Set();
  let skilled = 0;
  for (const r of data) {
    const e = employer(r[c.name]);
    if (!e) {
      continue;
    }
    rows++;
    if (!seen.has(e.k) && /skilled worker/i.test(r[c.route] || "")) {
      skilled++;
    }
    seen.add(e.k);
    e.uk ??= [];
    const entry = [clean(r[c.town]), clean(r[c.route]), clean(r[c.rating])];
    if (e.uk.length < 12 && !e.uk.some((x) => x.join("|") === entry.join("|"))) {
      e.uk.push(entry);
    }
  }
  sources.push({
    id: "uk-register",
    country: "UK",
    name: "Register of licensed sponsors: workers",
    publisher: "UK Home Office",
    url: "https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers",
    coverage: `Register published ${date}`,
    date,
    rows,
    employers: seen.size,
    skilledWorkerEmployers: skilled,
    means: "The employer holds a Home Office licence to sponsor workers on the routes listed. A licence does not mean every role qualifies: the role must meet the route's salary and skill rules.",
  });
}

// ---------- Netherlands: IND public register of recognised sponsors ----------
function buildIndRegister() {
  const f = readdirSync(RAW).filter((x) => /^ind-register-.*\.html$/.test(x)).sort().pop();
  if (!f) {
    return;
  }
  const date = f.match(/(\d{4}-\d{2}-\d{2})/)?.[1];
  const html = readFileSync(join(RAW, f), "utf8");
  const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
  const re = /<th scope="row">([^<]*)<\/th>\s*<td>([^<]*)<\/td>/g;
  let m;
  let rows = 0;
  const seen = new Set();
  while ((m = re.exec(html))) {
    const name = clean(decode(m[1]));
    const e = employer(name);
    if (!e) {
      continue;
    }
    rows++;
    seen.add(e.k);
    e.nl ??= [];
    if (e.nl.length < 6) {
      e.nl.push([name, clean(m[2])]);
    }
  }
  if (!rows) {
    throw new Error(`${f}: found no register rows; the IND page layout changed.`);
  }
  sources.push({
    id: "ind",
    country: "NL",
    name: "Public register of recognised sponsors: regular labour and highly skilled migrants",
    publisher: "Immigration and Naturalisation Service (IND), Netherlands",
    url: "https://ind.nl/en/public-register-recognised-sponsors/public-register-regular-labour-and-highly-skilled-migrants",
    coverage: `Register updated ${date}`,
    date,
    rows,
    employers: seen.size,
    means: "The IND recognises the employer as a sponsor, which it must be to hire a highly skilled migrant. The role must still meet the salary criterion.",
  });
}

// ---------- Canada: ESDC positive LMIA employers ----------
function buildLmia() {
  const dir = join(RAW, "lmia");
  if (!existsSync(dir)) {
    return;
  }
  const files = readdirSync(dir).filter((x) => /^\d{4}q\d\.xlsx$/.test(x)).sort();
  let rows = 0;
  const seen = new Set();
  for (const f of files) {
    const quarter = f.replace(".xlsx", "").toUpperCase().replace("Q", " Q");
    const wb = XLSX.readFile(join(dir, f));
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const all = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
    const h = all.findIndex((r) => r.some((x) => /^employer$/i.test(String(x).trim())));
    if (h < 0) {
      throw new Error(`${f}: no Employer column in the LMIA file.`);
    }
    const head = all[h].map((x) => String(x).trim());
    const col = (re) => head.findIndex((x) => re.test(x));
    const c = { prov: col(/province/i), stream: col(/program stream/i), emp: col(/^employer$/i), occ: col(/occupation/i), lmias: col(/approved lmias/i), pos: col(/approved positions/i) };
    for (const r of all.slice(h + 1)) {
      if (!r[c.emp] || !num(r[c.pos]) && !num(r[c.lmias])) {
        continue;
      }
      const e = employer(r[c.emp]);
      if (!e) {
        continue;
      }
      rows++;
      seen.add(e.k);
      e.ca ??= { q: {}, stream: {}, occ: {}, prov: {} };
      const q = (e.ca.q[quarter] ??= [0, 0]);
      q[0] += num(r[c.lmias]);
      q[1] += num(r[c.pos]);
      bump(e.ca.stream, clean(r[c.stream]), num(r[c.pos]));
      bump(e.ca.occ, clean(r[c.occ]), num(r[c.pos]));
      bump(e.ca.prov, clean(r[c.prov]), num(r[c.pos]));
    }
  }
  if (files.length) {
    const quarters = files.map((f) => f.replace(".xlsx", "").toUpperCase().replace("Q", " Q"));
    sources.push({
      id: "lmia",
      country: "CA",
      name: "Employers who were issued a positive Labour Market Impact Assessment (LMIA)",
      publisher: "Employment and Social Development Canada (ESDC)",
      url: "https://open.canada.ca/data/en/dataset/90fed587-1364-4f33-a9ee-208181dc0b97",
      coverage: `Quarters ${quarters[0]} to ${quarters[quarters.length - 1]}`,
      quarters,
      rows,
      employers: seen.size,
      means: "ESDC approved this employer to hire temporary foreign workers for the positions counted. Many skilled hires use LMIA-exempt routes instead, so no record here does not mean no sponsorship.",
    });
  }
}

// ---------- US: DOL OFLC LCA disclosure data (optional) ----------
// DOL refuses scripted downloads, so the spreadsheets exist only where someone downloaded
// them. Each build that reads them saves a compact per-employer summary in
// data-build/cache/lca.json.gz (committed), and a build without them (the weekly
// GitHub Action) reuses that summary instead of dropping the data.
const LCA_CACHE = join(here, "cache", "lca.json.gz");

/** Read the LCA spreadsheets into {source, employers: {rawName: summary}}. */
function readLcaFiles(dir, files) {
  const years = new Set();
  const periods = {};
  let rows = 0;
  const agg = new Map();
  const perYear = { Year: 1, Month: 12, "Bi-Weekly": 26, Week: 52, Hour: 2080 };
  for (const f of files) {
    const fy = f.match(/FY ?(\d{4})/i)?.[1];
    if (!fy) {
      throw new Error(`${f}: name the file with its fiscal year, such as LCA_Disclosure_Data_FY2025_Q4.xlsx.`);
    }
    years.add(fy);
    const quarter = f.match(/_Q(\d)/i)?.[1];
    const period = (periods[fy] ??= { quarters: [], from: "", to: "" });
    if (quarter && !period.quarters.includes(`Q${quarter}`)) {
      period.quarters.push(`Q${quarter}`);
      period.quarters.sort();
    }
    console.log(`Reading ${f} (a large file takes a minute or two)…`);
    const wb = XLSX.readFile(join(dir, f), { dense: true });
    const all = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", raw: false });
    const head = all[0].map((x) => String(x).trim().toUpperCase());
    const col = (n) => head.indexOf(n);
    const c = { status: col("CASE_STATUS"), decided: col("DECISION_DATE"), visa: col("VISA_CLASS"), emp: col("EMPLOYER_NAME"), soc: col("SOC_TITLE"), wage: col("WAGE_RATE_OF_PAY_FROM"), unit: col("WAGE_UNIT_OF_PAY"), st: col("WORKSITE_STATE") };
    if (c.status < 0 || c.emp < 0) {
      throw new Error(`${f}: no CASE_STATUS / EMPLOYER_NAME column.`);
    }
    for (let i = 1; i < all.length; i++) {
      const r = all[i];
      const name = clean(r[c.emp]);
      const key = normCompany(name);
      if (!key || key.length < 2) {
        continue;
      }
      rows++;
      const decided = c.decided >= 0 ? new Date(r[c.decided]) : null;
      if (decided && !isNaN(decided)) {
        const day = decided.toISOString().slice(0, 10);
        if (!period.from || day < period.from) {
          period.from = day;
        }
        if (!period.to || day > period.to) {
          period.to = day;
        }
      }
      let a = agg.get(key);
      if (!a) {
        a = { names: {}, fy: {}, soc: {}, st: {}, visa: {}, wages: [] };
        agg.set(key, a);
      }
      bump(a.names, name);
      const y = (a.fy[fy] ??= [0, 0]);
      const certified = /^certified$/i.test(clean(r[c.status]));
      y[certified ? 0 : 1] += 1;
      if (!certified) {
        continue;
      }
      bump(a.soc, titleCase(clean(r[c.soc])));
      bump(a.st, clean(r[c.st]));
      bump(a.visa, clean(r[c.visa]));
      const wage = num(r[c.wage]) * (perYear[clean(r[c.unit])] || 0);
      if (wage > 10000 && wage < 2_000_000 && a.wages.length < 400) {
        a.wages.push(Math.round(wage));
      }
    }
    all.length = 0;
  }
  const employersOut = {};
  for (const [key, a] of agg) {
    const w = a.wages.sort((x, y) => x - y);
    employersOut[key] = {
      names: top(a.names, 3),
      lca: {
        fy: a.fy,
        soc: top(a.soc, 5),
        st: top(a.st, 3).map((x) => x[0]),
        visa: top(a.visa, 3),
        ...(w.length >= 3 && { wage: w[Math.floor(w.length / 2)] }),
      },
    };
  }
  const ys = [...years].sort().reverse();
  // A year with fewer than four quarters is labelled with its quarters and dates.
  const label = (fy) => {
    const pd = periods[fy];
    const part = pd && pd.quarters.length && pd.quarters.length < 4;
    return part ? `FY${fy} ${pd.quarters.join(", ")} (decisions ${pd.from} to ${pd.to})` : `FY${fy}`;
  };
  return {
    source: {
      id: "dol-lca",
      country: "US",
      name: "LCA Programs (H-1B, H-1B1, E-3) disclosure data",
      publisher: "U.S. Department of Labor, Office of Foreign Labor Certification (OFLC)",
      url: "https://www.dol.gov/agencies/eta/foreign-labor/performance",
      coverage: ys.slice().reverse().map(label).join("; "),
      years: ys,
      labels: Object.fromEntries(ys.map((fy) => [fy, label(fy)])),
      rows,
      employers: agg.size,
      means: "The employer filed a Labor Condition Application, the first step of an H-1B, H-1B1 or E-3 petition, and DOL certified it. It shows the employer sponsors for that kind of job, not that a visa was approved.",
    },
    employers: employersOut,
  };
}

function buildLca() {
  const dir = join(RAW, "lca");
  const files = existsSync(dir) ? readdirSync(dir).filter((x) => /\.(xlsx|csv)$/i.test(x)).sort() : [];
  let data;
  if (files.length) {
    data = readLcaFiles(dir, files);
    mkdirSync(dirname(LCA_CACHE), { recursive: true });
    writeFileSync(LCA_CACHE, gzipSync(JSON.stringify(data), { level: 9 }));
  } else if (existsSync(LCA_CACHE)) {
    console.log("LCA: no spreadsheets in raw/lca, using data-build/cache/lca.json.gz");
    data = JSON.parse(gunzipSync(readFileSync(LCA_CACHE)).toString("utf8"));
  } else {
    return;
  }
  for (const [key, rec] of Object.entries(data.employers)) {
    let e = employers.get(key);
    if (!e) {
      e = { k: key, names: {} };
      employers.set(key, e);
    }
    for (const [n, count] of rec.names) {
      bump(e.names, n, count);
    }
    e.lcaFinal = rec.lca;
  }
  sources.push(data.source);
}

/** The compact record a shard stores for one employer. */
function compact(e) {
  const display = Object.entries(e.names).sort((a, b) => {
    // Prefer a name not written in capitals, then the most common one.
    const caps = (s) => (s === s.toUpperCase() ? 1 : 0);
    return caps(a[0]) - caps(b[0]) || b[1] - a[1];
  })[0][0];
  const out = { n: titleCase(display) };
  if (e.us) {
    out.us = { fy: e.us.fy, st: top(e.us.st, 3).map((x) => x[0]), city: top(e.us.city, 1)[0]?.[0] };
  }
  if (e.lcaFinal) {
    out.lca = e.lcaFinal;
  }
  if (e.uk) {
    out.uk = e.uk;
  }
  if (e.nl) {
    out.nl = e.nl;
  }
  if (e.ca) {
    out.ca = { q: e.ca.q, stream: top(e.ca.stream, 4), occ: top(e.ca.occ, 5), prov: top(e.ca.prov, 3).map((x) => x[0]) };
  }
  return out;
}

function writeShards() {
  rmSync(join(OUT, "shards"), { recursive: true, force: true });
  mkdirSync(join(OUT, "shards"), { recursive: true });
  const byTwo = new Map();
  for (const e of employers.values()) {
    const k = shardKey(e.k);
    if (!byTwo.has(k)) {
      byTwo.set(k, []);
    }
    byTwo.get(k).push(e);
  }
  const split = [];
  let files = 0;
  let bytes = 0;
  const write = (key, list) => {
    const body = { v: 1, key, e: Object.fromEntries(list.map((e) => [e.k, compact(e)])) };
    const text = JSON.stringify(body);
    writeFileSync(join(OUT, "shards", `${key}.json`), text);
    files++;
    bytes += text.length;
    return text.length;
  };
  for (const [two, list] of [...byTwo].sort()) {
    const size = JSON.stringify(list.map(compact)).length;
    if (size <= SPLIT_BYTES) {
      write(two, list);
      continue;
    }
    split.push(two);
    const byThree = new Map();
    for (const e of list) {
      const k = shardKey(e.k, [two]);
      if (!byThree.has(k)) {
        byThree.set(k, []);
      }
      byThree.get(k).push(e);
    }
    for (const [three, sub] of byThree) {
      write(three, sub);
    }
  }
  return { split, files, bytes };
}

buildUscis();
buildLca();
buildUk();
buildIndRegister();
buildLmia();
const shards = writeShards();
const meta = {
  v: 1,
  builtAt: new Date().toISOString(),
  employers: employers.size,
  sources,
  split: shards.split,
  shards: { files: shards.files, bytes: shards.bytes },
  disclaimer: "Public records from government registers, matched by employer name. A record shows what an employer did or holds, not what it will do for you. Not legal advice.",
};
writeFileSync(join(OUT, "meta.json"), JSON.stringify(meta, null, 2));
console.log(`Employers: ${employers.size}`);
for (const s of sources) {
  console.log(`  ${s.id}: ${s.employers} employers from ${s.rows} rows (${s.coverage})`);
}
console.log(`Shards: ${shards.files} files, ${(shards.bytes / 1e6).toFixed(1)} MB, split: ${shards.split.join(" ") || "none"}`);
