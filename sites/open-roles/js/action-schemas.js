// The shared reads' names, descriptions and input schemas, used by the page's actions
// (site-actions.js) and the action bridge (bridge/bridge-actions.js), so both callers see
// the same tool.
import { KIND_LABEL } from "./board.js";

export class ActionSchemas {
  static searchRoles() {
    return {
      name: "search_roles",
      description: "Search the open roles on this board (technology employers, read from their own job boards). Filter by words in the title, companies, kinds of role, place, and what the posting says about visas: \"any\", \"not_ruled_out\" (hides roles whose posting refuses sponsorship or limits who may apply) or \"offers\" (posting says it sponsors). Returns the newest matches with ids, titles, places, dates, visa wording and links, plus the total, and companiesMissing for companies this board does not cover. Never invent roles.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string", maxLength: 120, description: "Words that must all appear in the title or company, such as \"software engineer\"." },
          companies: { type: "array", maxItems: 10, items: { type: "string", maxLength: 80 }, description: "Company names." },
          kinds: { type: "array", items: { type: "string", enum: Object.keys(KIND_LABEL) }, description: "intern, new-grad, engineering, data, product-design." },
          location: { type: "string", maxLength: 80, description: "A place in the role's location, such as \"London\" or \"Remote\"." },
          visa: { type: "string", enum: ["any", "not_ruled_out", "offers"], description: "Default any." },
          limit: { type: "integer", minimum: 1, maximum: 50, description: "How many to return, default 20." },
        },
      },
    };
  }

  static getRole() {
    return {
      name: "get_role",
      description: "Read one role by its id from search_roles: its title, company, place, date, kinds, what its posting says about visas with the exact sentence, the link to the posting on the employer's site, and the link to the employer's record on Sponsor Ledger.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: { id: { type: "string", maxLength: 200, description: "A role id from search_roles." } },
      },
    };
  }

  static listCompanies() {
    return {
      name: "list_companies",
      description: "List the companies this board covers, with how many open roles each has now and the date the roles were read.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    };
  }
}
