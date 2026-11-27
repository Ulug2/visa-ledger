// Offers the ledger's reads to the visitor's own browser agent through WebMCP, a draft
// browser API (W3C Community Group; Chrome and Edge origin trials). A page registers
// tools with modelContext.registerTool(), and agents in the browser can call them instead
// of clicking through the page.
//
// It is optional: in browsers without modelContext nothing happens, and the page and its
// own assistant work as before. The same names, descriptions and schemas as the site's
// actions and its action bridge are used (js/action-schemas.js), so every kind of caller
// sees one tool: this site's assistant, another agent site's assistant, and the visitor's
// own browser agent.
//
// Effects map to WebMCP annotations: "read" -> readOnlyHint. The comparison list's writes
// are reversible and stay on this page, so they are offered without a hint.
import { App } from "./app.js";
import { ActionSchemas } from "./action-schemas.js";

/**
 * Registers the ledger's tools with WebMCP when the browser has it.
 */
export class LedgerWebMCP {
  /** The modelContext object: the spec's document.modelContext, or Chrome's navigator one. */
  static context() {
    const g = globalThis;
    return g.document?.modelContext || g.navigator?.modelContext || null;
  }

  /**
   * Wrap a result as WebMCP tool content: one JSON text block.
   *
   * :param value: The operation's result.
   * :return: {content: [{type: "text", text}], isError}.
   */
  static content(value) {
    const isError = value && value.ok === false;
    return { content: [{ type: "text", text: JSON.stringify(value) }], ...(isError && { isError: true }) };
  }

  /**
   * Run one operation for a browser agent, reporting failures as tool errors.
   *
   * :param fn: The operation.
   * :param input: The agent's arguments.
   * :return: The tool content.
   */
  static async call(fn, input) {
    try {
      return LedgerWebMCP.content(await fn(input && typeof input === "object" ? input : {}));
    } catch (error) {
      return LedgerWebMCP.content({ ok: false, reason: `Nothing changed: ${error.message}` });
    }
  }

  /** The tool definitions, from the shared schemas. */
  static tools() {
    const page = App.page;
    const read = (schema, fn) => ({
      name: schema.name,
      description: schema.description,
      inputSchema: schema.inputSchema,
      annotations: { readOnlyHint: true },
      execute: (input) => LedgerWebMCP.call(fn, input),
    });
    return [
      read(ActionSchemas.lookupEmployer(), (a) => page.lookupEmployer(a)),
      read(ActionSchemas.checkPosting(), (a) => page.checkPosting(a)),
      read(ActionSchemas.compareEmployers(), (a) => page.ledger.compare(a)),
      read(ActionSchemas.getSources(), () => page.ledger.sources()),
      {
        name: "add_to_comparison",
        description: "Add employers to the visitor's comparison list on this page (at most 10). The visitor can remove them on the page.",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["names"],
          properties: { names: { type: "array", minItems: 1, maxItems: 10, items: { type: "string", minLength: 2, maxLength: 120 } } },
        },
        execute: (input) => LedgerWebMCP.call((a) => page.addToComparison(a), input),
      },
    ];
  }

  /**
   * Register every tool. Older trial builds take one tool per registerTool call; the
   * draft's provideContext takes them all at once.
   *
   * :return: The names registered, or [] when the browser has no WebMCP.
   */
  static register() {
    const mc = LedgerWebMCP.context();
    if (!mc) {
      return [];
    }
    const tools = LedgerWebMCP.tools();
    try {
      if (typeof mc.registerTool === "function") {
        for (const tool of tools) {
          mc.registerTool(tool);
        }
      } else if (typeof mc.provideContext === "function") {
        mc.provideContext({ tools });
      } else {
        return [];
      }
    } catch (error) {
      console.warn("WebMCP registration failed; the page works without it.", error);
      return [];
    }
    return tools.map((t) => t.name);
  }
}

if (typeof document !== "undefined") {
  const names = LedgerWebMCP.register();
  const note = document.querySelector("#webmcp-status");
  if (note) {
    note.textContent = names.length
      ? `This browser has WebMCP: ${names.length} tools are offered to your browser agent now (${names.join(", ")}).`
      : "In browsers with WebMCP, the same lookups are offered to your own browser agent.";
  }
}
