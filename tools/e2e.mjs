// End-to-end check in real Chromium, with the scripted model (tools/fake-llm.mjs), of both
// sites served locally:
//   node tools/fake-llm.mjs --log llm.jsonl &
//   node <skill>/scripts/serve_site.mjs sites/sponsor-ledger --port 8090 --log a.jsonl &
//   node <skill>/scripts/serve_site.mjs sites/open-roles --port 8091 --open-as localhost --log b.jsonl &
//   node tools/e2e.mjs --logs <folder holding llm.jsonl, a.jsonl, b.jsonl>
//
// It checks the spec's MVP interoperability behaviors that a browser can show:
//   1. a lookup runs through a site action and the page shows it;
//   2. the front agent delegates to the second agent (posting_reader), which calls an action;
//   3. a call to the partner site waits for the consent card; nothing reaches the partner first;
//   4. the partner network runs in this browser on the visitor's router, with the partner's
//      shared reads from its action bridge, and the partner never receives the key;
//   5. declining the card contacts nothing;
//   6. the reverse direction: Open Roles asks Sponsor Ledger.
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require(process.env.PLAYWRIGHT_FROM || "playwright"));
}
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const LOGS = arg("--logs", ".");
const LEDGER = arg("--ledger", "http://127.0.0.1:8090/");
const ROLES = arg("--roles", "http://localhost:8091/");
const ROUTER = arg("--router", "http://127.0.0.1:8099/v1");
const KEY = "fake-visitor-key-e2e";

