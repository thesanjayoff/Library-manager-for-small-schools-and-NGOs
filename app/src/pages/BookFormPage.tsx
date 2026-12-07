import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { useDb } from '../context/DbContext';
import { useAuth } from '../context/AuthContext';
import { BarcodeScanner } from '../components/BarcodeScanner';
import { addItem, createBiblio, findDuplicateCandidates, nextAccessionNumber, nextInternalCode, updateBiblio, type DuplicateCandidate } from '../domain/catalogue';
import { browserFetcher, lookupIsbn, type NormalizedMetadata } from '../domain/metadata';
import { romanToTamilSuggestions } from '../domain/text';
import type { AgeBand } from '../db/types';

const AGE_BANDS: AgeBand[] = ['early_reader', '6_8', '9_12', 'teens', 'adult', 'all_ages'];

export function BookFormPage() {
  const { t } = useTranslation();
  const db = useDb();
  const { currentStaff } = useAuth();
  const navigate = useNavigate();
  const { id } = useParams();
  const isEdit = !!id;

  const [titleEn, setTitleEn] = useState('');
  const [titleTa, setTitleTa] = useState('');
  const [tamilSuggestions, setTamilSuggestions] = useState<string[]>([]);
  const [authors, setAuthors] = useState('');
  const [publisher, setPublisher] = useState('');
  const [year, setYear] = useState('');
  const [isbn, setIsbn] = useState('');
  const [language, setLanguage] = useState('en');
  const [subjects, setSubjects] = useState('');
  const [ageBand, setAgeBand] = useState<AgeBand | ''>('');
  const [shelfLocation, setShelfLocation] = useState('');
  const [barcode, setBarcode] = useState('');

  const [lookupStatus, setLookupStatus] = useState<'idle' | 'loading' | 'found' | 'not_found'>('idle');
  const [lookupResult, setLookupResult] = useState<NormalizedMetadata | null>(null);
  const [duplicates, setDuplicates] = useState<DuplicateCandidate[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isEdit && id) {
      db.biblios.get(id).then((b) => {
        if (!b) return;
        setTitleEn(b.titleEn ?? '');
        setTitleTa(b.titleTa ?? '');
        setAuthors(b.authors.join(', '));
        setPublisher(b.publisher ?? '');
        setYear(b.year ? String(b.year) : '');
        setIsbn(b.isbn ?? '');
        setLanguage(b.language);
        setSubjects(b.subjects.join(', '));
        setAgeBand(b.ageBand ?? '');
        setShelfLocation(b.shelfLocation ?? '');
      });
    }
  }, [db, id, isEdit]);

  async function handleIsbnScanned(code: string) {
    setIsbn(code);
    setLookupStatus('loading');
    const result = await lookupIsbn(db, code, { fetcher: browserFetcher });
    setLookupResult(result);
    setLookupStatus(result.found ? 'found' : 'not_found');
    if (result.found) {
      if (result.titleEn) setTitleEn(result.titleEn);
      if (result.authors) setAuthors(result.authors.join(', '));
      if (result.publisher) setPublisher(result.publisher);
      if (result.year) setYear(String(result.year));
      if (result.language) setLanguage(result.language);
    }
    const dups = await findDuplicateCandidates(db, { titleEn: result.titleEn ?? titleEn, titleTa, isbn: code, authors: [] });
    setDuplicates(dups);
  }

  function handleTamilHelperInput(value: string) {
    setTamilSuggestions(value ? romanToTamilSuggestions(value) : []);
  }

  async function checkDuplicatesNow() {
    const dups = await findDuplicateCandidates(db, { titleEn, titleTa, isbn, authors: authors.split(',').map((a) => a.trim()).filter(Boolean) });
    setDuplicates(dups);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const data = {
      titleEn: titleEn || undefined,
      titleTa: titleTa || undefined,
      authors: authors.split(',').map((a) => a.trim()).filter(Boolean),
      publisher: publisher || undefined,
      year: year ? parseInt(year, 10) : undefined,
      isbn: isbn || undefined,
      language,
      subjects: subjects.split(',').map((s) => s.trim()).filter(Boolean),
      genreTags: [],
      ageBand: ageBand || undefined,
      shelfLocation: shelfLocation || undefined,
    };

    if (isEdit && id) {
      await updateBiblio(db, id, data, currentStaff?.id);
      navigate(`/catalogue/${id}`);
      return;
    }

    const biblio = await createBiblio(db, data, currentStaff?.id);
    if (!isbn) {
      const internalCode = await nextInternalCode(db, language);
      await db.biblios.update(biblio.id, { internalCode });
    }
    if (barcode) {
      const accessionNumber = await nextAccessionNumber(db);
      await addItem(
        db,
        { biblioId: biblio.id, barcode, accessionNumber, shelfLocation: shelfLocation || undefined, acquisitionSource: 'purchase', status: 'available', itemType: 'standard' },
        currentStaff?.id,
      );
    }
    setSaving(false);
    navigate(`/catalogue/${biblio.id}`);
  }

  return (
    <div className="stack">
      <h1>{isEdit ? t('common.edit') : t('catalogue.addBook')}</h1>

      {!isEdit && (
        <div className="card">
          <h2>{t('catalogue.scanIsbn')}</h2>
          <BarcodeScanner label={t('catalogue.isbn')} onDetected={handleIsbnScanned} autoFocus />
          {lookupStatus === 'loading' && <p>{t('catalogue.lookingUp')}</p>}
          {lookupStatus === 'found' && lookupResult && <p>✅ {t('catalogue.foundOnline', { source: lookupResult.source })}</p>}
          {lookupStatus === 'not_found' && <p>ℹ️ {t('catalogue.notFoundOnline')}</p>}
          {duplicates.length > 0 && (
            <div role="alert" style={{ background: '#fdeede', padding: 12, borderRadius: 8 }}>
              <strong>{t('catalogue.duplicateWarning')}</strong>
              <ul>
                {duplicates.map((d) => (
                  <li key={d.biblio.id}>
                    {d.biblio.titleEn ?? d.biblio.titleTa} ({Math.round(d.score * 100)}% match — {d.reason})
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <form className="card stack" onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="titleEn">{t('catalogue.titleEn')}</label>
          <input id="titleEn" value={titleEn} onChange={(e) => setTitleEn(e.target.value)} onBlur={checkDuplicatesNow} />
        </div>
        <div className="field">
          <label htmlFor="titleTa">{t('catalogue.titleTa')}</label>
          <input
            id="titleTa"
            value={titleTa}
            onChange={(e) => {
              setTitleTa(e.target.value);
              handleTamilHelperInput(e.target.value);
            }}
            onBlur={checkDuplicatesNow}
          />
          {tamilSuggestions.length > 0 && (
            <div className="row" style={{ marginTop: 6 }}>
              <span style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>{t('catalogue.transliterationHelp')}:</span>
              {tamilSuggestions.map((s) => (
                <button key={s} type="button" className="ghost" style={{ minHeight: 36, padding: '4px 10px' }} onClick={() => { setTitleTa(s); setTamilSuggestions([]); }}>
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="field">
          <label htmlFor="authors">{t('catalogue.authors')}</label>
          <input id="authors" value={authors} onChange={(e) => setAuthors(e.target.value)} placeholder="Comma-separated" />
        </div>
        <div className="row">
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="publisher">{t('catalogue.publisher')}</label>
            <input id="publisher" value={publisher} onChange={(e) => setPublisher(e.target.value)} />
          </div>
          <div className="field" style={{ width: 120 }}>
            <label htmlFor="year">{t('catalogue.year')}</label>
            <input id="year" value={year} onChange={(e) => setYear(e.target.value)} inputMode="numeric" />
          </div>
        </div>
        <div className="row">
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="isbn">{t('catalogue.isbn')}</label>
            <input id="isbn" value={isbn} onChange={(e) => setIsbn(e.target.value)} />
          </div>
          <div className="field" style={{ width: 160 }}>
            <label htmlFor="language">{t('catalogue.language')}</label>
            <select id="language" value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="en">English</option>
              <option value="ta">Tamil</option>
              <option value="ta-en">Tamil + English</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="subjects">{t('catalogue.subjects')}</label>
          <input id="subjects" value={subjects} onChange={(e) => setSubjects(e.target.value)} placeholder="Comma-separated" />
        </div>
        <div className="row">
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="ageBand">{t('catalogue.ageBand')}</label>
            <select id="ageBand" value={ageBand} onChange={(e) => setAgeBand(e.target.value as AgeBand)}>
              <option value="">—</option>
              {AGE_BANDS.map((band) => (
                <option key={band} value={band}>
                  {band.replace('_', '–')}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="shelfLocation">{t('catalogue.shelfLocation')}</label>
            <input id="shelfLocation" value={shelfLocation} onChange={(e) => setShelfLocation(e.target.value)} />
          </div>
        </div>

        {!isEdit && (
          <div className="field">
            <label htmlFor="barcode">{t('catalogue.barcode')}</label>
            <BarcodeScanner label={t('catalogue.barcode')} onDetected={setBarcode} />
            {barcode && <p>✅ {barcode}</p>}
          </div>
        )}

        <button type="submit" className="primary" disabled={saving}>
          {t('common.save')}
        </button>
      </form>
    </div>
  );
}
