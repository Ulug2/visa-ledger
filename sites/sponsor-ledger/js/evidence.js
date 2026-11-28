// Turns the register records matched for one employer into evidence per country: what each
// government record says, its source and date, and one status. All code, no model.
//
// Statuses, strongest first:
//   licensed:   the employer holds the licence or recognition that country requires to
//               sponsor (UK Skilled Worker register, Dutch IND recognised sponsor).
//   active:     the employer filed or won sponsorship cases in the data's years (DOL LCAs,
//               USCIS H-1B approvals, Canadian positive LMIAs).
//   limited:    there is a record, but only of a weaker kind (H-1B extensions or transfers
//               only, a UK licence for other routes only).
//   none:       no record under this name. Never proof that an employer does not sponsor.

export const STATUS_RANK = { none: 0, limited: 1, active: 2, licensed: 3 };
export const STATUS_LABEL = {
  licensed: "Licensed sponsor",
  active: "Sponsored recently",
  limited: "Limited record",
  none: "No record found",
};
export const COUNTRIES = { US: "United States", UK: "United Kingdom", CA: "Canada", NL: "Netherlands" };

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/**
 * The source's metadata from meta.json, by id.
 *
 * :param meta: The parsed meta.json.
 * :param id: The source id.
 * :return: The source, or an empty object.
 */
function sourceOf(meta, id) {
  return (meta.sources || []).find((s) => s.id === id) || {};
}

/**
 * One evidence line.
 *
 * :param meta: The parsed meta.json.
 * :param id: The source id.
 * :param status: The status this line supports.
 * :param registeredName: The register's own name for the employer.
 * :param text: What the record says, in plain words.
 * :param date: The data's date or years.
 * :return: The evidence object.
 */
function line(meta, id, status, registeredName, text, date) {
  const s = sourceOf(meta, id);
  return { source: id, sourceName: s.name || id, publisher: s.publisher || "", url: s.url || "", status, registeredName, text, date };
}

