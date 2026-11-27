// Open Roles: the job board's page. Search, role details, live refresh from a company's own
// board, and the visitor's shortlist. The page's controls and the assistant's website_*
// tools call the same BoardPage methods.
import { boardApi, parseBoard, toRole, LIVE_ATS } from "./boards.js";

const DATA = new URL("../data/", import.meta.url);
const SHORTLIST_KEY = "open-roles:shortlist";
const MAX_SHORTLIST = 30;
export const VISA_LABEL = {
  offers: "Posting offers sponsorship",
  refuses: "Posting refuses sponsorship",
  restricted: "Limits who can apply",
  silent: "No visa wording",
  unknown: "Text not read",
};
export const KIND_LABEL = { intern: "Internship", "new-grad": "New grad and early career", engineering: "Engineering", data: "Data, ML and research", "product-design": "Product and design" };

/** The Sponsor Ledger's address for deep links; set per deployment in data/site.json. */
let LEDGER_URL = "http://127.0.0.1:8090/";

/**
 * The board's data and operations, with no DOM, so the actions, the bridge and tests can use it.
 */
export class Board {
  /**
   * :param load: Optional loader for a data file name, returning parsed JSON.
   * :param fetchJson: Optional fetch for a live board API URL.
   */
  constructor(load, fetchJson) {
    this.load = load || (async (name) => {
      const res = await fetch(new URL(name, DATA), { signal: AbortSignal.timeout(20000) });
      if (!res.ok) {
        throw new Error(`The board's data file ${name} answered ${res.status}.`);
      }
      return res.json();
    });
    this.fetchJson = fetchJson || (async (url) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000), credentials: "omit" });
      if (!res.ok) {
        throw new Error(`The company's board answered ${res.status}.`);
      }
      return res.json();
    });
    this.dataPromise = null;
    this.live = new Map();
  }

  /** The snapshot, loaded once: {builtAt, companies, roles}. */
  data() {
    this.dataPromise ??= Promise.all([this.load("roles.json"), this.load("site.json").catch(() => ({}))]).then(([roles, site]) => {
      if (site?.ledgerUrl) {
        LEDGER_URL = site.ledgerUrl;
      }
      return roles;
    });
    return this.dataPromise;
  }

  /** Every role: the snapshot, with any live-refreshed company replacing its snapshot rows. */
  async roles() {
    const d = await this.data();
    if (!this.live.size) {
      return d.roles;
    }
    return [...d.roles.filter((r) => !this.live.has(r.company)), ...[...this.live.values()].flatMap((x) => x.roles)];
  }

  /** The Sponsor Ledger page for an employer. */
  static ledgerLink(company) {
    const u = new URL(LEDGER_URL);
    u.searchParams.set("employer", company);
    return u.href;
  }

  /**
   * Find the company the visitor means among the board's companies.
   *
   * :param name: A company name as written.
   * :return: The company entry, or null.
   */
  async company(name) {
    const d = await this.data();
    const q = String(name || "").trim().toLowerCase();
    return d.companies.find((c) => c.name.toLowerCase() === q) || d.companies.find((c) => c.name.toLowerCase().startsWith(q) && q.length >= 3) || null;
  }

  /**
   * Search the roles.
   *
   * :param args: {query, companies, kinds, location, visa, limit}. visa is "any",
   *   "not_ruled_out" (hides roles that refuse or limit who may apply) or "offers".
   * :return: {ok, total, shown, roles, companiesMissing, dataDate}.
   */
  async search(args = {}) {
    const d = await this.data();
    const all = await this.roles();
    const words = String(args.query || "").toLowerCase().split(/\s+/).filter(Boolean);
    const companies = (args.companies || []).map((c) => String(c).toLowerCase().trim()).filter(Boolean);
    const known = new Set(d.companies.map((c) => c.name.toLowerCase()));
    const missing = (args.companies || []).filter((c) => !known.has(String(c).toLowerCase().trim()) && ![...known].some((k) => k.startsWith(String(c).toLowerCase().trim()) && String(c).trim().length >= 3));
    const place = String(args.location || "").toLowerCase().trim();
    const kinds = args.kinds || [];
    const visa = args.visa || "any";
    const hits = all.filter((r) => {
      const hay = `${r.title} ${r.company}`.toLowerCase();
      return words.every((w) => hay.includes(w))
        && (!companies.length || companies.some((c) => r.company.toLowerCase() === c || (c.length >= 3 && r.company.toLowerCase().startsWith(c))))
        && (!place || r.location.toLowerCase().includes(place))
        && (!kinds.length || kinds.some((k) => r.kinds.includes(k)))
        && (visa === "any" || (visa === "offers" ? r.visa === "offers" : !["refuses", "restricted"].includes(r.visa)));
    });
    const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);
    return {
      ok: true,
      total: hits.length,
      shown: Math.min(limit, hits.length),
      roles: hits.slice(0, limit).map((r) => ({ id: r.id, company: r.company, title: r.title, location: r.location, postedAt: r.postedAt, visa: r.visa, visaLabel: VISA_LABEL[r.visa], url: r.url })),
      ...(missing.length && { companiesMissing: missing, missingNote: `This board does not list ${missing.join(", ")}. It covers ${d.companies.length} companies.` }),
      dataDate: d.builtAt,
      note: "Visa wording is read from each posting's own text. Ask Sponsor Ledger for each employer's government record.",
    };
  }

  /**
   * One role's details: what its posting says about sponsorship, and links.
   *
   * :param args: {id}.
   * :return: The role, or {ok: false, reason}.
   */
  async role(args) {
    const r = (await this.roles()).find((x) => x.id === args?.id);
    if (!r) {
      return { ok: false, reason: "No role has that id. Search again for current ids." };
    }
    return {
      ok: true,
      ...r,
      visaLabel: VISA_LABEL[r.visa],
      quote: r.quote || "",
      employerRecord: Board.ledgerLink(r.company),
      kindsLabel: r.kinds.map((k) => KIND_LABEL[k]),
    };
  }

  /**
   * The board's companies and how many roles each has now.
   *
   * :return: {ok, companies: [{name, roles, liveRefresh}], dataDate}.
   */
  async companies() {
    const d = await this.data();
    const all = await this.roles();
    const count = {};
    for (const r of all) {
      count[r.company] = (count[r.company] || 0) + 1;
    }
    return {
      ok: true,
      dataDate: d.builtAt,
      companies: d.companies.map((c) => ({ name: c.name, roles: count[c.name] || 0, liveRefresh: LIVE_ATS.includes(c.ats), ...(c.ok === false && { unavailable: true }) })),
    };
  }

  /**
   * Read one company's roles live from its own job board, replacing the snapshot's.
   *
   * :param args: {company}.
   * :return: {ok, company, roles, before, checkedAt} or {ok: false, reason}.
   */
  async refresh(args) {
    const c = await this.company(args?.company);
    if (!c) {
      return { ok: false, reason: `This board does not list "${args?.company}".` };
    }
    if (!LIVE_ATS.includes(c.ats)) {
      return { ok: false, reason: `${c.name}'s board cannot be read live from a browser; the daily snapshot shows its roles.` };
    }
    const before = (await this.roles()).filter((r) => r.company === c.name).length;
    const roles = parseBoard(c, await this.fetchJson(boardApi(c))).map(toRole);
    this.live.set(c.name, { roles, checkedAt: new Date().toISOString() });
    return { ok: true, company: c.name, roles: roles.length, before, checkedAt: this.live.get(c.name).checkedAt };
  }
}

