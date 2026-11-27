// Sponsor Ledger's page: the lookup, the posting check and the comparison list. The page's
// own controls and the assistant's website_* tools call the same LedgerPage methods, so a
// lookup the assistant makes shows on the page too.
import { ledger as defaultLedger } from "./ledger.js";
import { COUNTRIES, STATUS_LABEL } from "./evidence.js";

const STORE_KEY = "sponsor-ledger:comparison";
const MAX_COMPARE = 10;

/** Read the saved comparison list; browser storage may be blocked or empty. */
function loadSaved() {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(STORE_KEY) || "null");
    if (saved && Array.isArray(saved.names)) {
      return { names: saved.names.filter((n) => typeof n === "string").slice(0, MAX_COMPARE), country: COUNTRIES[saved.country] ? saved.country : "US" };
    }
  } catch {
    // Storage blocked: start with an empty list.
  }
  return { names: [], country: "US" };
}

/**
 * The page's state and operations. Rendering is separate (LedgerView), so tests and the
 * actions module can use it without a DOM.
 */
export class LedgerPage {
  /**
   * :param ledger: The data layer (js/ledger.js).
   */
  constructor(ledger = defaultLedger) {
    this.ledger = ledger;
    const saved = loadSaved();
    this.comparison = { names: saved.names, country: saved.country, version: 0 };
    this.lastLookup = null;
    this.lastPosting = null;
    this.listeners = new Set();
  }

  /** Call fn(event, data) after each change, for the view. */
  onChange(fn) {
    this.listeners.add(fn);
  }

  emit(event, data) {
    for (const fn of this.listeners) {
      try {
        fn(event, data);
      } catch (error) {
        console.error("Sponsor Ledger view update failed", error);
      }
    }
  }

  save() {
    try {
      globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify({ names: this.comparison.names, country: this.comparison.country }));
    } catch {
      // Storage blocked: the list lasts for this visit.
    }
  }

  /**
   * What the page shows now: the data's sources and dates, the last lookup, the last
   * posting check and the comparison list.
   *
   * :return: Plain JSON data.
   */
  async getState() {
    const src = await this.ledger.sources();
    return {
      site: "Sponsor Ledger",
      what: "Public government records of which employers sponsor work visas in the United States, United Kingdom, Canada and the Netherlands.",
      countries: COUNTRIES,
      sources: src.sources.map((s) => ({ country: s.country, name: s.name, publisher: s.publisher, coverage: s.coverage, url: s.url, means: s.means })),
      employersInData: src.employers,
      dataBuilt: src.builtAt,
      lastLookup: this.lastLookup && {
        query: this.lastLookup.query,
        found: this.lastLookup.found,
        statusByCountry: this.lastLookup.found ? Object.fromEntries(Object.entries(this.lastLookup.countries).map(([c, v]) => [c, v.label])) : {},
      },
      lastPostingVerdict: this.lastPosting?.verdict || null,
      comparison: { names: [...this.comparison.names], country: this.comparison.country, version: this.comparison.version },
      disclaimer: src.disclaimer,
      links: {
        page: globalThis.location ? new URL("./", globalThis.location.href).href : "",
        uscis: "https://www.uscis.gov/tools/reports-and-studies/h-1b-employer-data-hub",
        ukRegister: "https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers",
        ind: "https://ind.nl/en/public-register-recognised-sponsors",
        lmia: "https://open.canada.ca/data/en/dataset/90fed587-1364-4f33-a9ee-208181dc0b97",
      },
    };
  }

  /**
   * Look up an employer and show the result on the page.
   *
   * :param args: {name, countries, registeredName}.
   * :return: The lookup result (js/ledger.js).
   */
  async lookupEmployer(args) {
    const result = await this.ledger.lookup(args);
    if (result.ok) {
      this.lastLookup = result;
      this.emit("lookup", result);
    }
    return result;
  }

  /**
   * Check a posting's text and show the result on the page.
   *
   * :param args: {text}.
   * :return: The check (js/posting.js).
   */
  checkPosting(args) {
    const result = this.ledger.checkPosting(args);
    if (result.ok) {
      this.lastPosting = result;
      this.emit("posting", { result, text: String(args.text) });
    }
    return result;
  }

  /**
   * Add employers to the comparison list. The visitor can remove them on the page.
   *
   * :param args: {names}.
   * :return: {ok, comparison} or {ok: false, reason}.
   */
  addToComparison(args) {
    const names = (args?.names || []).map((n) => String(n).trim()).filter((n) => n.length >= 2 && n.length <= 120);
    if (!names.length) {
      return { ok: false, reason: "Give at least one employer name." };
    }
    const next = [...this.comparison.names];
    for (const n of names) {
      if (!next.some((x) => x.toLowerCase() === n.toLowerCase())) {
        next.push(n);
      }
    }
    if (next.length > MAX_COMPARE) {
      return { ok: false, reason: `The comparison holds at most ${MAX_COMPARE} employers. Remove some first.` };
    }
    this.comparison = { ...this.comparison, names: next, version: this.comparison.version + 1 };
    this.save();
    this.emit("comparison", this.comparison);
    return { ok: true, comparison: { ...this.comparison } };
  }

  /**
   * Remove employers from the comparison list, or clear it with an empty list.
   *
   * :param args: {names}; an empty list clears all.
   * :return: {ok, comparison}.
   */
  removeFromComparison(args) {
    const drop = new Set((args?.names || []).map((n) => String(n).trim().toLowerCase()));
    const names = drop.size ? this.comparison.names.filter((n) => !drop.has(n.toLowerCase())) : [];
    this.comparison = { ...this.comparison, names, version: this.comparison.version + 1 };
    this.save();
    this.emit("comparison", this.comparison);
    return { ok: true, comparison: { ...this.comparison } };
  }

  /**
   * Rank the comparison list by its record in one country.
   *
   * :param args: {country}; default the list's country.
   * :return: The ranked rows (js/ledger.js compare).
   */
  async compareList(args) {
    const country = COUNTRIES[args?.country] ? args.country : this.comparison.country;
    if (country !== this.comparison.country) {
      this.comparison = { ...this.comparison, country, version: this.comparison.version + 1 };
      this.save();
    }
    if (!this.comparison.names.length) {
      return { ok: false, reason: "The comparison list is empty. Add employers first." };
    }
    const result = await this.ledger.compare({ names: this.comparison.names, country });
    this.emit("compared", result);
    return result;
  }
}

