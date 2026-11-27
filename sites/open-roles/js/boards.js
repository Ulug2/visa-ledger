// Reading company job boards through their public APIs. Greenhouse, Lever and Ashby publish
// every open posting as JSON for anyone, with no login and with CORS open, which is how
// their own career pages load them. Used by the nightly snapshot (Node) and by the page's
// live refresh (browser). Ported from Sidekick's job sources.
import { checkPosting } from "./posting.js";

/** The ATS kinds a browser can read live (they send Access-Control-Allow-Origin: *). */
export const LIVE_ATS = ["greenhouse", "lever", "ashby"];

const enc = encodeURIComponent;

/**
 * The public API URL of a company's board.
 *
 * :param c: {ats, board, eu}.
 * :return: The URL.
 */
export function boardApi(c) {
  switch (c.ats) {
    case "greenhouse": return `https://boards-api.greenhouse.io/v1/boards/${enc(c.board)}/jobs?content=true`;
    case "lever": return `https://api.${c.eu ? "eu." : ""}lever.co/v0/postings/${enc(c.board)}?mode=json`;
    case "ashby": return `https://api.ashbyhq.com/posting-api/job-board/${enc(c.board)}`;
    case "workable": return `https://apply.workable.com/api/v1/widget/accounts/${enc(c.board)}?details=true`;
    default: throw new Error(`Unknown job board kind: ${c.ats}`);
  }
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…", bull: "•" };

/**
 * HTML to plain text, without a DOM (works in Node and in a worker). Greenhouse sends its
 * HTML escaped once more, so entities are decoded first when tags are escaped.
 *
 * :param html: The HTML.
 * :return: Plain text with line breaks for blocks.
 */
export function htmlText(html) {
  let s = String(html || "");
  const decode = (t) => t.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+\d*);/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
  if (/&lt;\/?[a-z]/i.test(s)) {
    s = decode(s);
  }
  s = s.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/?(br|p|li|h\d|div|tr|section|ul|ol)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decode(s).replace(/[ \t ]+/g, " ").replace(/\n\s*\n\s*\n+/g, "\n\n").trim();
}

const time = (v) => {
  const t = typeof v === "number" ? v : Date.parse(String(v || ""));
  return Number.isFinite(t) && t > 0 ? new Date(t).toISOString().slice(0, 10) : "";
};
const uniq = (list) => list.filter(Boolean).filter((x, i, a) => a.indexOf(x) === i);

/**
 * One board's API answer -> postings with their text.
 *
 * :param c: {name, ats, board}.
 * :param data: The parsed JSON.
 * :return: [{id, company, title, location, url, postedAt, text}].
 */
export function parseBoard(c, data) {
  const id = (x) => `${c.ats}:${c.board}:${x}`;
  switch (c.ats) {
    case "greenhouse":
      return (data?.jobs || []).map((j) => ({
        id: id(j.id), company: c.name, title: String(j.title || "").trim(), location: j.location?.name || "",
        url: j.absolute_url || `https://job-boards.greenhouse.io/${c.board}/jobs/${j.id}`, postedAt: time(j.first_published || j.updated_at),
        text: htmlText(j.content || ""),
      }));
    case "lever":
      return (Array.isArray(data) ? data : []).map((j) => ({
        id: id(j.id), company: c.name, title: String(j.text || "").trim(),
        location: uniq([j.categories?.location, ...(j.categories?.allLocations || [])]).join("; "),
        url: j.hostedUrl, postedAt: time(j.createdAt),
        text: [j.descriptionPlain, ...(j.lists || []).map((l) => `${l.text}\n${htmlText(l.content || "")}`), j.additionalPlain].filter(Boolean).join("\n\n"),
      }));
    case "ashby":
      return (data?.jobs || []).filter((j) => j.isListed !== false).map((j) => ({
        id: id(j.id), company: c.name, title: String(j.title || "").trim(),
        location: uniq([j.location, ...(j.secondaryLocations || []).map((s) => s.location)]).join("; ") + (j.isRemote ? " (remote)" : ""),
        url: j.jobUrl, postedAt: time(j.publishedAt), text: String(j.descriptionPlain || htmlText(j.descriptionHtml || "")),
      }));
    case "workable":
      return (data?.jobs || []).map((j) => ({
        id: id(j.shortcode), company: c.name, title: String(j.title || "").trim(),
        location: (j.locations?.length ? j.locations : [j]).map((l) => [l.city, l.country].filter(Boolean).join(", ")).join("; ") + (j.telecommuting ? " (remote)" : ""),
        url: j.url, postedAt: time(j.published_on || j.created_at), text: htmlText(j.description || ""),
      }));
    default:
      return [];
  }
}

// Rough kinds of role, from the title, for filtering.
const KINDS = [
  ["intern", /\b(intern|internship|co-?op|apprentice)\b/i],
  ["new-grad", /\b(new grad|graduate|early career|university|entry[- ]level|junior|associate engineer)\b/i],
  ["engineering", /\b(engineer|developer|sre|devops|architect|programmer|software)\b/i],
  ["data", /\b(data|machine learning|ml|ai|research scientist|scientist|analytics|quant)\b/i],
  ["product-design", /\b(product manager|product designer|designer|ux|ui)\b/i],
];

/**
 * A posting -> the compact role the board stores: what it says about sponsorship, its kinds,
 * but not its full text.
 *
 * :param p: A parsed posting.
 * :return: The role.
 */
export function toRole(p) {
  const check = p.text && p.text.length >= 40 ? checkPosting(p.text) : null;
  const quote = check ? (check.restricts[0] || check.refuses[0] || check.offers[0] || "") : "";
  return {
    id: p.id,
    company: p.company,
    title: p.title,
    location: p.location,
    url: p.url,
    postedAt: p.postedAt,
    kinds: KINDS.filter(([, re]) => re.test(p.title)).map(([k]) => k),
    visa: check ? check.verdict : "unknown",
    ...(quote && { quote: quote.slice(0, 280) }),
  };
}
