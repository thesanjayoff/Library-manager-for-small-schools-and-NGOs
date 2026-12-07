import Sanscript from '@indic-transliteration/sanscript';

/** Tamil-aware collator used everywhere a list of titles/names is sorted for display. */
export const tamilCollator = new Intl.Collator('ta', { sensitivity: 'base', numeric: true });
export const englishCollator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

const TAMIL_RANGE = /[஀-௿]/;

export function hasTamil(text: string | undefined | null): boolean {
  return !!text && TAMIL_RANGE.test(text);
}

/**
 * Sort comparator that picks the right collator per-item based on script, so a
 * mixed Tamil/English catalogue still sorts each script correctly and groups
 * Tamil titles together using proper Tamil letter order (அ, ஆ, இ ... not Unicode
 * code-point order, which would scatter them incorrectly).
 */
export function compareTitles(a: string | undefined, b: string | undefined): number {
  const sa = a ?? '';
  const sb = b ?? '';
  if (hasTamil(sa) && hasTamil(sb)) return tamilCollator.compare(sa, sb);
  if (hasTamil(sa) !== hasTamil(sb)) return hasTamil(sa) ? 1 : -1; // Tamil after English by convention; flip if desired
  return englishCollator.compare(sa, sb);
}

/** Best-effort Tamil -> romanized (ITRANS) conversion, used to build search tokens. */
export function tamilToRoman(text: string): string {
  try {
    return Sanscript.t(text, 'tamil', 'itrans').toLowerCase();
  } catch {
    return '';
  }
}

/** English-letters-in -> Tamil-script-out, used by the manual-entry transliteration helper. */
export function romanToTamil(text: string): string {
  try {
    return Sanscript.t(text, 'itrans', 'tamil');
  } catch {
    return text;
  }
}

/** Several plausible Tamil renderings for one romanized input, for a suggestion list. */
export function romanToTamilSuggestions(text: string): string[] {
  const results = new Set<string>();
  for (const scheme of ['itrans', 'hk', 'optitrans'] as const) {
    try {
      const out = Sanscript.t(text, scheme, 'tamil');
      if (out && out !== text) results.add(out);
    } catch {
      // ignore scheme failures
    }
  }
  return Array.from(results);
}

function stripDiacritics(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

export function normalizeForSearch(s: string): string {
  return stripDiacritics(s.normalize('NFC')).toLowerCase().trim();
}

/** Splits on whitespace and common punctuation, keeping Tamil/Latin word chars. */
export function tokenize(s: string): string[] {
  return normalizeForSearch(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 0);
}

/**
 * Builds the flat token list stored on a record for offline search: raw tokens
 * from every text field, plus romanized tokens for any Tamil field so a search
 * typed in English letters still finds Tamil-titled books, and vice versa isn't
 * needed because Tamil fields are matched directly.
 */
export function buildSearchTokens(fields: Array<string | undefined | null>): string[] {
  const tokens = new Set<string>();
  for (const field of fields) {
    if (!field) continue;
    for (const t of tokenize(field)) tokens.add(t);
    if (hasTamil(field)) {
      const roman = tamilToRoman(field);
      for (const t of tokenize(roman)) tokens.add(t);
    }
  }
  return Array.from(tokens);
}

/** Token-prefix match: true if every query token is a prefix of some stored token. */
export function matchesQuery(tokens: string[], query: string): boolean {
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return true;
  return qTokens.every((qt) => tokens.some((t) => t.startsWith(qt)));
}
