// Reads a job posting's own words about visas and work authorization. All code, no model:
// the result quotes the exact sentence, so a visitor can check it.
// Ported from Sidekick's sponsorship checks and made general (no single visitor's profile).

// "We cannot sponsor visas for this role", "sponsorship is not available".
const REFUSES = [
  /\b(unable|not able|cannot|can ?not|can't|do not|don't|does not|doesn't|will not|won't|are not able|is not able|not in a position|no longer)\b[^.]{0,40}\b(sponsor|sponsorship)\b[^.]{0,40}\b(visa|work|employment|immigration|h-?1b|authori[sz]ation|candidates|applicants|this (role|position))/i,
  /\b(visa|immigration|employment|work)[- ]?(visa )?sponsorship\b[^.]{0,30}\b(is |are |will )?(currently )?(not (be )?(available|provided|offered|possible|supported)|unavailable)/i,
  /\b(unable|not able|cannot|can ?not|can't|do not|don't|does not|doesn't|will not|won't|are not able|is not able)( to)?( currently)? (sponsor|offer( any)?( visa)? sponsorship|provide( any)?( visa)? sponsorship|support( visa)? sponsorship)\b/i,
  /\bwithout (the need for |requiring |needing |the need of )?(current or future |now or in the future |any |future )?(employer |visa |immigration |employment |company )?sponsorship\b/i,
  /\bno (visa|immigration|employment|work[- ]?visa|h-?1b) sponsorship\b/i,
  /\bsponsorship (is )?not (available|provided|offered)\b/i,
  /\b(now or in the future|currently or in the future)\b[^.]{0,30}\b(require|need)\b[^.]{0,20}\bsponsorship\b[^.]{0,40}\b(not eligible|ineligible|will not be considered|cannot be considered)/i,
];

