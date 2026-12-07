import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import { useDb } from '../context/DbContext';
import { BarcodeScanner } from '../components/BarcodeScanner';
import { finishStocktake, findWeedingCandidates, scanDuringStocktake, startStocktake, type StocktakeReport } from '../domain/stocktake';
import type { Stocktake } from '../db/types';

export function StocktakePage() {
  const { t } = useTranslation();
  const db = useDb();
  const [active, setActive] = useState<Stocktake | null>(null);
  const [shelfScope, setShelfScope] = useState('');
  const [report, setReport] = useState<StocktakeReport | null>(null);

  const scans = useLiveQuery(() => (active ? db.stocktakeScans.where({ stocktakeId: active.id }).toArray() : []), [db, active]);
  const pastStocktakes = useLiveQuery(() => db.stocktakes.where('status').equals('completed').toArray(), [db]);
  const weeding = useLiveQuery(() => findWeedingCandidates(db), [db]);

  async function start() {
    const stocktake = await startStocktake(db, shelfScope || undefined);
    setActive(stocktake);
    setReport(null);
  }

  async function handleScan(barcode: string) {
    if (!active) return;
    await scanDuringStocktake(db, active.id, barcode);
  }

  async function finish() {
    if (!active) return;
    const r = await finishStocktake(db, active.id);
    setReport(r);
    setActive(null);
  }

  const counts = { found: 0, misshelved: 0, unknown: 0, duplicate: 0 };
  for (const s of scans ?? []) counts[s.result]++;

  return (
    <div className="stack">
      <h1>{t('nav.stocktake')}</h1>

      {!active && !report && (
        <div className="card stack">
          <p>Walk the shelf and scan every book. Works fully offline.</p>
          <div className="field">
            <label htmlFor="shelfScope">Shelf (optional — leave blank for the whole library)</label>
            <input id="shelfScope" value={shelfScope} onChange={(e) => setShelfScope(e.target.value)} placeholder="e.g. A1" />
          </div>
          <button type="button" className="primary" onClick={start}>
            Start stocktake
          </button>
        </div>
      )}

      {active && (
        <div className="card stack">
          <h2>Scanning {active.shelfScope ?? 'all shelves'}…</h2>
          <BarcodeScanner label={t('catalogue.barcode')} onDetected={handleScan} autoFocus />
          <div className="row">
            <span className="badge available">Found: {counts.found}</span>
            <span className="badge reserved">Misshelved: {counts.misshelved}</span>
            <span className="badge lost">Unknown: {counts.unknown}</span>
            <span className="badge withdrawn">Duplicate scans: {counts.duplicate}</span>
          </div>
          <button type="button" className="primary" onClick={finish}>
            Finish stocktake
          </button>
        </div>
      )}

      {report && (
        <div className="card stack">
          <h2>Stocktake report</h2>
          <div className="row">
            <span className="badge available">Found: {report.found}</span>
            <span className="badge reserved">Misshelved: {report.misshelved}</span>
            <span className="badge lost">Unknown: {report.unknown}</span>
          </div>
          <h3>Missing ({report.missing.length})</h3>
          <ul>
            {report.missing.map((m) => (
              <li key={m.itemId}>
                {m.title} ({m.barcode})
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card">
        <h2>Past stocktakes</h2>
        <ul>
          {(pastStocktakes ?? []).map((s) => (
            <li key={s.id}>
              {dayjs(s.startedAt).format('D MMM YYYY')} — {s.shelfScope ?? 'all shelves'}: {s.summary?.found} found, {s.summary?.missing} missing
            </li>
          ))}
        </ul>
      </div>

      <div className="card">
        <h2>Weeding suggestions</h2>
        <ul>
          {(weeding ?? []).slice(0, 20).map((w) => (
            <li key={w.itemId}>
              {w.title} — {w.reason.replace(/_/g, ' ')}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