const results = [];
const check = (name, ok, detail = "") => {
  if (ok === "skip") {
    console.log(`SKIP ${name}`);
    return;
  }
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
const readLog = (file) => (existsSync(join(LOGS, file)) ? readFileSync(join(LOGS, file), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

async function setKey(page) {
  await page.waitForSelector("#ns-key", { state: "attached" });
  await page.evaluate(() => document.querySelectorAll("#agent-app details").forEach((d) => (d.open = true)));
  await page.fill("#ns-key", KEY);
  await page.fill("#ns-router", ROUTER);
  await page.fill("#ns-model", "fake-model");
  await page.click("#ns-apply");
  await page.waitForTimeout(800);
}

/** Send a chat message and wait for a new bot reply that matches. */
async function ask(page, message, expect, { consent } = {}) {
  const before = await page.locator("#ns-msgs .ns-msg.bot:not(.ns-consent)").count();
  await page.fill("#ns-input", message);
  await page.click("#ns-send");
  if (consent) {
    const card = page.locator("#ns-msgs .ns-consent-actions").last();
    await card.waitFor({ timeout: 15000 });
    await consent(page);
  }
  const pattern = expect instanceof RegExp ? expect.source : expect.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try {
    await page.waitForFunction(([n, src]) => {
      const bots = [...document.querySelectorAll("#ns-msgs .ns-msg.bot:not(.ns-consent)")];
      const last = bots[bots.length - 1];
      return bots.length > n && last && new RegExp(src, "i").test(last.textContent) && !document.querySelector("#ns-status.busy");
    }, [before, pattern], { timeout: 45000 });
  } catch {
    const all = await page.locator("#ns-msgs .ns-msg").allTextContents();
    return `TIMEOUT; last messages: ${all.slice(-3).join(" | ").slice(0, 600)}`;
  }
  const bots = page.locator("#ns-msgs .ns-msg.bot:not(.ns-consent)");
  return (await bots.last().textContent()) || "";
}

// --prod: run against the hosted sites. Their server logs are not available, so the checks
// that read them are skipped, and Chromium may call the local scripted model from a public page.
const PROD = process.argv.includes("--prod");
const browser = await chromium.launch(PROD ? { args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests"] } : {});
const context = await browser.newContext();
const errors = [];
const cspViolations = [];
if (process.argv.includes("--csp")) {
  // Run the sites with tools/serve.mjs, which sends each site's production headers.
  context.on("console", (m) => /Content Security Policy|Trusted Type/i.test(m.text()) && cspViolations.push(m.text().slice(0, 200)));
}

// ---------- Sponsor Ledger ----------
const ledger = await context.newPage();
ledger.on("pageerror", (e) => errors.push(`ledger: ${e.message}`));
await ledger.goto(LEDGER, { waitUntil: "networkidle" });
await setKey(ledger);
check("assistant connects with a visitor key", /connected/i.test(await ledger.textContent("#assistant-status")) || (await ledger.locator("#ns-input").isEnabled()));

let reply = await ask(ledger, "lookup: Stripe", "RESULT");
check("lookup runs through website_lookup_employer", /RESULT website_lookup_employer/.test(reply) && /"status":"succeeded"/.test(reply) && /"found":true/.test(reply), reply.slice(0, 120));
check("the page shows the assistant's lookup", (await ledger.locator("#lookup-result .stamp").count()) === 4);

reply = await ask(ledger, "posting: Senior engineer. We are unable to sponsor visas for this role. Applicants must be authorized to work in the US.", "RESULT");
check("front agent delegates to posting_reader, which calls check_posting", /RESULT posting_reader/.test(reply) && /RESULT website_check_posting/.test(reply) && /refuses/.test(reply), reply.slice(0, 200));

const partnerBefore = readLog("b.jsonl").length;
reply = await ask(ledger, "ask open_roles: search: engineer", "RESULT", {
  consent: async (page) => {
    const touched = readLog("b.jsonl").length > partnerBefore;
    check("nothing reaches the partner before the visitor answers the card", PROD ? "skip" : !touched);
    const label = await page.locator("#ns-msgs .ns-consent-title").last().textContent();
    check("the consent card names the partner", /Open Roles/.test(label), label.trim());
    await page.locator("#ns-msgs .ns-consent-actions button[data-d=allow]").last().click();
  },
});
check("the partner network runs and answers from its shared search", /RESULT open_roles/.test(reply) && /search_roles|roles|total/.test(reply), reply.slice(0, 200));
const partnerReqs = readLog("b.jsonl").slice(partnerBefore);
check("the partner served its public files and bridge", PROD ? "skip" : partnerReqs.some((r) => r.path === "/agent-manifest.json") && partnerReqs.some((r) => /^\/bridge\//.test(r.path)), `${partnerReqs.length} requests`);
const leaked = partnerReqs.filter((r) => JSON.stringify(r).includes(KEY) || r.authorization || (r.cookies || []).length);
check("the partner never receives the visitor's key, an Authorization header or a cookie", PROD ? "skip" : partnerReqs.length > 0 && leaked.length === 0, `${partnerReqs.length} partner requests checked`);
const llm = readLog("llm.jsonl");
check("every model call went to the visitor's router with the key", llm.length > 0 && llm.every((r) => r.auth), `${llm.length} model calls`);
check("the partner's agent ran on the caller's model", llm.filter((r) => r.tools?.includes("website_search_roles")).every((r) => r.model === "fake-model"));

const declineBefore = readLog("b.jsonl").length;
await ledger.click("#ns-newchat").catch(() => {});
reply = await ask(ledger, "ask open_roles: search: designer", /declin|RESULT|Skipp|ECHO/i, {
  consent: async (page) => page.locator("#ns-msgs .ns-consent-actions button[data-d=decline]").last().click(),
});
await ledger.waitForTimeout(500);
check("declining the card contacts nothing", PROD ? "skip" : readLog("b.jsonl").length === declineBefore && /declined/i.test(reply), reply.slice(0, 160));

// ---------- Open Roles asks Sponsor Ledger ----------
const roles = await context.newPage();
roles.on("pageerror", (e) => errors.push(`roles: ${e.message}`));
await roles.goto(ROLES, { waitUntil: "networkidle" });
await setKey(roles);
reply = await ask(roles, "search: engineer", "RESULT");
check("Open Roles searches through its own action", /RESULT website_search_roles/.test(reply));
reply = await ask(roles, "ask sponsor_ledger: lookup: Monzo", "RESULT", {
  consent: async (page) => page.locator("#ns-msgs .ns-consent-actions button[data-d=allow]").last().click(),
});
check("Open Roles asks Sponsor Ledger, which answers from its shared lookup", /RESULT sponsor_ledger/.test(reply) && /lookup_employer|Licensed|UK/.test(reply), reply.slice(0, 200));

check("no page errors", errors.length === 0, errors.join("; "));
if (process.argv.includes("--csp")) {
  check("no Content-Security-Policy or Trusted Types violations", cspViolations.length === 0, cspViolations.slice(0, 3).join(" | "));
}
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
