import type { BiblioRecord } from '../db/types';

export interface MarcSubfield {
  code: string;
  value: string;
}

export interface MarcField {
  tag: string;
  ind1: string;
  ind2: string;
  subfields: MarcSubfield[];
  /** Control fields (tag < '010') have raw data instead of subfields. */
  controlData?: string;
}

export interface MarcRecordLike {
  leader: string;
  fields: MarcField[];
}

function sub(field: MarcField, code: string): string | undefined {
  return field.subfields.find((s) => s.code === code)?.value;
}

function subAll(field: MarcField, code: string): string[] {
  return field.subfields.filter((s) => s.code === code).map((s) => s.value);
}

/** Builds a minimal, valid bibliographic MARC21 record for one catalogue title. */
export function biblioToMarcRecord(b: BiblioRecord): MarcRecordLike {
  const fields: MarcField[] = [];
  const languageCode = (b.language || 'eng').slice(0, 3);
  fields.push({ tag: '008', ind1: ' ', ind2: ' ', subfields: [], controlData: ''.padEnd(35, ' ') + languageCode.padEnd(3, ' ') });

  if (b.isbn) fields.push({ tag: '020', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: b.isbn }] });

  const mainAuthor = b.authors?.[0];
  if (mainAuthor) fields.push({ tag: '100', ind1: '1', ind2: ' ', subfields: [{ code: 'a', value: mainAuthor }] });

  const titleSubfields: MarcSubfield[] = [];
  if (b.titleEn || b.titleTa) titleSubfields.push({ code: 'a', value: b.titleEn || b.titleTa || '' });
  if (b.subtitleEn || b.subtitleTa) titleSubfields.push({ code: 'b', value: b.subtitleEn || b.subtitleTa || '' });
  if (mainAuthor) titleSubfields.push({ code: 'c', value: mainAuthor });
  fields.push({ tag: '245', ind1: '1', ind2: '0', subfields: titleSubfields });

  if (b.edition) fields.push({ tag: '250', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: b.edition }] });

  const pubSubfields: MarcSubfield[] = [];
  if (b.publisher) pubSubfields.push({ code: 'b', value: b.publisher });
  if (b.year) pubSubfields.push({ code: 'c', value: String(b.year) });
  if (pubSubfields.length) fields.push({ tag: '264', ind1: ' ', ind2: '1', subfields: pubSubfields });

  if (b.pages) fields.push({ tag: '300', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: `${b.pages} p.` }] });

  for (const extraAuthor of (b.authors ?? []).slice(1)) {
    fields.push({ tag: '700', ind1: '1', ind2: ' ', subfields: [{ code: 'a', value: extraAuthor }] });
  }
  if (b.translator) fields.push({ tag: '700', ind1: '1', ind2: ' ', subfields: [{ code: 'a', value: b.translator }, { code: 'e', value: 'translator' }] });

  for (const subject of b.subjects ?? []) {
    fields.push({ tag: '650', ind1: ' ', ind2: '0', subfields: [{ code: 'a', value: subject }] });
  }
  if (b.series) fields.push({ tag: '490', ind1: '0', ind2: ' ', subfields: [{ code: 'a', value: b.series }] });
  if (b.titleTa && b.titleEn) fields.push({ tag: '246', ind1: '1', ind2: ' ', subfields: [{ code: 'a', value: b.titleTa }] });
  if (b.notes) fields.push({ tag: '500', ind1: ' ', ind2: ' ', subfields: [{ code: 'a', value: b.notes }] });

  return { leader: '00000ncm a2200000   4500', fields };
}

/** Maps a parsed MARC record back onto a partial catalogue record, for import. */
export function marcRecordToBiblioInput(record: MarcRecordLike): Partial<BiblioRecord> {
  const result: Partial<BiblioRecord> = { authors: [], subjects: [], genreTags: [] };
  for (const field of record.fields) {
    if (field.tag === '245') {
      result.titleEn = sub(field, 'a');
      result.subtitleEn = sub(field, 'b');
    } else if (field.tag === '246') {
      result.titleTa = sub(field, 'a');
    } else if (field.tag === '100') {
      const a = sub(field, 'a');
      if (a) result.authors!.push(a);
    } else if (field.tag === '700') {
      const a = sub(field, 'a');
      const role = sub(field, 'e');
      if (a && role === 'translator') result.translator = a;
      else if (a) result.authors!.push(a);
    } else if (field.tag === '020') {
      result.isbn = sub(field, 'a')?.replace(/[^0-9Xx]/g, '');
    } else if (field.tag === '264' || field.tag === '260') {
      result.publisher = sub(field, 'b');
      const year = sub(field, 'c');
      if (year) result.year = parseInt(year.replace(/\D/g, ''), 10) || undefined;
    } else if (field.tag === '250') {
      result.edition = sub(field, 'a');
    } else if (field.tag === '300') {
      const pages = sub(field, 'a');
      if (pages) result.pages = parseInt(pages.replace(/\D/g, ''), 10) || undefined;
    } else if (field.tag === '650') {
      const a = sub(field, 'a');
      if (a) result.subjects!.push(a);
    } else if (field.tag === '490' || field.tag === '440') {
      result.series = sub(field, 'a');
    } else if (field.tag === '500') {
      result.notes = sub(field, 'a');
    }
  }
  if (!result.language) result.language = 'en';
  return result;
}

