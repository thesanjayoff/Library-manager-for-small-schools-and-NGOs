import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDb } from '../context/DbContext';
import { useAuth } from '../context/AuthContext';
import {
  autoMapColumns,
  buildAccessionRegister,
  buildImportPreview,
  exportBibliosToCsv,
  exportBibliosToExcel,
  parseCsv,
  parseExcel,
  BIBLIO_IMPORT_FIELDS,
  type ColumnMapping,
  type MappedImportRow,
  type ParsedRow,
} from '../domain/importExport';
import { biblioToMarcRecord, serializeMarcXml } from '../domain/marc';
import { createBiblio, addItem, nextAccessionNumber } from '../domain/catalogue';

function downloadFile(filename: string, content: string | ArrayBuffer, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ImportExportPage() {
  const { t } = useTranslation();
  const db = useDb();
  const { currentStaff } = useAuth();
  const fileInput = useRef<HTMLInputElement>(null);

  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [preview, setPreview] = useState<MappedImportRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<string | null>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    let parsed: { headers: string[]; rows: ParsedRow[] };
    if (file.name.endsWith('.csv')) {
      parsed = parseCsv(await file.text());
    } else {
      parsed = await parseExcel(await file.arrayBuffer());
    }
    setHeaders(parsed.headers);
    setRows(parsed.rows);
    const autoMapping = autoMapColumns(parsed.headers);
    setMapping(autoMapping);
    setPreview(await buildImportPreview(db, parsed.rows, autoMapping));
    setImportSummary(null);
  }

  async function updateMapping(header: string, field: string) {
    const next = { ...mapping, [header]: field || null };
    setMapping(next);
    setPreview(await buildImportPreview(db, rows, next));
  }

  async function commitImport() {
    setImporting(true);
    let created = 0;
    let skipped = 0;
    for (const row of preview) {
      if (row.errors.length > 0 || row.duplicateOf) {
        skipped++;
        continue;
      }
      const biblio = await createBiblio(
        db,
        {
          titleEn: row.biblio.titleEn,
          titleTa: row.biblio.titleTa,
          authors: row.biblio.authors ?? [],
          publisher: row.biblio.publisher,
          year: row.biblio.year,
          isbn: row.biblio.isbn,
          language: row.biblio.language ?? 'en',
          subjects: row.biblio.subjects ?? [],
          genreTags: [],
          pages: row.biblio.pages,
        },
        currentStaff?.id,
      );
      if (row.item.barcode) {
        const accessionNumber = row.item.accessionNumber ?? (await nextAccessionNumber(db));
        await addItem(
          db,
          {
            biblioId: biblio.id,
            barcode: row.item.barcode,
            accessionNumber,
            shelfLocation: row.item.shelfLocation,
            price: row.item.price,
            acquisitionSource: row.item.acquisitionSource ?? 'purchase',
            donorName: row.item.donorName,
            status: 'available',
            itemType: 'standard',
          },
          currentStaff?.id,
        );
      }
      created++;
    }
    setImportSummary(`Imported ${created} titles. Skipped ${skipped} rows (errors or likely duplicates).`);
    setImporting(false);
    setRows([]);
    setPreview([]);
    if (fileInput.current) fileInput.current.value = '';
  }

  async function handleExportCsv() {
    const biblios = await db.biblios.filter((b) => !b.deletedAt).toArray();
    const items = await db.items.filter((i) => !i.deletedAt).toArray();
    const byBiblio = new Map<string, typeof items>();
    for (const item of items) byBiblio.set(item.biblioId, [...(byBiblio.get(item.biblioId) ?? []), item]);
    downloadFile('noolagam-catalogue.csv', exportBibliosToCsv(biblios, byBiblio), 'text/csv');
  }

  async function handleExportExcel() {
    const biblios = await db.biblios.filter((b) => !b.deletedAt).toArray();
    const items = await db.items.filter((i) => !i.deletedAt).toArray();
    const byBiblio = new Map<string, typeof items>();
    for (const item of items) byBiblio.set(item.biblioId, [...(byBiblio.get(item.biblioId) ?? []), item]);
    const buffer = await exportBibliosToExcel(biblios, byBiblio);
    downloadFile('noolagam-catalogue.xlsx', buffer, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  async function handleExportMarcXml() {
    const biblios = await db.biblios.filter((b) => !b.deletedAt).toArray();
    const xml = serializeMarcXml(biblios.map(biblioToMarcRecord));
    downloadFile('noolagam-catalogue.marcxml', xml, 'application/marcxml+xml');
  }

  async function handleExportAccessionRegister() {
    const biblios = await db.biblios.filter((b) => !b.deletedAt).toArray();
    const items = await db.items.filter((i) => !i.deletedAt).toArray();
    const register = buildAccessionRegister(new Map(biblios.map((b) => [b.id, b])), items);
    const csv = ['Accession No,Barcode,Title,Author,Source,Donor,Price,Date Added', ...register.map((r) => [r.accessionNumber, r.barcode, `"${r.title}"`, `"${r.author}"`, r.acquisitionSource, r.donorName ?? '', r.price ?? '', r.dateAdded].join(','))].join('\n');
    downloadFile('accession-register.csv', csv, 'text/csv');
  }

  return (
    <div className="stack">
      <h1>{t('nav.importExport')}</h1>

      <div className="card stack">
        <h2>{t('common.import')}</h2>
        <p>Upload a CSV or Excel file from your existing register, then map columns and preview before anything is saved.</p>
        <input ref={fileInput} type="file" accept=".csv,.xlsx,.xls" onChange={handleFile} />

        {headers.length > 0 && (
          <div className="stack">
            <h3>Map columns</h3>
            {headers.map((header) => (
              <div key={header} className="row">
                <span style={{ width: 200 }}>{header}</span>
                <select value={mapping[header] ?? ''} onChange={(e) => updateMapping(header, e.target.value)}>
                  <option value="">— ignore —</option>
                  {BIBLIO_IMPORT_FIELDS.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}

            <h3>
              Preview ({preview.filter((r) => r.errors.length === 0 && !r.duplicateOf).length} ready, {preview.filter((r) => r.errors.length > 0).length} with errors,{' '}
              {preview.filter((r) => r.duplicateOf).length} likely duplicates)
            </h3>
            <div style={{ maxHeight: 300, overflowY: 'auto' }}>
              {preview.slice(0, 50).map((row) => (
                <div key={row.rowNumber} className="row" style={{ borderTop: '1px solid var(--color-border)', padding: '4px 0' }}>
                  <span style={{ width: 40 }}>#{row.rowNumber}</span>
                  <span style={{ flex: 1 }}>{row.biblio.titleEn ?? row.biblio.titleTa ?? '(no title)'}</span>
                  {row.errors.length > 0 && <span style={{ color: 'var(--color-danger)' }}>{row.errors.join('; ')}</span>}
                  {row.duplicateOf && <span style={{ color: 'var(--color-warning)' }}>possible duplicate</span>}
                </div>
              ))}
            </div>
            <button type="button" className="primary" disabled={importing} onClick={commitImport}>
              Import {preview.filter((r) => r.errors.length === 0 && !r.duplicateOf).length} titles
            </button>
          </div>
        )}
        {importSummary && <p>{importSummary}</p>}
      </div>

      <div className="card stack">
        <h2>{t('common.export')}</h2>
        <div className="row">
          <button type="button" className="secondary" onClick={handleExportCsv}>
            Export CSV
          </button>
          <button type="button" className="secondary" onClick={handleExportExcel}>
            Export Excel
          </button>
          <button type="button" className="secondary" onClick={handleExportMarcXml}>
            Export MARCXML
          </button>
          <button type="button" className="secondary" onClick={handleExportAccessionRegister}>
            Accession register (CSV)
          </button>
        </div>
      </div>
    </div>
  );
}
