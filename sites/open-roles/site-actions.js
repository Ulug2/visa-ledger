// Registers Open Roles' operations with the agent runtime. Each action wraps the page's own
// method, so a search the assistant makes shows on the page too.
import { App } from "./js/board.js";
import { ActionSchemas } from "./js/action-schemas.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_board_state",
      description: "Read what the board shows now: how many roles, the date they were read, the filters in use, the visitor's saved roles with their version, the kinds of role and the Sponsor Ledger link.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    });
    actions.register({ ...ActionSchemas.searchRoles(), execute: (args) => App.page.searchRoles(args) });
    actions.register({ ...ActionSchemas.getRole(), execute: (args) => App.page.getRole(args) });
    actions.register({ ...ActionSchemas.listCompanies(), execute: () => App.page.board.companies() });
    actions.register({
      name: "refresh_company",
      description: "Read one company's roles live from its own job board now, instead of the daily snapshot, and show them. Call it when the visitor asks for the latest roles at a company.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["company"],
        properties: { company: { type: "string", minLength: 2, maxLength: 80, description: "A company from list_companies." } },
      },
      execute: (args) => App.page.refreshCompany(args),
    });
    actions.register({
      name: "save_roles",
      description: "Save roles to the visitor's saved list on this page, by ids from search_roles. Call it only when the visitor asks to save roles. The visitor can remove them on the page.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["ids"],
        properties: { ids: { type: "array", minItems: 1, maxItems: 30, items: { type: "string", maxLength: 200 } } },
      },
      execute: (args) => App.page.addToShortlist(args),
    });
    actions.register({
      name: "unsave_roles",
      description: "Remove roles from the visitor's saved list, by id. An empty ids list clears it; do that only when the visitor asks.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["ids"],
        properties: { ids: { type: "array", maxItems: 30, items: { type: "string", maxLength: 200 } } },
      },
      execute: (args) => App.page.removeFromShortlist(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