/** A DOM element with text and attributes, without parsing HTML. */
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) {
      continue;
    }
    if (k === "class") {
      node.className = v;
    } else if (k.startsWith("on")) {
      node.addEventListener(k.slice(2), v);
    } else {
      node.setAttribute(k, v === true ? "" : String(v));
    }
  }
  for (const c of children.flat()) {
    if (c !== null && c !== undefined && c !== false) {
      node.append(c instanceof Node ? c : String(c));
    }
  }
  return node;
}

/**
 * Draws the page from LedgerPage's state and wires the page's own controls.
 */
export class LedgerView {
  constructor(page) {
    this.page = page;
    this.$ = (s) => document.querySelector(s);
  }

  start() {
    const form = this.$("#lookup-form");
    const input = this.$("#lookup-name");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      this.hideSuggestions();
      this.run(this.page.lookupEmployer({ name: input.value }));
    });
    let timer = 0;
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => this.suggest(input.value), 120);
    });
    input.addEventListener("keydown", (e) => this.suggestKeys(e));
    input.addEventListener("blur", () => setTimeout(() => this.hideSuggestions(), 150));
    for (const b of document.querySelectorAll("[data-try]")) {
      b.addEventListener("click", () => {
        input.value = b.dataset.try;
        this.run(this.page.lookupEmployer({ name: b.dataset.try }));
      });
    }
    this.$("#posting-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const r = this.page.checkPosting({ text: this.$("#posting-text").value });
      if (!r.ok) {
        this.$("#posting-result").replaceChildren(el("p", { class: "error", role: "alert" }, r.reason));
      }
    });
    this.$("#compare-country").addEventListener("change", (e) => this.run(this.page.compareList({ country: e.target.value })));
    this.$("#compare-run").addEventListener("click", () => this.run(this.page.compareList({})));
    this.$("#compare-clear").addEventListener("click", () => this.page.removeFromComparison({ names: [] }));
    this.page.onChange((event, data) => this.update(event, data));
    this.drawComparison();
    this.drawSources();
    const network = new URL("sponsor_ledger", location.href);
    network.search = "";
    network.hash = "";
    this.$("#network-url").textContent = network.href;
    const q = new URLSearchParams(location.search).get("employer");
    if (q) {
      input.value = q;
      this.run(this.page.lookupEmployer({ name: q }));
    }
  }

  /** Run an operation and show its refusal or failure next to the lookup. */
  async run(promise) {
    const status = this.$("#lookup-status");
    status.textContent = "Reading the registers…";
    try {
      const r = await promise;
      status.textContent = r && r.ok === false ? r.reason : "";
    } catch (error) {
      status.textContent = `The data could not be read: ${error.message}. Check your connection and try again.`;
    }
  }

  async suggest(text) {
    const list = this.$("#lookup-suggestions");
    let items = [];
    try {
      items = await this.page.ledger.suggest(text, 7);
    } catch {
      items = [];
    }
    if (this.$("#lookup-name").value !== text) {
      return;
    }
    this.suggestions = items;
    this.active = -1;
    if (!items.length) {
      this.hideSuggestions();
      return;
    }
    list.replaceChildren(...items.map((s, i) => el("li", {
      role: "option", id: `sugg-${i}`, "aria-selected": "false",
      onmousedown: (e) => {
        e.preventDefault();
        this.pick(s);
      },
    }, el("span", { class: "sugg-name" }, s.name), el("span", { class: "sugg-countries" }, s.countries.join(" ")))));
    list.hidden = false;
    this.$("#lookup-name").setAttribute("aria-expanded", "true");
  }

  suggestKeys(e) {
    const items = this.suggestions || [];
    const list = this.$("#lookup-suggestions");
    if (list.hidden || !items.length) {
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      this.active = (this.active + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === this.active)));
      this.$("#lookup-name").setAttribute("aria-activedescendant", `sugg-${this.active}`);
    } else if (e.key === "Enter" && this.active >= 0) {
      e.preventDefault();
      this.pick(items[this.active]);
    } else if (e.key === "Escape") {
      this.hideSuggestions();
    }
  }

  pick(s) {
    this.$("#lookup-name").value = s.name;
    this.hideSuggestions();
    this.run(this.page.lookupEmployer({ name: s.name, registeredName: s.name }));
  }

  hideSuggestions() {
    const list = this.$("#lookup-suggestions");
    list.hidden = true;
    this.$("#lookup-name").setAttribute("aria-expanded", "false");
    this.$("#lookup-name").removeAttribute("aria-activedescendant");
  }

  update(event, data) {
    if (event === "lookup") {
      this.drawLookup(data);
    } else if (event === "posting") {
      this.drawPosting(data.result);
    } else if (event === "comparison") {
      this.drawComparison();
    } else if (event === "compared") {
      this.drawCompared(data);
    }
  }

  drawLookup(r) {
    const box = this.$("#lookup-result");
    if (!r.found) {
      box.replaceChildren(
        el("div", { class: "result-empty" },
          el("p", {}, r.message),
          r.suggestions?.length ? el("ul", { class: "chips" }, r.suggestions.map((s) => el("li", {}, el("button", { type: "button", class: "chip", onclick: () => this.pick(s) }, s.name)))) : null),
      );
      box.focus();
      return;
    }
    const names = r.registeredNames;
    const stamps = Object.entries(r.countries).map(([code, c], i) => el("li", { class: `stamp stamp-${c.status}`, style: `--tilt:${[-4, 3, -2, 5][i % 4]}deg` },
      el("span", { class: "stamp-code" }, code),
      el("span", { class: "stamp-status" }, c.label),
      el("span", { class: "stamp-date" }, c.evidence[0]?.date || "—"),
    ));
    const detail = Object.entries(r.countries).map(([code, c]) => el("section", { class: `country country-${c.status}`, "aria-labelledby": `c-${code}` },
      el("h3", { id: `c-${code}` }, c.country, el("span", { class: "country-label" }, c.label)),
      c.evidence.length
        ? el("ul", { class: "evidence" }, c.evidence.map((e) => el("li", {},
          el("p", {}, e.text),
          el("p", { class: "evidence-source" }, `${e.registeredName.replace(/\.$/, "")}. Source: `, el("a", { href: e.url, target: "_blank", rel: "noopener" }, `${e.publisher}, ${e.sourceName}`), e.date ? `, ${e.date}` : ""))))
        : el("p", { class: "evidence-none" }, `No record under this name. ${c.nextStep}`),
    ));
    box.replaceChildren(
      el("div", { class: "result-head" },
        el("h2", { tabindex: "-1", id: "result-title" }, r.query),
        el("button", { type: "button", class: "ghost", onclick: () => this.page.addToComparison({ names: [r.query] }) }, "Add to comparison")),
      names.length > 1
        ? el("p", { class: "match-note" }, `Matched ${names.length} registered names. Check they are the same employer, or pick one: `,
          el("span", { class: "chips" }, names.map((n) => el("button", { type: "button", class: "chip", onclick: () => this.pick(n) }, n.name))))
        : el("p", { class: "match-note" }, `Registered as ${names[0].name}.`),
      el("ul", { class: "stamps", "aria-label": "Status by country" }, stamps),
      el("div", { class: "countries" }, detail),
      el("p", { class: "disclaimer" }, r.disclaimer),
    );
    box.querySelector("#result-title").focus({ preventScroll: true });
    box.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  }

  drawPosting(r) {
    const groups = [
      ["restricts", "Limits who can apply"],
      ["refuses", "Will not sponsor"],
      ["offers", "Offers sponsorship"],
    ];
    const parts = [
      el("p", { class: `verdict verdict-${r.verdict}` }, r.headline),
      ...groups.filter(([k]) => r[k].length).map(([k, label]) => el("div", { class: "quotes" },
        el("h3", {}, label),
        r[k].map((q) => el("blockquote", {}, q)))),
      r.relocation ? el("p", {}, "It also mentions relocation support.") : null,
      el("p", { class: "disclaimer" }, r.note),
    ];
    this.$("#posting-result").replaceChildren(...parts.filter(Boolean));
  }

  drawComparison() {
    const { names, country } = this.page.comparison;
    this.$("#compare-country").value = country;
    const list = this.$("#compare-list");
    this.$("#compare-run").disabled = !names.length;
    this.$("#compare-clear").disabled = !names.length;
    if (!names.length) {
      list.replaceChildren(el("p", { class: "empty" }, "Add employers from a lookup, or ask the assistant to add them, then rank them by country."));
      this.$("#compare-table").replaceChildren();
      return;
    }
    list.replaceChildren(el("ul", { class: "chips" }, names.map((n) => el("li", {},
      el("span", { class: "chip chip-static" }, n,
        el("button", { type: "button", class: "chip-x", "aria-label": `Remove ${n}`, onclick: () => this.page.removeFromComparison({ names: [n] }) }, "×"))))));
  }

  drawCompared(r) {
    if (!r.ok) {
      return;
    }
    this.$("#compare-table").replaceChildren(el("table", {},
      el("caption", {}, `Ranked by record in the ${COUNTRIES[r.country]}`),
      el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Employer"), el("th", { scope: "col" }, "Status"), el("th", { scope: "col" }, "What the record says"))),
      el("tbody", {}, r.rows.map((row) => el("tr", {},
        el("th", { scope: "row" }, row.name),
        el("td", {}, el("span", { class: `pill pill-${row.status}` }, row.label)),
        el("td", {}, row.summary))))));
  }

  async drawSources() {
    try {
      const s = await this.page.ledger.sources();
      this.$("#data-date").textContent = new Date(s.builtAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
      this.$("#data-count").textContent = s.employers.toLocaleString("en-US");
      this.$("#sources-list").replaceChildren(...s.sources.map((x) => el("li", {},
        el("h3", {}, el("a", { href: x.url, target: "_blank", rel: "noopener" }, x.name)),
        el("p", { class: "source-meta" }, `${x.publisher}. ${x.coverage}. ${x.employers.toLocaleString("en-US")} employers.`),
        el("p", {}, x.means))));
    } catch (error) {
      this.$("#sources-list").replaceChildren(el("li", {}, `The data could not be read: ${error.message}`));
    }
  }
}

/** The page object the actions module, the bridge-free tests and site.js share. */
export class App {
  static page = new LedgerPage();
}

export { STATUS_LABEL };

if (typeof document !== "undefined" && document.querySelector("#lookup-form")) {
  new LedgerView(App.page).start();
}
