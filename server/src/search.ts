/**
 * Minimal, dependency-free mirror of the client's token-prefix matcher
 * (app/src/domain/text.ts `matchesQuery`), kept standalone so the server has
 * zero npm dependencies and nothing to `npm install` on deployment. Records
 * already carry `searchTokens` computed on the client (which does the
 * Tamil-aware transliteration work), so the server only needs to compare
 * query tokens against that precomputed list.
 */
function normalize(s: string): string {
  return s.normalize('NFC').toLowerCase().trim();
}

function tokenize(s: string): string[] {
  return normalize(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 0);
}

export function matchesQuery(tokens: string[], query: string): boolean {
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return true;
  return qTokens.every((qt) => tokens.some((t) => t.startsWith(qt)));
}
