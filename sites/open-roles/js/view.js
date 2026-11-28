// Draws Open Roles from BoardPage's state and wires the page's own controls.
import { App, VISA_LABEL, KIND_LABEL } from "./board.js";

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

const $ = (s) => document.querySelector(s);
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

class BoardView {
  /** How many roles show at first, and how many each "Show more" adds. */
  static FIRST = 5;
  static STEP = 10;

  constructor(page) {
    this.page = page;
  }

  async start() {
    const kinds = $("#f-kinds");
    kinds.replaceChildren(...Object.entries(KIND_LABEL).map(([k, label]) => el("label", { class: "check" }, el("input", { type: "checkbox", name: "kind", value: k }), label)));
    $("#filters").addEventListener("submit", (e) => {
      e.preventDefault();
      this.searchFromForm();
    });
    $("#filters").addEventListener("change", (e) => {
      if (e.target.matches("input[type=checkbox], input[type=radio], select")) {
        this.searchFromForm();
      }
    });
    $("#refresh").addEventListener("click", () => this.refresh());
    $("#show-more").addEventListener("click", () => this.showMore());
    this.page.onChange((event, data) => this.update(event, data));
    try {
      const c = await this.page.board.companies();
      $("#f-company").append(...c.companies.map((x) => el("option", { value: x.name }, `${x.name} (${x.roles})`)));
      $("#data-line").textContent = `${c.companies.reduce((a, x) => a + x.roles, 0).toLocaleString("en-US")} open roles at ${c.companies.length} employers, read from their own job boards on ${fmtDate(c.dataDate)}.`;
      const all = await this.page.board.roles();
      const ruledOut = all.filter((r) => r.visa === "refuses" || r.visa === "restricted").length;
      const offers = all.filter((r) => r.visa === "offers").length;
      $("#stat-line").textContent = `Today ${ruledOut.toLocaleString("en-US")} of these postings refuse visa sponsorship or limit who can apply, ${offers.toLocaleString("en-US")} say they sponsor, and the rest say nothing either way.`;
      await this.searchFromForm();
      this.drawShortlist();
    } catch (error) {
      $("#results").replaceChildren(el("p", { class: "error", role: "alert" }, `The roles could not be read: ${error.message}. Reload the page to try again.`));
    }
  }

  formArgs() {
    const f = $("#filters");
    const company = f.company.value;
    return {
      query: f.query.value.trim(),
      companies: company ? [company] : [],
      kinds: [...f.querySelectorAll("input[name=kind]:checked")].map((x) => x.value),
      location: f.location.value.trim(),
      visa: f.querySelector("input[name=visa]:checked")?.value || "any",
      limit: 50,
    };
  }

  searchFromForm() {
    return this.page.searchRoles(this.formArgs());
  }

  async refresh() {
    const company = $("#f-company").value;
    const status = $("#board-status");
    if (!company) {
      status.textContent = "Pick a company first, then read its board live.";
      return;
    }
    status.textContent = `Reading ${company}'s job board…`;
    try {
      const r = await this.page.refreshCompany({ company });
      status.textContent = r.ok ? `${r.company}: ${r.roles} open roles on its board now (the snapshot had ${r.before}).` : r.reason;
    } catch (error) {
      status.textContent = `${company}'s board could not be read: ${error.message}. The snapshot is still shown.`;
    }
  }

  update(event, data) {
    if (event === "search") {
      this.syncForm(data.filters);
      this.drawResults(data.result);
    } else if (event === "role") {
      this.drawRole(data);
    } else if (event === "shortlist") {
      this.drawShortlist();
      this.markShortlisted();
    }
  }

  /** Show the filters the assistant used, so the page matches what it searched. */
  syncForm(filters) {
    const f = $("#filters");
    f.query.value = filters.query || "";
    f.location.value = filters.location || "";
    const company = filters.companies?.[0] || "";
    const option = [...f.company.options].find((o) => o.value.toLowerCase() === company.toLowerCase());
    f.company.value = option ? option.value : "";
    for (const box of f.querySelectorAll("input[name=kind]")) {
      box.checked = (filters.kinds || []).includes(box.value);
    }
    const radio = f.querySelector(`input[name=visa][value="${filters.visa || "any"}"]`);
    if (radio) {
      radio.checked = true;
    }
  }

  drawResults(r) {
    this.lastResult = r;
    this.visible = BoardView.FIRST;
    this.renderRoles();
  }