/** Storage that may be blocked: every access is guarded. */
const store = {
  get(key) {
    try {
      return JSON.parse(globalThis.localStorage?.getItem(key) || "null");
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      globalThis.localStorage?.setItem(key, JSON.stringify(value));
    } catch {
      // Blocked: the shortlist lasts for this visit.
    }
  },
};

/**
 * The page's state: the search shown, the selected role and the shortlist.
 */
export class BoardPage {
  constructor(board = new Board()) {
    this.board = board;
    const saved = store.get(SHORTLIST_KEY);
    this.shortlist = { ids: Array.isArray(saved) ? saved.filter((x) => typeof x === "string").slice(0, MAX_SHORTLIST) : [], version: 0 };
    this.filters = { query: "", companies: [], kinds: [], location: "", visa: "any" };
    this.listeners = new Set();
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  emit(event, data) {
    for (const fn of this.listeners) {
      try {
        fn(event, data);
      } catch (error) {
        console.error("Open Roles view update failed", error);
      }
    }
  }

  async getState() {
    const d = await this.board.data();
    const all = await this.board.roles();
    const short = all.filter((r) => this.shortlist.ids.includes(r.id)).map((r) => ({ id: r.id, company: r.company, title: r.title, location: r.location, visaLabel: VISA_LABEL[r.visa], url: r.url }));
    return {
      site: "Open Roles",
      what: `A job board of open roles at ${d.companies.length} technology employers, read from their own job boards, with what each posting says about visa sponsorship.`,
      dataDate: d.builtAt,
      roles: all.length,
      filters: this.filters,
      shortlist: { roles: short, version: this.shortlist.version },
      kinds: KIND_LABEL,
      sponsorLedger: LEDGER_URL,
    };
  }

  async searchRoles(args = {}) {
    this.filters = { query: args.query || "", companies: args.companies || [], kinds: args.kinds || [], location: args.location || "", visa: args.visa || "any" };
    const result = await this.board.search(args);
    this.emit("search", { result, filters: this.filters });
    return result;
  }

  async getRole(args) {
    const result = await this.board.role(args);
    if (result.ok) {
      this.emit("role", result);
    }
    return result;
  }

  async refreshCompany(args) {
    const result = await this.board.refresh(args);
    if (result.ok) {
      await this.searchRoles({ ...this.filters, companies: [result.company] });
    }
    return result;
  }

  async addToShortlist(args) {
    const all = await this.board.roles();
    const ids = (args?.ids || []).filter((id) => all.some((r) => r.id === id));
    if (!ids.length) {
      return { ok: false, reason: "None of those ids is a current role. Search again for current ids." };
    }
    const next = [...new Set([...this.shortlist.ids, ...ids])];
    if (next.length > MAX_SHORTLIST) {
      return { ok: false, reason: `The shortlist holds at most ${MAX_SHORTLIST} roles.` };
    }
    this.shortlist = { ids: next, version: this.shortlist.version + 1 };
    store.set(SHORTLIST_KEY, next);
    this.emit("shortlist", this.shortlist);
    return { ok: true, shortlist: { ...this.shortlist } };
  }

  removeFromShortlist(args) {
    const drop = new Set(args?.ids || []);
    const ids = drop.size ? this.shortlist.ids.filter((id) => !drop.has(id)) : [];
    this.shortlist = { ids, version: this.shortlist.version + 1 };
    store.set(SHORTLIST_KEY, ids);
    this.emit("shortlist", this.shortlist);
    return { ok: true, shortlist: { ...this.shortlist } };
  }
}

export class App {
  static page = new BoardPage();
}