/** US evidence from USCIS H-1B approvals and DOL LCAs. */
function usEvidence(meta, name, r) {
  const out = [];
  if (r.lca) {
    const years = Object.keys(r.lca.fy).sort().reverse();
    const fy = years[0];
    const [certified] = r.lca.fy[fy];
    if (certified > 0) {
      const jobs = (r.lca.soc || []).slice(0, 3).map(([t, n]) => `${t} (${n})`).join(", ");
      const wage = r.lca.wage ? ` Median offered wage about $${r.lca.wage.toLocaleString("en-US")} a year.` : "";
      const when = sourceOf(meta, "dol-lca").labels?.[fy] || `FY${fy}`;
      out.push(line(meta, "dol-lca", "active", name, `${plural(certified, "certified LCA")} in ${when}${jobs ? `, mostly ${jobs}` : ""}.${wage}`, when.replace(/ \(.*$/, "")));
    }
  }
  if (r.us) {
    const src = sourceOf(meta, "uscis-h1b");
    const partial = src.partial || [];
    const years = Object.keys(r.us.fy).sort().reverse();
    const sum = (i) => years.reduce((a, y) => a + r.us.fy[y][i], 0);
    const initial = sum(0);
    const continuing = sum(2);
    const denied = sum(1) + sum(3);
    const span = years.length > 1 ? `FY${years[years.length - 1]}–FY${years[0]}` : `FY${years[0]}`;
    const note = years.some((y) => partial.includes(y)) ? ` (FY${partial.join(", FY")} is a partial year)` : "";
    const perYear = years.map((y) => `FY${y}: ${r.us.fy[y][0]} new, ${r.us.fy[y][2]} continuing`).join("; ");
    const denials = denied ? ` ${plural(denied, "petition")} denied.` : "";
    if (initial > 0) {
      out.push(line(meta, "uscis-h1b", "active", name, `USCIS approved ${plural(initial, "new H-1B petition")} and ${plural(continuing, "continuing one")} in ${span}${note}. ${perYear}.${denials}`, span));
    } else if (continuing > 0) {
      out.push(line(meta, "uscis-h1b", "limited", name, `USCIS approved ${plural(continuing, "continuing H-1B petition")} (extensions, amendments or transfers) but no new ones in ${span}${note}.${denials}`, span));
    } else if (denied) {
      out.push(line(meta, "uscis-h1b", "limited", name, `USCIS records only denied H-1B petitions in ${span}: ${plural(denied, "denial")}.`, span));
    }
  }
  return out;
}

/** UK evidence from the Home Office register. */
function ukEvidence(meta, name, r) {
  if (!r.uk) {
    return [];
  }
  const date = sourceOf(meta, "uk-register").date;
  const routes = [...new Set(r.uk.map((x) => x[1]))];
  const towns = [...new Set(r.uk.map((x) => x[0]).filter(Boolean))].slice(0, 3).join(", ");
  const ratings = [...new Set(r.uk.map((x) => x[2]).filter(Boolean))].join("; ");
  const skilled = routes.some((x) => /skilled worker/i.test(x));
  const where = towns ? ` (${towns})` : "";
  if (skilled) {
    return [line(meta, "uk-register", "licensed", name, `On the Home Office register of licensed sponsors${where} for: ${routes.join(", ")}. ${ratings}.`, date)];
  }
  return [line(meta, "uk-register", "limited", name, `On the register${where}, but not for the Skilled Worker route. Routes: ${routes.join(", ")}.`, date)];
}

/** Netherlands evidence from the IND register. */
function nlEvidence(meta, name, r) {
  if (!r.nl) {
    return [];
  }
  const date = sourceOf(meta, "ind").date;
  const entries = r.nl.map(([n, kvk]) => `${n} (KvK ${kvk})`).join("; ");
  return [line(meta, "ind", "licensed", name, `Recognised sponsor for regular labour and highly skilled migrants: ${entries}.`, date)];
}

/** Canada evidence from ESDC's positive LMIA lists. */
function caEvidence(meta, name, r) {
  if (!r.ca) {
    return [];
  }
  const quarters = Object.keys(r.ca.q).sort();
  const positions = quarters.reduce((a, q) => a + r.ca.q[q][1], 0);
  const lmias = quarters.reduce((a, q) => a + r.ca.q[q][0], 0);
  const streams = (r.ca.stream || []).map(([s, n]) => `${s} (${n})`).join(", ");
  const jobs = (r.ca.occ || []).slice(0, 3).map(([s, n]) => `${s.replace(/^\d+-/, "")} (${n})`).join(", ");
  const span = quarters.length > 1 ? `${quarters[0]} to ${quarters[quarters.length - 1]}` : quarters[0];
  return [line(meta, "lmia", "active", name, `${plural(lmias, "positive LMIA")} for ${plural(positions, "position")} in ${span}. Streams: ${streams}.${jobs ? ` Jobs: ${jobs}.` : ""}`, span)];
}

const NEXT_STEP = {
  US: "Search the employer's legal name (for example \"Meta Platforms\" for Meta) and check the posting. New graduates usually need a new (cap) H-1B petition, shown as \"new\".",
  UK: "Search the employer's legal UK entity name. The role must also meet the Skilled Worker salary and occupation rules.",
  CA: "Many skilled hires use LMIA-exempt work permits (intra-company transfer, CUSMA), which this list does not show.",
  NL: "Search the Dutch legal entity (often ending in B.V.). The role must also meet the highly skilled migrant salary criterion.",
};

/**
 * Build the evidence for one employer from its matched records.
 *
 * :param meta: The parsed meta.json.
 * :param records: The matched records, as [key, record] pairs.
 * :param countries: Country codes to report (default all).
 * :return: {countries: {US: {status, label, headline, evidence, nextStep}}, best}.
 */
export function evidenceFor(meta, records, countries = Object.keys(COUNTRIES)) {
  const result = {};
  for (const c of countries) {
    const evidence = [];
    for (const [, r] of records) {
      const add = { US: usEvidence, UK: ukEvidence, CA: caEvidence, NL: nlEvidence }[c];
      evidence.push(...add(meta, r.n, r));
    }
    const status = evidence.reduce((a, e) => (STATUS_RANK[e.status] > STATUS_RANK[a] ? e.status : a), "none");
    const headline = {
      licensed: `${COUNTRIES[c]}: holds a sponsor licence.`,
      active: `${COUNTRIES[c]}: sponsored workers in the data's years.`,
      limited: `${COUNTRIES[c]}: a record exists, but only of a weaker kind.`,
      none: `${COUNTRIES[c]}: no record under this name.`,
    }[status];
    result[c] = { country: COUNTRIES[c], status, label: STATUS_LABEL[status], headline, evidence, nextStep: NEXT_STEP[c] };
  }
  const best = Object.values(result).reduce((a, x) => (STATUS_RANK[x.status] > STATUS_RANK[a] ? x.status : a), "none");
  return { countries: result, best };
}
