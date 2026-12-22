// Sponsor Ledger's tools for the visitor's own browser agent (sites/sponsor-ledger/webmcp.js),
// with stand-ins for the browser's API and the site's real actions, manifest and data.
//   node --test tests/webmcp.test.mjs
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SITE = new URL("../sites/sponsor-ledger/", import.meta.url);
// The site reads its manifest and data with fetch, which cannot read files in Node.
globalThis.fetch = async (url) => {
  try {
    return new Response(readFileSync(fileURLToPath(new URL(url, SITE)), "utf8"));
  } catch {
    return new Response("", { status: 404 });
  }
};
const { SiteWebMCP } = await import(new URL("webmcp.js", SITE).href);
const agentTools = JSON.parse(readFileSync(new URL("agent-manifest.json", SITE), "utf8")).actions.agentTools;

const tools = new Map();
const parse = (result) => JSON.parse(result.content[0].text);
beforeEach(() => {
  tools.clear();
  delete globalThis.toolManager;
  delete globalThis.document;
});

test("webmcp: window.toolManager gets the actions the site's assistant has", async () => {
  globalThis.toolManager = { registerTool: async (tool) => { tools.set(tool.name, tool); } };
  assert.deepEqual((await SiteWebMCP.register()).sort(), [...agentTools].sort());
  assert.deepEqual([...tools.keys()].sort(), [...agentTools].sort());
  const lookup = tools.get("lookup_employer");
  assert.equal(lookup.naturalLanguageProperties.annotations.readOnlyHint, true);
  assert.equal(lookup.naturalLanguageProperties.outputSchema.type, "object");
  assert.equal(tools.get("add_to_comparison").naturalLanguageProperties.annotations.readOnlyHint, undefined);
});

test("webmcp: browsers with only modelContext still get them, and lookups answer from the records", async () => {
  globalThis.document = { modelContext: { registerTool: (tool) => tools.set(tool.name, tool) } };
  await SiteWebMCP.register();
  const [stripe, monzo] = await Promise.all(["Stripe", "Monzo"].map((name) => tools.get("lookup_employer").execute({ name })));
  assert.equal(parse(stripe).found, true);
  assert.equal(parse(monzo).found, true);
});

test("webmcp: bad arguments and cancelled calls run nothing", async () => {
  globalThis.document = { modelContext: { registerTool: (tool) => tools.set(tool.name, tool) } };
  await SiteWebMCP.register();
  const add = tools.get("add_to_comparison");
  for (const result of [await add.execute("Stripe"), await add.execute({ names: ["Stripe"] }, { signal: AbortSignal.abort() })]) {
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /^Nothing ran/);
  }
  assert.deepEqual(parse(await tools.get("get_ledger_state").execute({})).comparison.names, []);
});

test("webmcp: a browser without WebMCP registers nothing", async () => {
  assert.deepEqual(await SiteWebMCP.register(), []);
});
