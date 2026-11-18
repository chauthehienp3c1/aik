import { SECRET_PATTERNS } from '../secrets.mjs';

/** Inventory-only: also matches empty user (:password@host). secrets.mjs:11 requires non-empty user — do not change that file. */
export const URL_USERINFO = /[a-z][a-z0-9+.-]*:\/\/(?:[^\s/:@]+:[^\s/@]+@|:[^\s/@]+@)/i;

const URL_USERINFO_REPLACE = /([a-z][a-z0-9+.-]*:\/\/)(?:[^\s/:@]+:[^\s/@]+@|:[^\s/@]+@)/gi;

const SUBSTRING_SENSITIVE = [
  'password', 'passwd', 'passphrase', 'secret', 'credential', 'privatekey', 'apikey',
  'signing', 'keystore', 'truststore',
];

const SEGMENT_SENSITIVE = new Set([
  'password', 'passwd', 'pwd', 'passphrase', 'secret', 'credential', 'privatekey', 'apikey',
  'signing', 'keystore', 'truststore', 'token', 'auth', 'salt', 'dsn', 'cert', 'jwk',
]);

/** Keys whose values may be non-secret URLs without userinfo (issuer-uri, token-uri, …). */
const KEY_URI_EXCEPTION = /(?:^|[._-])(token[-_]?uri|tokenuri|token[-_]?url|issuer[-_]?uri|jwk[-_]?set[-_]?uri|auth[-_]?url)(?:$|[._-])/i;

export function splitKeySegments(key) {
  const segments = [];
  for (const part of String(key).split(/[._\-/]+/)) {
    if (!part) continue;
    const humps = part.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/\s+/);
    for (const h of humps) if (h) segments.push(h.toLowerCase());
  }
  return segments;
}

export function isUriExceptionKey(key) {
  const k = String(key).toLowerCase();
  if (k.includes('keyboard') || k.includes('monkey')) return true;
  return KEY_URI_EXCEPTION.test(k);
}

/** True when the key name itself implies redaction (value may still be kept for URI exception keys if safe). */
export function secretKeyName(key) {
  if (key == null || key === '') return false;
  if (isUriExceptionKey(key)) return false;
  const k = String(key).toLowerCase();
  if (/private[-_.]?key/.test(k)) return true;
  if (/api[-_.]?key/.test(k)) return true;
  for (const s of SUBSTRING_SENSITIVE) {
    if (k.includes(s)) return true;
  }
  for (const seg of splitKeySegments(key)) {
    if (!SEGMENT_SENSITIVE.has(seg)) continue;
    if (seg === 'token' && isUriExceptionKey(key)) continue;
    return true;
  }
  return false;
}

/** Run .test safely; SECRET_PATTERNS in secrets.mjs use /i only (no g/y) — see secrets.mjs:3-12. */
export function patternTest(re, text) {
  if (re.global || re.sticky) re.lastIndex = 0;
  return re.test(text);
}

function valueHasUrlUserinfo(s) {
  return patternTest(URL_USERINFO, s);
}

export function mustRedactValue(key, value) {
  if (value == null || value === '') return true;
  const s = String(value);
  for (const [re] of SECRET_PATTERNS) if (patternTest(re, s)) return true;
  if (valueHasUrlUserinfo(s)) return true;
  if (key != null && secretKeyName(key)) {
    if (isUriExceptionKey(key) && !valueHasUrlUserinfo(s) && /^https?:\/\//i.test(s.trim())) return false;
    return true;
  }
  return false;
}

export function scrubUrlUserinfo(value) {
  const s = String(value);
  if (!valueHasUrlUserinfo(s)) return s;
  return s.replace(URL_USERINFO_REPLACE, '$1');
}

/** Drop or replace values that must not appear in inventory JSON. */
export function safeScalar(key, value) {
  if (mustRedactValue(key, value)) return null;
  let s = String(value).trim();
  s = scrubUrlUserinfo(s);
  if (mustRedactValue(key, s)) return null;
  if (s.length > 200) return `${s.slice(0, 197)}...`;
  return s;
}

export function lineHasSecret(text) {
  for (const [re] of SECRET_PATTERNS) if (patternTest(re, text)) return true;
  return valueHasUrlUserinfo(text);
}

/** Default segment inside ${VAR:default}; redact when VAR or parent key is sensitive. */
export function safePlaceholderDefault(varName, defaultPart, keyContext) {
  if (defaultPart == null || defaultPart === '') return null;
  if (mustRedactValue(varName, defaultPart) || mustRedactValue(keyContext, defaultPart)) return null;
  if (secretKeyName(varName) || secretKeyName(keyContext)) return null;
  return safeScalar(keyContext ? `${keyContext}.${varName}` : varName, defaultPart);
}