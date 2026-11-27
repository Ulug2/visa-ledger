// Unit tests for the code that decides what visitors are told.
//   node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { normCompany, sameEmployer, shardKey } from "../sites/sponsor-ledger/js/names.js";
import { checkPosting } from "../sites/sponsor-ledger/js/posting.js";
import { checkPosting as boardCheck } from "../sites/open-roles/js/posting.js";
import { evidenceFor } from "../sites/sponsor-ledger/js/evidence.js";
import { Ledger } from "../sites/sponsor-ledger/js/ledger.js";
import { Board } from "../sites/open-roles/js/board.js";
import { htmlText, parseBoard, toRole } from "../sites/open-roles/js/boards.js";

const LEDGER_DATA = new URL("../sites/sponsor-ledger/data/", import.meta.url);
const ledger = new Ledger(async (p) => {
  const f = new URL(p, LEDGER_DATA);
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
});

test("names: legal suffixes and punctuation are dropped", () => {
  assert.equal(normCompany("STRIPE, INC."), "stripe");
  assert.equal(normCompany("Amazon.com Services LLC"), "amazon com services");
  assert.equal(normCompany("Booking.com B.V."), "booking com");
  assert.equal(normCompany("Société Générale S.A."), "societe generale");
  assert.equal(normCompany("  "), "");
});

test("names: units of the same employer match, other companies do not", () => {
  assert.ok(sameEmployer("stripe", "stripe"));
  assert.ok(sameEmployer("stripe payments uk", "stripe"));
  assert.ok(sameEmployer("amazon com services", "amazon"));
  assert.ok(!sameEmployer("stripe studios", "stripe"));
  assert.ok(!sameEmployer("stripes", "stripe"));
  assert.ok(!sameEmployer("metal works", "meta"));
  assert.ok(!sameEmployer("a", "a"), "one-letter queries match nothing");
});

test("names: shard keys split large prefixes", () => {
  assert.equal(shardKey("amazon"), "am");
  assert.equal(shardKey("co op", ["co"]), "coo");
  assert.equal(shardKey("x", []), "x_");
});

test("posting: refusals are quoted", () => {
  const r = checkPosting("We build payments. Applicants must be authorized to work in the US without the need for current or future visa sponsorship. Benefits.");
  assert.equal(r.verdict, "refuses");
  assert.match(r.refuses[0], /without the need for current or future visa sponsorship/);
});

test("posting: citizenship, clearance and export control limit who may apply", () => {
  assert.equal(checkPosting("Great team and mission. This position is restricted to US citizens or lawful permanent residents due to legal requirements.").verdict, "restricted");
  assert.equal(checkPosting("You will support federal customers. Active TS/SCI security clearance is required for this position.").verdict, "restricted");
  const ex = checkPosting("Any offer of employment may be conditioned on your authorization to receive technology controlled under these U.S. export laws without sponsorship for an export license.");
  assert.equal(ex.verdict, "restricted");
  assert.equal(ex.refuses.length, 0, "an export license is not a visa");
});

test("posting: offers count only when nothing negates them", () => {
  assert.equal(checkPosting("Join our London office. We can sponsor visas for this role and offer relocation support.").verdict, "offers");
  assert.notEqual(checkPosting("Join our London office. We do not offer visa sponsorship for this role, sorry about that.").verdict, "offers");
  assert.notEqual(checkPosting("You will collaborate with Recruiting to advise on visa sponsorship considerations during hiring.").verdict, "offers");
});

test("posting: an optional clearance is not a restriction", () => {
  assert.equal(checkPosting("Nice to have for this role: an active US security clearance is beneficial but not required for applicants.").verdict, "silent");
});

test("posting: too little text is refused, and both sites share the same rules", () => {
  assert.equal(checkPosting("short").ok, false);
  const t = "We are hiring engineers. Visa sponsorship is not available for this position at this time.";
  assert.deepEqual(checkPosting(t), boardCheck(t));
});

