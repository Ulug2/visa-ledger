// Screenshots of the hosted sites for the submission.
//   node tools/screenshots.mjs <out folder>   (the consent-card shot needs tools/fake-llm.mjs on :8099)
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require(process.env.PLAYWRIGHT_FROM || "playwright")); }
const OUT = process.argv[2] || "docs/screenshots";
const LEDGER = "https://sponsor-ledger.vercel.app/";
const ROLES = "https://open-roles-board.vercel.app/";
const b = await chromium.launch({ args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests"] });
const shot = async (p, name, opts = {}) => p.screenshot({ path: `${OUT}/${name}.png`, ...opts });

let p = await b.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
await p.goto(`${LEDGER}?employer=Stripe`, { waitUntil: "networkidle" });
await p.waitForSelector(".stamp"); await p.waitForTimeout(900);
await p.evaluate(() => window.scrollTo(0, 0));
await shot(p, "1-ledger-lookup", { fullPage: false, clip: { x: 0, y: 0, width: 1440, height: 1500 } }).catch(() => shot(p, "1-ledger-lookup"));
await p.fill("#posting-text", "Software Engineer, New Grad (New York). You will build payments infrastructure with a small team.\n\nApplicants must be authorized to work in the United States without the need for current or future visa sponsorship. This position may require access to technology controlled under U.S. export laws without sponsorship for an export license.");
await p.click("#posting-form button");
await p.locator("#posting").scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
await p.locator("#posting").screenshot({ path: `${OUT}/2-posting-check.png` });
await p.close();

p = await b.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
await p.goto(ROLES, { waitUntil: "networkidle" });
await p.fill("#f-query", "engineer"); await p.fill("#f-location", "London");
await p.click("#filters button[type=submit]"); await p.waitForTimeout(500);
await shot(p, "3-open-roles");

// The consent card: Open Roles' assistant asks Sponsor Ledger.
await p.evaluate(() => document.querySelectorAll("#agent-app details").forEach((d) => (d.open = true)));
await p.fill("#ns-key", "demo-key"); await p.fill("#ns-router", "http://127.0.0.1:8099/v1"); await p.fill("#ns-model", "fake-model");
await p.click("#ns-apply"); await p.waitForTimeout(800);
await p.fill("#ns-input", "ask sponsor_ledger: lookup: Monzo");
await p.click("#ns-send");
await p.waitForSelector("#ns-msgs .ns-consent-actions");
await p.evaluate(() => document.querySelectorAll("#agent-app details").forEach((d) => (d.open = false)));
await p.locator("#assistant").scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
await p.locator("#agent-app").screenshot({ path: `${OUT}/4-consent-card.png` });
await p.close();

p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true });
await p.goto(`${LEDGER}?employer=Booking.com`, { waitUntil: "networkidle" });
await p.waitForSelector(".stamp"); await p.waitForTimeout(900);
await shot(p, "5-ledger-phone");
await b.close();
console.log("saved to", OUT);