  /** Draw the first `visible` roles of the last search, and a button for more. */
  renderRoles() {
    const r = this.lastResult;
    const shown = Math.min(this.visible, r.roles.length);
    $("#result-count").textContent = r.total
      ? `${r.total.toLocaleString("en-US")} role${r.total === 1 ? "" : "s"} match, newest first. Showing ${shown}.`
      : "No roles match. Clear a filter or try another word.";
    $("#results").replaceChildren(...r.roles.slice(0, shown).map((role) => el("li", { class: `role visa-${role.visa}`, "data-id": role.id },
      el("div", { class: "role-main" },
        el("h3", {}, el("button", { type: "button", class: "role-open", onclick: () => this.page.getRole({ id: role.id }) }, role.title)),
        el("p", { class: "role-meta" }, `${role.company}, ${role.location || "location not given"}`, role.postedAt ? `, posted ${fmtDate(role.postedAt)}` : "")),
      el("p", { class: "role-visa" }, role.visaLabel),
      el("button", { type: "button", class: "save", "aria-pressed": String(this.page.shortlist.ids.includes(role.id)), "aria-label": `Save ${role.title} at ${role.company}`, onclick: (e) => this.toggleSave(role.id, e.currentTarget) }, "Save"))));
    const more = $("#show-more");
    const left = r.roles.length - shown;
    more.hidden = left <= 0;
    more.textContent = `Show ${Math.min(BoardView.STEP, left)} more`;
    const narrow = $("#narrow-note");
    narrow.hidden = !(left <= 0 && r.total > r.roles.length);
    narrow.textContent = `These are the newest ${r.roles.length}. Add a keyword, company or place to see others.`;
  }

  showMore() {
    const firstNew = this.visible;
    this.visible += BoardView.STEP;
    this.renderRoles();
    // Move focus to the first new role, so keyboard and screen reader users continue there.
    document.querySelectorAll("#results .role-open")[firstNew]?.focus();
  }

  toggleSave(id) {
    if (this.page.shortlist.ids.includes(id)) {
      this.page.removeFromShortlist({ ids: [id] });
    } else {
      this.page.addToShortlist({ ids: [id] });
    }
  }

  markShortlisted() {
    for (const li of document.querySelectorAll(".role")) {
      li.querySelector(".save").setAttribute("aria-pressed", String(this.page.shortlist.ids.includes(li.dataset.id)));
    }
  }

  drawRole(r) {
    const d = $("#role-dialog");
    d.replaceChildren(
      el("h2", { id: "role-title", tabindex: "-1" }, r.title),
      el("p", { class: "role-meta" }, `${r.company}, ${r.location || "location not given"}`, r.postedAt ? `, posted ${fmtDate(r.postedAt)}` : ""),
      el("p", { class: `visa-line visa-${r.visa}` }, r.visaLabel),
      r.quote ? el("blockquote", {}, r.quote) : el("p", {}, "The posting does not mention visas, citizenship or the right to work. Check the employer's record and ask the recruiter."),
      el("p", { class: "links" },
        el("a", { href: r.url, target: "_blank", rel: "noopener" }, "Read the posting on the employer's site"),
        el("a", { href: r.employerRecord, target: "_blank", rel: "noopener" }, `See ${r.company}'s sponsorship record on Sponsor Ledger`)),
      el("form", { method: "dialog" }, el("button", { class: "ghost" }, "Close")),
    );
    if (!d.open) {
      d.showModal();
    }
    d.querySelector("#role-title").focus();
  }

  async drawShortlist() {
    const s = await this.page.getState();
    const list = $("#shortlist");
    $("#shortlist-count").textContent = s.shortlist.roles.length ? `(${s.shortlist.roles.length})` : "";
    if (!s.shortlist.roles.length) {
      list.replaceChildren(el("p", { class: "empty" }, "Save roles to keep them here. They stay in this browser."));
      return;
    }
    list.replaceChildren(el("ul", {}, s.shortlist.roles.map((r) => el("li", {},
      el("a", { href: r.url, target: "_blank", rel: "noopener" }, r.title),
      el("span", {}, ` ${r.company}. ${r.visaLabel}.`),
      el("button", { type: "button", class: "link", onclick: () => this.page.removeFromShortlist({ ids: [r.id] }) }, "Remove")))));
  }
}

export { VISA_LABEL };

if (typeof document !== "undefined" && document.querySelector("#filters")) {
  new BoardView(App.page).start();
}