test("evidence: statuses come from the records, strongest first", () => {
  const meta = { sources: [{ id: "uscis-h1b", partial: ["2023"] }, { id: "uk-register", date: "2026-11-26" }] };
  const r = evidenceFor(meta, [["x", { n: "X Ltd", us: { fy: { 2022: [0, 0, 5, 1] } }, uk: [["London", "Skilled Worker", "Worker (A rating)"]] }]]);
  assert.equal(r.countries.US.status, "limited", "only continuing approvals");
  assert.equal(r.countries.UK.status, "licensed");
  assert.equal(r.countries.CA.status, "none");
  assert.equal(r.best, "licensed");
  assert.match(r.countries.US.evidence[0].text, /no new ones/);
});

test("ledger: a known employer is found in four countries with dated sources", { skip: !existsSync(new URL("meta.json", LEDGER_DATA)) }, async () => {
  const r = await ledger.lookup({ name: "Stripe" });
  assert.equal(r.found, true);
  for (const c of ["US", "UK", "CA", "NL"]) {
    assert.notEqual(r.countries[c].status, "none", c);
    assert.ok(r.countries[c].evidence.every((e) => e.url.startsWith("https://") && e.date), c);
  }
});

test("ledger: an unknown employer gets no record and suggestions, never a verdict", async () => {
  const r = await ledger.lookup({ name: "Zzqx Nonexistent Widgets" });
  assert.equal(r.found, false);
  assert.ok(Array.isArray(r.suggestions));
  assert.equal((await ledger.lookup({ name: "a" })).ok, false);
});

test("ledger: compare ranks by status", async () => {
  const r = await ledger.compare({ names: ["Zzqx Nonexistent Widgets", "Stripe"], country: "UK" });
  assert.equal(r.rows[0].name, "Stripe");
  assert.equal(r.rows[1].status, "none");
});

test("boards: Greenhouse HTML escaped twice becomes text", () => {
  assert.equal(htmlText("&lt;p&gt;We sponsor visas &amp;amp; relocation.&lt;/p&gt;"), "We sponsor visas & relocation.");
  const [p] = parseBoard({ name: "Acme", ats: "greenhouse", board: "acme" }, { jobs: [{ id: 1, title: " Engineer ", location: { name: "London" }, absolute_url: "https://x/1", content: "&lt;p&gt;Visa sponsorship is not available for this role at this time.&lt;/p&gt;" }] });
  const role = toRole(p);
  assert.equal(role.title, "Engineer");
  assert.equal(role.visa, "refuses");
  assert.ok(role.kinds.includes("engineering"));
});

test("board: search filters by words, place and visa wording", async () => {
  const roles = {
    builtAt: "2026-11-27T00:00:00Z",
    companies: [{ name: "Acme", ats: "greenhouse", board: "acme", ok: true }],
    roles: [
      { id: "a", company: "Acme", title: "Software Engineer", location: "London", url: "u", postedAt: "2026-11-01", kinds: ["engineering"], visa: "refuses" },
      { id: "b", company: "Acme", title: "Software Engineer II", location: "London", url: "u", postedAt: "2026-11-02", kinds: ["engineering"], visa: "silent" },
      { id: "c", company: "Acme", title: "Designer", location: "Berlin", url: "u", postedAt: "2026-11-03", kinds: ["product-design"], visa: "offers" },
    ],
  };
  const board = new Board(async (name) => (name === "roles.json" ? roles : {}));
  assert.equal((await board.search({ query: "engineer", location: "london" })).total, 2);
  assert.deepEqual((await board.search({ query: "engineer", visa: "not_ruled_out" })).roles.map((r) => r.id), ["b"]);
  assert.deepEqual((await board.search({ visa: "offers" })).roles.map((r) => r.id), ["c"]);
  const missing = await board.search({ companies: ["Globex"] });
  assert.deepEqual(missing.companiesMissing, ["Globex"]);
  assert.equal((await board.role({ id: "zzz" })).ok, false);
});

test("posting: a quote is the whole sentence, and abbreviations do not cut it", () => {
  const r = checkPosting("Great team. This position may require access to technology controlled under U.S. export laws without sponsorship for an export license. Apply now.");
  assert.equal(r.restricts[0], "This position may require access to technology controlled under U.S. export laws without sponsorship for an export license.");
  const q = checkPosting("We hire worldwide. Applicants must be authorized to work in the U.S. without the need for visa sponsorship! Benefits follow.");
  assert.match(q.refuses[0], /^Applicants must be authorized to work in the U\.S\. without the need for visa sponsorship!$/);
});
