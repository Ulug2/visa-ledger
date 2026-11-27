// Registers Sponsor Ledger's operations with the agent runtime. agent-manifest.json loads
// this module through "actions.module"; the names in "actions.agentTools" become
// website_<name> tools. Each action wraps the page's own method, so the assistant and the
// page's controls share one set of rules, and a lookup the assistant makes shows on the page.
import { App } from "./js/app.js";
import { ActionSchemas } from "./js/action-schemas.js";

/**
 * The page's actions: five reads and two reversible writes. Nothing here is irreversible:
 * the comparison list is the visitor's own and they can change it on the page.
 */
class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_ledger_state",
      description: "Read what this page shows now: the data sources with their dates and what each record means, the employer last looked up, the last posting check, the comparison list with its version, and links to the official registers. Call it for questions about the data, its dates or its limits.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    });
    actions.register({
      ...ActionSchemas.lookupEmployer(),
      execute: (args) => App.page.lookupEmployer(args),
    });
    actions.register({
      ...ActionSchemas.checkPosting(),
      execute: (args) => App.page.checkPosting(args),
    });
    actions.register({
      ...ActionSchemas.compareEmployers(),
      execute: (args) => App.page.ledger.compare(args),
    });
    actions.register({
      ...ActionSchemas.getSources(),
      execute: () => App.page.ledger.sources(),
    });
    actions.register({
      name: "add_to_comparison",
      description: "Add employers to the visitor's comparison list on this page, keeping the ones already there (at most 10). Call it only when the visitor asks to save or compare employers. The visitor can remove them on the page. Returns the list with its new version, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["names"],
        properties: {
          names: { type: "array", minItems: 1, maxItems: 10, items: { type: "string", minLength: 2, maxLength: 120 }, description: "Employer names as the visitor wrote them." },
        },
      },
      execute: (args) => App.page.addToComparison(args),
    });
    actions.register({
      name: "remove_from_comparison",
      description: "Remove employers from the visitor's comparison list on this page. An empty names list clears the whole list; do that only when the visitor asks to clear it. Returns the list with its new version.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["names"],
        properties: {
          names: { type: "array", maxItems: 10, items: { type: "string", minLength: 1, maxLength: 120 }, description: "Names exactly as they appear in the comparison list from website_get_ledger_state." },
        },
      },
      execute: (args) => App.page.removeFromComparison(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
