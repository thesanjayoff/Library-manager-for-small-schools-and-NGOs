import { describe, expect, it } from 'vitest';
import { buildSearchTokens, compareTitles, matchesQuery, romanToTamil, tamilToRoman } from './text';

describe('text utils', () => {
  it('builds romanized tokens for Tamil fields so English-typed search matches', () => {
    const tokens = buildSearchTokens(['புத்தகம்', 'The Book']);
    expect(tokens).toContain('the');
    expect(tokens).toContain('book');
    expect(tokens.some((t) => t.includes('dh') || t.includes('p'))).toBe(true);
  });

  it('matchesQuery is a prefix match over tokens', () => {
    const tokens = buildSearchTokens(['Panchatantra Tales', 'பஞ்சதந்திரம்']);
    expect(matchesQuery(tokens, 'panch')).toBe(true);
    expect(matchesQuery(tokens, 'zzz')).toBe(false);
  });

  it('sorts Tamil titles with Tamil collation, not raw code points', () => {
    const titles = ['ஆமை', 'அணில்', 'இலை'];
    const sorted = [...titles].sort(compareTitles);
    expect(sorted).toEqual(['அணில்', 'ஆமை', 'இலை']);
  });

  it('round-trips roughly through transliteration', () => {
    const tamil = romanToTamil('puththagam');
    expect(tamil).toMatch(/[஀-௿]/);
    const roman = tamilToRoman(tamil);
    expect(roman.length).toBeGreaterThan(0);
  });
});