const MARCXML_NS = 'http://www.loc.gov/MARC21/slim';

export function serializeMarcXml(records: MarcRecordLike[]): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const recordXml = records
    .map((r) => {
      const fieldsXml = r.fields
        .map((f) => {
          if (f.controlData !== undefined) {
            return `<controlfield tag="${f.tag}">${esc(f.controlData)}</controlfield>`;
          }
          const subfieldsXml = f.subfields.map((s) => `<subfield code="${s.code}">${esc(s.value)}</subfield>`).join('');
          return `<datafield tag="${f.tag}" ind1="${f.ind1}" ind2="${f.ind2}">${subfieldsXml}</datafield>`;
        })
        .join('');
      return `<record><leader>${esc(r.leader)}</leader>${fieldsXml}</record>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><collection xmlns="${MARCXML_NS}">${recordXml}</collection>`;
}

export function parseMarcXml(xml: string): MarcRecordLike[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const recordEls = Array.from(doc.getElementsByTagName('record'));
  return recordEls.map((recordEl) => {
    const leader = recordEl.getElementsByTagName('leader')[0]?.textContent ?? ''.padEnd(24, ' ');
    const fields: MarcField[] = [];
    for (const el of Array.from(recordEl.children)) {
      if (el.tagName === 'controlfield') {
        fields.push({ tag: el.getAttribute('tag') ?? '', ind1: ' ', ind2: ' ', subfields: [], controlData: el.textContent ?? '' });
      } else if (el.tagName === 'datafield') {
        const subfields = Array.from(el.getElementsByTagName('subfield')).map((sf) => ({
          code: sf.getAttribute('code') ?? 'a',
          value: sf.textContent ?? '',
        }));
        fields.push({
          tag: el.getAttribute('tag') ?? '',
          ind1: el.getAttribute('ind1') ?? ' ',
          ind2: el.getAttribute('ind2') ?? ' ',
          subfields,
        });
      }
    }
    return { leader, fields };
  });
}

const FIELD_TERMINATOR = '\x1e';
const RECORD_TERMINATOR = '\x1d';
const SUBFIELD_DELIMITER = '\x1f';

/** Writes binary MARC21 (ISO 2709), mainly used to round-trip test the reader below. */
export function serializeIso2709(record: MarcRecordLike): string {
  const fieldData: string[] = [];
  const directory: string[] = [];
  let offset = 0;
  const sortedFields = [...record.fields].sort((a, b) => a.tag.localeCompare(b.tag));
  for (const field of sortedFields) {
    const raw =
      field.controlData !== undefined
        ? field.controlData + FIELD_TERMINATOR
        : field.ind1 + field.ind2 + field.subfields.map((s) => SUBFIELD_DELIMITER + s.code + s.value).join('') + FIELD_TERMINATOR;
    fieldData.push(raw);
    directory.push(field.tag + String(raw.length).padStart(4, '0') + String(offset).padStart(5, '0'));
    offset += raw.length;
  }
  const directoryStr = directory.join('') + FIELD_TERMINATOR;
  const baseAddress = 24 + directoryStr.length;
  const data = fieldData.join('') + RECORD_TERMINATOR;
  const totalLen = baseAddress + data.length;
  const leader =
    String(totalLen).padStart(5, '0') + record.leader.slice(5, 12) + String(baseAddress).padStart(5, '0') + record.leader.slice(17, 24).padEnd(7, ' ');
  return leader + directoryStr + data;
}

/** Reads binary MARC21 (ISO 2709) — the format older library systems typically export. */
export function parseIso2709(data: string): MarcRecordLike[] {
  const records: MarcRecordLike[] = [];
  let pos = 0;
  while (pos < data.length) {
    const recLenStr = data.slice(pos, pos + 5);
    if (!/^\d{5}$/.test(recLenStr)) break;
    const recLen = parseInt(recLenStr, 10);
    const recordData = data.slice(pos, pos + recLen);
    const leader = recordData.slice(0, 24);
    const baseAddress = parseInt(recordData.slice(12, 17), 10);
    const directory = recordData.slice(24, baseAddress - 1);
    const fields: MarcField[] = [];
    for (let i = 0; i < directory.length; i += 12) {
      const entry = directory.slice(i, i + 12);
      if (entry.length < 12) continue;
      const tag = entry.slice(0, 3);
      const len = parseInt(entry.slice(3, 7), 10);
      const start = parseInt(entry.slice(7, 12), 10);
      const raw = recordData.slice(baseAddress + start, baseAddress + start + len).replace(FIELD_TERMINATOR, '');
      if (tag < '010') {
        fields.push({ tag, ind1: ' ', ind2: ' ', subfields: [], controlData: raw });
      } else {
        const ind1 = raw[0] ?? ' ';
        const ind2 = raw[1] ?? ' ';
        const subfieldParts = raw.slice(2).split(SUBFIELD_DELIMITER).filter(Boolean);
        const subfields = subfieldParts.map((part) => ({ code: part[0], value: part.slice(1) }));
        fields.push({ tag, ind1, ind2, subfields });
      }
    }
    records.push({ leader, fields });
    pos += recLen;
    if (data[pos - 1] !== RECORD_TERMINATOR && recordData.indexOf(RECORD_TERMINATOR) === -1) {
      // tolerate missing terminator at end of truncated test fixtures
    }
  }
  return records;
}
