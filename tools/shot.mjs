// Screenshots of a page at several widths, for design review.
//   node tools/shot.mjs <url> <out-prefix> [--lookup Stripe] [--posting]
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require(process.env.PLAYWRIGHT_FROM || "playwright"));
}
const [url, out] = process.argv.slice(2);
const flag = (n) => process.argv.indexOf(n);
const lookup = flag("--lookup") > 0 ? process.argv[flag("--lookup") + 1] : null;
const browser = await chromium.launch();
const errors = [];
for (const [name, width] of [["wide", 1280], ["phone", 390]]) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.on("console", (m) => m.type() === "error" && errors.push(`${name}: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(url, { waitUntil: "networkidle" });
  if (lookup) {
    await page.fill("#lookup-name", lookup);
    await page.click("#lookup-form button[type=submit]");
    await page.waitForSelector(".stamp, .result-empty", { timeout: 10000 });
    await page.waitForTimeout(700);
  }
  if (flag("--posting") > 0) {
    await page.fill("#posting-text", "Senior engineer, London. You must already have the right to work in the UK. We are unable to sponsor visas for this role. Relocation package available.");
    await page.click("#posting-form button");
    await page.waitForTimeout(200);
  }
  await page.screenshot({ path: `${out}-${name}.png`, fullPage: flag("--full") > 0 });
  await page.close();
}
await browser.close();
console.log(errors.length ? errors.join("\n") : "no console errors");