// "Must be a U.S. citizen", clearances, "U.S. person" (export control), right to work.
const RESTRICTS = [
  /\b(must be|be) (a )?(u\.?s\.?|united states) citizens?\b/i,
  /\bu\.?s\.? citizenship (is )?(required|needed|mandatory)\b/i,
  /\b(only )?(u\.?s\.? citizens|green card holders)( (and|or) (green card holders|permanent residents|u\.?s\.? citizens))?( only| are eligible)\b/i,
  /\b(must be|requires|required to be|only|open to|restricted to|limited to)\b[^.]{0,40}\b(citizens?|nationals?) (or|and) (lawful |legal )?permanent residents?\b/i,
  /(?<!\b(?:not|never|n't)\s)\b(must be|must hold|must have|requires|required to (?:be|hold|have))\b[^.]{0,20}\b(a |an )?(lawful |legal )?(permanent residen(?:t|cy)|green card)( status)?\b/i,
  /\b(active|current|ability to obtain|eligible for|obtain and maintain) (a |an )?(u\.?s\.? )?(government |dod |secret |top secret |ts\/sci |security )+clearance\b/i,
  /\b(itar|export control)[^.]{0,80}\b(u\.?s\.? person|citizen|permanent resident)/i,
  /\b(require[sd]?|must be|only|eligib\w+|restricted to|limited to|open to)\b[^.]{0,60}\bu\.?s\.? persons?\b/i,
  /\bu\.?s\.? persons?\b[^.]{0,40}\b(only|required|status|as defined)\b/i,
  /\bmust (already )?have (the )?(full |existing |unrestricted )?right to work in (the )?(uk|united kingdom|eu|european union|canada|germany|ireland|the netherlands|netherlands)\b/i,
  /\b(must be|be) (a |an )?(canadian|british|uk|eu|german|dutch|irish) (citizen|national)s?\b/i,
  /\b(canadian|british|uk|eu|eea|german|dutch|irish) (citizens?|nationals?|citizenship)( (or|and) [^.]{0,30})?( only| required| is required)\b/i,
  // Export control: "authorization to receive technology ... without sponsorship for an export license".
  /\bexport (control )?(laws?|regulations)\b[^.]{0,60}\bwithout sponsorship for an export licen[cs]e\b/i,
];

// "We sponsor visas", "visa sponsorship available".
const OFFERS = [
  /\b(we|will|can|able to|happy to|do|does)\b[^.]{0,30}\bsponsor\b[^.]{0,30}\b(visas|visa|work permits?|h-?1bs?|immigration|relocation)\b/i,
  /\b(visa|immigration|work permit|h-?1b|blue card|skilled worker)[- ]?(sponsorship|support)\b[^.]{0,30}\b(is |are )?(available|provided|offered|possible)\b/i,
  /\b(offer|offers|provide|provides|including|includes|with|plus)\b[^.]{0,30}\b(visa|immigration|work permit|blue card) (sponsorship|support|assistance)\b/i,
  /\b(sponsorship|visa support) for (international|non-eu|non-uk) (candidates|applicants|hires)\b/i,
  /\bglobal talent stream\b/i,
];

// An offer counts only when nothing negates it just before ("We do not offer visa sponsorship").
const NEGATOR = /\b(not|no|never|unable|cannot|can't|won't|don't|doesn't|without|neither|nor)\b/i;
const RELOCATION = /\brelocation (package|support|assistance|bonus)\b/i;

export const MAX_POSTING = 20000;

/**
 * The whole sentence around a match, so the visitor sees it in context.
 *
 * :param text: The posting text.
 * :param index: Where the match starts.
 * :param length: The match length.
 * :return: The sentence, at most 300 characters.
 */
function sentenceAround(text, index, length) {
  // A sentence ends at ".", "!" or "?" followed by a space and a capital letter, or at a line
  // break. Abbreviations such as "U.S." do not end a sentence.
  const boundary = /(?<!\b[A-Z]\.[A-Z])(?<!\b[A-Z])[.!?]\s+(?=[A-Z0-9"“(])|\n/g;
  let start = Math.max(0, index - 300);
  let m;
  boundary.lastIndex = start;
  while ((m = boundary.exec(text)) && m.index < index) {
    start = m.index + m[0].length;
  }
  let end = Math.min(text.length, index + length + 300);
  boundary.lastIndex = index + length;
  const after = boundary.exec(text);
  if (after && after.index < end) {
    end = after.index + 1;
  }
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

/**
 * Find every sentence a list of patterns matches, once each.
 *
 * :param text: The posting text.
 * :param patterns: The regular expressions.
 * :param skip: Optional test that drops a match, given the text before it and the match.
 * :return: The quoted sentences.
 */
function quotes(text, patterns, skip) {
  const found = [];
  for (const re of patterns) {
    const m = re.exec(text);
    if (!m) {
      continue;
    }
    if (skip) {
      const before = text.slice(Math.max(0, text.lastIndexOf(".", m.index) + 1, m.index - 40), m.index);
      if (skip(before, m[0])) {
        continue;
      }
    }
    const quote = sentenceAround(text, m.index, m[0].length);
    if (!found.includes(quote)) {
      found.push(quote);
    }
  }
  return found;
}

/**
 * Check what a posting says about visa sponsorship and who may apply.
 *
 * :param text: The posting text, as pasted.
 * :return: {ok, verdict, headline, restricts, refuses, offers, relocation}. verdict is
 *   "restricted" (only citizens, residents or clearance holders), "refuses" (no
 *   sponsorship), "offers" (says it sponsors), or "silent" (says nothing either way).
 */
export function checkPosting(text) {
  const t = String(text || "").slice(0, MAX_POSTING);
  if (t.trim().length < 40) {
    return { ok: false, reason: "Paste the posting's full text: at least a few sentences." };
  }
  // "Clearance is a plus" or "beneficial but not required" does not limit who may apply.
  const restricts = quotes(t, RESTRICTS).filter((q) => !/\b(not required|preferred|a plus|nice to have|beneficial|bonus)\b/i.test(q));
  // "Without sponsorship for an export license" is export control, not a visa: RESTRICTS has it.
  const refuses = quotes(t, REFUSES).filter((q) => !/export licen[cs]e/i.test(q));
  // A duty such as "advise on visa sponsorship" is not an offer.
  const offers = quotes(t, OFFERS, (before, match) => NEGATOR.test(before) || NEGATOR.test(match) || /\badvis/i.test(before + match));
  const relocation = RELOCATION.test(t);
  let verdict = "silent";
  let headline = "The posting says nothing about visa sponsorship or citizenship. Check the employer's record, and ask the recruiter.";
  if (restricts.length) {
    verdict = "restricted";
    headline = "The posting limits who can apply (citizenship, permanent residence, clearance or existing right to work).";
  } else if (refuses.length) {
    verdict = "refuses";
    headline = "The posting says it will not sponsor a visa for this role.";
  } else if (offers.length) {
    verdict = "offers";
    headline = "The posting says it offers visa sponsorship or support.";
  }
  return {
    ok: true,
    verdict,
    headline,
    restricts,
    refuses,
    offers,
    relocation,
    note: "Read from the posting's own words by pattern matching. A recruiter can still say otherwise; this is not legal advice.",
  };
}
