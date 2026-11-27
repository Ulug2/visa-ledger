// Employer names as the governments write them, turned into one comparable form.
// Used by the data build (Node) and by the page (browser), so a lookup matches exactly
// what the build stored.

// Legal suffixes and filler words that differ between registers for the same employer.
const SUFFIX = /\b(incorporated|inc|llc|l l c|llp|lp|ltd|limited|corp|corporation|co|company|plc|gmbh|ag|bv|b v|nv|sa|s a|sas|sarl|srl|spa|ab|as|oy|aps|pty|pte|holdings?|group|the|dba|pbc|opco|ulc|ltee|ltée)\b/g;

/**
 * Normalize an employer name: lower case, no accents, no punctuation, no legal suffix.
 * "STRIPE, INC." -> "stripe"; "Amazon.com Services LLC" -> "amazon com services".
 *
 * :param name: The name as written in a register or by a visitor.
 * :return: The normalized key, or "" when nothing is left.
 */
export function normCompany(name) {
  return String(name || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(SUFFIX, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Words a registered name may add after the company's own name and still be the same
// employer ("Amazon Com Services", "Stripe Payments", "Datadog North America").
const SAME_EMPLOYER = /^(business|bank|brands|networks|cloud|data|platforms?|enterprises|markets|securities|trading|capital|com|services?|technologies|technology|tech|labs?|software|systems|digital|solutions|global|international|north america|america|americas|usa|us|uk|payments|financial|health|ai|io|hq|operations|europe|emea|london|ireland|deutschland|germany|netherlands|nederland|france|canada)( |$)/;

/**
 * Whether a registered key is the visitor's employer: the same key, or the same key
 * followed by words that only name a unit of the same employer.
 *
 * :param key: The normalized registered name.
 * :param query: The normalized name the visitor typed.
 * :return: True when the registered name belongs to that employer.
 */
export function sameEmployer(key, query) {
  if (!query || query.length < 2) {
    return false;
  }
  if (key === query) {
    return true;
  }
  return key.startsWith(query + " ") && SAME_EMPLOYER.test(key.slice(query.length + 1));
}

/**
 * The data shard that holds a normalized name: its first letters or digits. Large
 * two-letter shards are split into three-letter ones; meta.json lists them in "split".
 *
 * :param key: A normalized name.
 * :param split: The two-letter keys that are split, from meta.json.
 * :return: The shard key, such as "am" or "co_" or "cog".
 */
export function shardKey(key, split = []) {
  const compact = String(key || "").replace(/ /g, "");
  const two = compact.slice(0, 2).padEnd(2, "_");
  if (!split.includes(two)) {
    return two;
  }
  return compact.slice(0, 3).padEnd(3, "_");
}
