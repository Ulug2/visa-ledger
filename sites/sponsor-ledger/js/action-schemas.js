// The shared reads' names, descriptions and input schemas. The page's actions
// (site-actions.js), the action bridge (bridge/bridge-actions.js) and WebMCP (js/webmcp.js)
// all use these, so every caller sees the same tool.
import { COUNTRIES } from "./evidence.js";

const COUNTRY_CODES = Object.keys(COUNTRIES);

export class ActionSchemas {
  static lookupEmployer() {
    return {
      name: "lookup_employer",
      description: "Look up an employer in the governments' sponsorship records: USCIS H-1B approvals (US), the UK Home Office register of licensed sponsors, Canada's positive LMIA lists and the Dutch IND register of recognised sponsors. Returns, per country, a status (Licensed sponsor, Sponsored recently, Limited record, No record found), what each record says, its source and date, and the registered names matched. When nothing matches it returns suggestions of registered names. Call it for every employer the visitor asks about; never answer from memory.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["name"],
        properties: {
          name: { type: "string", minLength: 2, maxLength: 120, description: "The employer's name, as the visitor wrote it, such as \"Stripe\" or \"Booking.com\"." },
          countries: {
            type: "array",
            items: { type: "string", enum: COUNTRY_CODES },
            maxItems: 4,
            description: "Only these countries: US, UK, CA, NL. Leave out for all four.",
          },
          registeredName: { type: "string", maxLength: 160, description: "One exact registered name from an earlier result's registeredNames or suggestions, to see only that entity." },
        },
      },
    };
  }

  static checkPosting() {
    return {
      name: "check_posting",
      description: "Check a job posting's own words about visa sponsorship and who may apply. Returns a verdict (restricted: only citizens, residents, clearance holders or people who already have the right to work; refuses: will not sponsor; offers: says it sponsors; silent: says nothing) and quotes the exact sentences. Pass the posting text exactly as given, never a summary.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["text"],
        properties: {
          text: { type: "string", minLength: 40, maxLength: 20000, description: "The posting's full text." },
        },
      },
    };
  }

  static compareEmployers() {
    return {
      name: "compare_employers",
      description: "Rank up to 10 employers by their sponsorship record in one country, strongest first, with one line of evidence each. Changes nothing on the page.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["names", "country"],
        properties: {
          names: { type: "array", minItems: 1, maxItems: 10, items: { type: "string", minLength: 2, maxLength: 120 }, description: "Employer names." },
          country: { type: "string", enum: COUNTRY_CODES, description: "US, UK, CA or NL." },
        },
      },
    };
  }

  static getSources() {
    return {
      name: "get_sources",
      description: "Read the ledger's data sources: each government file, its publisher, link, the years or date it covers, how many employers it holds and what a record in it means. Call it when asked how current or reliable the data is.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    };
  }
}
