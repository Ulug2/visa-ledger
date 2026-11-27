// A scripted, OpenAI-compatible model server for end-to-end tests without a real key.
//
//   node tools/fake-llm.mjs [--port 8099] [--log requests.jsonl]
//
// It streams chat completions as OpenAI does and allows browser calls (CORS). The script:
//   - after a tool result, it answers "RESULT <tool>: <first 400 characters of the result>";
//   - a user message with "lookup: <name>" calls website_lookup_employer;
//   - "posting: <text>" calls posting_reader, or website_check_posting inside it;
//   - "search: <words>" calls website_search_roles;
//   - "ask <tool>: <request>" calls that agent or partner tool by name (sponsor_ledger, open_roles);
//   - anything else is answered with "ECHO: <message>".
// Each request's model, tool names and whether it had an Authorization header are logged.
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";

const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const PORT = Number(arg("--port", 8099));
const LOG = arg("--log", "");

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, http-referer, x-title",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

/** The text of a message's content, whatever its shape. */
const text = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => p.text || "").join("") : "");

/** Decide the next step from the conversation. */
function decide(body) {
  const msgs = body.messages || [];
  const tools = (body.tools || []).map((t) => t.function?.name).filter(Boolean);
  const last = msgs[msgs.length - 1] || {};
  if (last.role === "tool") {
    const call = msgs.slice().reverse().find((m) => m.tool_calls)?.tool_calls?.find((c) => c.id === last.tool_call_id);
    return { text: `RESULT ${call?.function?.name || "tool"}: ${text(last.content).slice(0, 400)}` };
  }
  const user = text(msgs.filter((m) => m.role === "user").pop()?.content || "");
  const has = (name) => tools.find((t) => t === name || t.endsWith(name));
  let m;
  if ((m = user.match(/ask (\w+): (.+)/s)) && has(m[1])) {
    return { tool: has(m[1]), args: { request: m[2].trim() } };
  }
  if ((m = user.match(/lookup: ([^\n]+)/)) && has("website_lookup_employer")) {
    return { tool: "website_lookup_employer", args: { name: m[1].trim() } };
  }
  if ((m = user.match(/posting: (.+)/s))) {
    if (has("website_check_posting") && !has("posting_reader")) {
      return { tool: "website_check_posting", args: { text: m[1].trim() } };
    }
    if (has("posting_reader")) {
      return { tool: "posting_reader", args: { request: m[1].trim() } };
    }
  }
  if ((m = user.match(/search: ([^\n]+)/)) && has("website_search_roles")) {
    return { tool: "website_search_roles", args: { query: m[1].trim(), limit: 3 } };
  }
  // Inside posting_reader the request is the posting itself.
  if (has("website_check_posting") && !has("posting_reader") && user.length >= 40) {
    return { tool: "website_check_posting", args: { text: user } };
  }
  return { text: `ECHO: ${user.slice(0, 200)}` };
}

let n = 0;
function stream(res, step, model) {
  res.writeHead(200, { ...cors, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
  const id = `fake-${++n}`;
  const chunk = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
  if (step.tool) {
    chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${n}`, type: "function", function: { name: step.tool, arguments: "" } }] });
    chunk({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify(step.args) } }] });
    chunk({}, "tool_calls");
  } else {
    chunk({ role: "assistant", content: "" });
    for (const piece of step.text.match(/.{1,60}/gs) || [""]) {
      chunk({ content: piece });
    }
    chunk({}, "stop");
  }
  res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`);
  res.end("data: [DONE]\n\n");
}

createServer((req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, cors);
    res.end();
    return;
  }
  if (req.method === "GET" && /\/models$/.test(req.url)) {
    res.writeHead(200, { ...cors, "Content-Type": "application/json" });
    res.end(JSON.stringify({ object: "list", data: [{ id: "fake-model", object: "model" }] }));
    return;
  }
  if (req.method === "POST" && /\/chat\/completions$/.test(req.url)) {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const parsed = JSON.parse(body || "{}");
      const step = decide(parsed);
      if (LOG) {
        appendFileSync(LOG, JSON.stringify({ t: Date.now(), origin: req.headers.origin || "", auth: Boolean(req.headers.authorization), model: parsed.model, tools: (parsed.tools || []).map((t) => t.function?.name), step: step.tool || "text" }) + "\n");
      }
      if (parsed.stream === false) {
        res.writeHead(200, { ...cors, "Content-Type": "application/json" });
        const message = step.tool
          ? { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: step.tool, arguments: JSON.stringify(step.args) } }] }
          : { role: "assistant", content: step.text };
        res.end(JSON.stringify({ id: "fake", object: "chat.completion", model: parsed.model, choices: [{ index: 0, message, finish_reason: step.tool ? "tool_calls" : "stop" }] }));
        return;
      }
      stream(res, step, parsed.model);
    });
    return;
  }
  res.writeHead(404, cors);
  res.end();
}).listen(PORT, "127.0.0.1", () => console.log(`Fake model on http://127.0.0.1:${PORT}/v1`));
