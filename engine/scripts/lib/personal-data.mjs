// Personal data that ingest must show a person before it is committed: e-mail addresses and phone numbers.
// Used by `aik ingest scan` only. lint-kb does not flag it, on purpose: it runs in CI on every pull request, and a team's pages
// legitimately name an owner's address or a support line, so a rule there would block pull requests over text a person has already judged.
// The scan is a prompt for a person to look, not a verdict: it reports where and what kind, never the value.

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// not a person: a mailbox nobody reads, a documentation domain, the ssh user of a git URL (git@github.com:org/repo.git)
const NOT_PERSONAL_LOCAL = /^(?:git|noreply|no-reply|donotreply|do-not-reply|nobody)$|^\d+\+.+$/i; // 12345+name@users.noreply.github.com is the last form
const NOT_PERSONAL_DOMAIN = /(?:^|\.)(?:example\.(?:com|org|net)|example|invalid|localhost|test)$|(?:^|\.)noreply\.github\.com$/i;

// things that look like digits but are not phone numbers: masked (same length) before the phone patterns run
const MASKS = [
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, // UUID
  /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, // IPv4 with an optional port
  /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?)?\b/g, // ISO date and time
  /\b(?=[0-9]*[a-f])[0-9a-f]{7,64}\b/gi, // commit hashes and digests (all digits is not a hash)
  /\b(?!\d{3}\.\d{3}\.\d{4}\b)\d+(?:\.\d+){2,}(?:[-+][0-9A-Za-z.-]+)?\b/g, // version numbers (555.123.4567 is a phone number)
];
const BEFORE = '(?<![\\w.:/#@-])';
const AFTER = '(?![\\w@]|[-.]\\d)';
const PHONE = [
  new RegExp(`${BEFORE}\\+\\d[\\d ().-]{7,19}\\d${AFTER}`, 'g'), // +country code
  new RegExp(`${BEFORE}\\(\\d{2,4}\\)[ .-]?\\d{2,4}(?:[ .-]\\d{2,4}){1,3}${AFTER}`, 'g'), // (area) number
  new RegExp(`${BEFORE}\\d{2,4}(?:[ -]\\d{2,4}){2,4}${AFTER}`, 'g'), // groups with spaces or dashes
  new RegExp(`${BEFORE}\\d{3}\\.\\d{3}\\.\\d{4}${AFTER}`, 'g'), // 555.123.4567
  new RegExp(`${BEFORE}0\\d{9,10}${AFTER}`, 'g'), // national number with its leading 0, no separators
];

const digitsOf = (s) => s.replace(/\D/g, '').length;

/** The kinds of personal data on one line: 'email address' and/or 'phone number'. The values are not returned. */
export function personalDataKinds(line) {
  const kinds = [];
  for (const m of line.matchAll(EMAIL)) {
    const at = m[0].lastIndexOf('@');
    if (!NOT_PERSONAL_LOCAL.test(m[0].slice(0, at)) && !NOT_PERSONAL_DOMAIN.test(m[0].slice(at + 1))) { kinds.push('email address'); break; }
  }
  let masked = line.replace(EMAIL, (s) => ' '.repeat(s.length));
  for (const re of MASKS) masked = masked.replace(re, (s) => ' '.repeat(s.length));
  if (PHONE.some((re) => [...masked.matchAll(re)].some((m) => { const n = digitsOf(m[0]); return n >= 9 && n <= 15; }))) kinds.push('phone number');
  return kinds;
}
