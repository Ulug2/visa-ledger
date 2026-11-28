// The ledger's data: meta.json and the name shards, loaded on demand, and the lookups the
// page, the site actions and the action bridge all share. No page or DOM code here, so the
// bridge frame and Node tests can use it.
import { normCompany, sameEmployer, shardKey } from "./names.js";
import { evidenceFor, COUNTRIES, STATUS_RANK } from "./evidence.js";
import { checkPosting } from "./posting.js";

const DATA = new URL("../data/", import.meta.url);

/**
 * Reads the ledger's static data files and answers lookups.
 */
export class Ledger {
  /**
   * :param load: Optional loader for a data path such as "meta.json", returning parsed
   *   JSON. The default fetches it next to this module. Tests pass their own.
   */
  constructor(load) {
    this.load = load || Ledger.fetchJson;
    this.cache = new Map();
    this.metaPromise = null;
  }

  /**
   * Fetch one data file.
   *
   * :param path: The path under data/.
   * :param version: The data build it belongs to; shards are fetched with it, so a page
   *   never mixes an old meta.json with new shards from the browser cache.
   * :return: The parsed JSON.
   * :raises Error: When the file cannot be read.
   */
  static async fetchJson(path, version) {
    const url = new URL(path, DATA);
    if (version) {
      url.searchParams.set("v", version);
    } else {
      url.searchParams.set("t", String(Math.floor(Date.now() / 60000)));
    }
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`The ledger's data file ${path} answered ${res.status}.`);
    }
    return res.json();
  }

  /** The data's sources, dates and counts. */
  meta() {
    this.metaPromise ??= this.load("meta.json");
    return this.metaPromise;
  }

  /**
   * The shard that holds a normalized name, or an empty one.
   *
   * :param key: The normalized name.
   * :return: The shard's employers, by normalized name.
   */
  async shard(key) {
    const meta = await this.meta();
    const sk = shardKey(key, meta.split);
    if (!this.cache.has(sk)) {
      this.cache.set(sk, this.load(`shards/${sk}.json`, meta.builtAt).then((s) => {
        if (!s) {
          throw new Error("The ledger's data was just updated. Reload the page to read the new records.");
        }
        return s.e || {};
      }));
    }
    return this.cache.get(sk);
  }

  /**
   * Registered names that start with what the visitor typed, for suggestions.
   *
   * :param text: What the visitor typed.
   * :param limit: How many to return.
   * :return: [{name, key, countries}] with the most evidence first.
   */
  async suggest(text, limit = 8) {
    const q = normCompany(text);
    if (q.replace(/ /g, "").length < 3) {
      return [];
    }
    const shard = await this.shard(q);
    return Object.entries(shard)
      .filter(([k]) => k.startsWith(q))
      .map(([k, r]) => ({ name: r.n, key: k, countries: Ledger.countriesOf(r), weight: Ledger.weight(r) }))
      .sort((a, b) => b.weight - a.weight || a.name.length - b.name.length)
      .slice(0, limit)
      .map(({ weight, ...rest }) => rest);
  }

  /** The countries a record has any entry for. */
  static countriesOf(r) {
    return [r.us || r.lca ? "US" : "", r.uk ? "UK" : "", r.ca ? "CA" : "", r.nl ? "NL" : ""].filter(Boolean);
  }

  /** A rough size of a record's evidence, to rank suggestions. */
  static weight(r) {
    const us = Object.values(r.us?.fy || {}).reduce((a, v) => a + v[0] + v[2], 0);
    const lca = Object.values(r.lca?.fy || {}).reduce((a, v) => a + v[0], 0);
    const ca = Object.values(r.ca?.q || {}).reduce((a, v) => a + v[1], 0);
    return us + lca + ca + (r.uk ? 5 : 0) + (r.nl ? 5 : 0);
  }

  /**
   * Look up one employer's sponsorship record.
   *
   * :param args: {name, countries, registeredName}. registeredName picks one exact
   *   registered name from suggestions instead of every unit of the employer.
   * :return: The evidence per country, the registered names matched, and suggestions
   *   when nothing matched; or {ok: false, reason}.
   */
  async lookup(args) {
    const name = String(args?.name || "").trim();
    const countries = (args?.countries?.length ? args.countries : Object.keys(COUNTRIES)).filter((c) => COUNTRIES[c]);
    const q = normCompany(args?.registeredName || name);
    if (q.length < 2) {
      return { ok: false, reason: "Give the employer's name, such as \"Stripe\" or \"Booking.com\"." };
    }
    const meta = await this.meta();
    const shard = await this.shard(q);
    const records = Object.entries(shard)
      .filter(([k]) => (args?.registeredName ? k === q : sameEmployer(k, q)))
      .sort((a, b) => Ledger.weight(b[1]) - Ledger.weight(a[1]))
      .slice(0, 12);
    const sources = (meta.sources || []).map((s) => ({ id: s.id, country: s.country, name: s.name, coverage: s.coverage, url: s.url }));
    if (!records.length) {
      return {
        ok: true,
        found: false,
        query: name,
        message: `No register lists an employer named "${name}". Registers use legal names, so try the legal name, or pick one of the suggestions.`,
        suggestions: await this.suggest(name),
        sources,
      };
    }
    const { countries: byCountry, best } = evidenceFor(meta, records, countries);
    return {
      ok: true,
      found: true,
      query: name,
      best,
      registeredNames: records.map(([k, r]) => ({ name: r.n, key: k, countries: Ledger.countriesOf(r) })),
      matchNote: records.length > 1 ? "Several registered names matched. Check that they are all the same employer; pick one to see only its record." : "",
      countries: byCountry,
      sources,
      disclaimer: meta.disclaimer,
    };
  }

  /**
   * Look up several employers and rank them by their strongest record in the chosen
   * country.
   *
   * :param args: {names, country}.
   * :return: {ok, country, rows: [{name, status, label, summary}]}.
   */
  async compare(args) {
    const names = [...new Set((args?.names || []).map((n) => String(n).trim()).filter(Boolean))].slice(0, 10);
    const country = COUNTRIES[args?.country] ? args.country : "US";
    if (!names.length) {
      return { ok: false, reason: "Give one to ten employer names." };
    }
    const rows = [];
    for (const name of names) {
      const r = await this.lookup({ name, countries: [country] });
      const c = r.found ? r.countries[country] : null;
      rows.push({
        name,
        status: c ? c.status : "none",
        label: c ? c.label : "No record found",
        summary: c && c.evidence.length ? c.evidence[0].text : r.message || "No record under this name.",
      });
    }
    rows.sort((a, b) => STATUS_RANK[b.status] - STATUS_RANK[a.status]);
    return { ok: true, country, rows };
  }

  /**
   * The data's sources: what each says, its publisher, link, coverage and size.
   *
   * :return: {ok, builtAt, employers, sources, disclaimer}.
   */
  async sources() {
    const meta = await this.meta();
    return {
      ok: true,
      builtAt: meta.builtAt,
      employers: meta.employers,
      sources: meta.sources.map(({ totals, rows, ...s }) => s),
      disclaimer: meta.disclaimer,
    };
  }

  /** Check a posting's own words (see posting.js). */
  checkPosting(args) {
    return checkPosting(args?.text);
  }
}

// One ledger per page or frame.
export const ledger = new Ledger();
