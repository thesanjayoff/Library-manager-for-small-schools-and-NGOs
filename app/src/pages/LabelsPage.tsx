import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { useDb } from '../context/DbContext';
import { buildItemLabel, buildMemberCard, LABEL_SHEET_LAYOUTS, paginateLabels, type ItemLabelData, type MemberCardData } from '../domain/labels';
import { BarcodeSvg } from '../components/BarcodeSvg';
import './LabelsPage.css';

export function LabelsPage() {
  const { t } = useTranslation();
  const db = useDb();
  const [layoutId, setLayoutId] = useState(LABEL_SHEET_LAYOUTS[1].id);
  const [mode, setMode] = useState<'items' | 'members'>('items');

  const layout = LABEL_SHEET_LAYOUTS.find((l) => l.id === layoutId)!;

  const itemLabels = useLiveQuery(async () => {
    const items = await db.items.filter((i) => !i.deletedAt).toArray();
    const labels: ItemLabelData[] = [];
    for (const item of items) {
      const biblio = await db.biblios.get(item.biblioId);
      if (biblio) labels.push(buildItemLabel(biblio, item));
    }
    return labels;
  }, [db]);

  const memberCards = useLiveQuery(async () => {
    const members = await db.members.filter((m) => !m.deletedAt && m.status === 'active').toArray();
    return members.map(buildMemberCard);
  }, [db]);

  const pages = mode === 'items' ? paginateLabels(itemLabels ?? [], layout) : paginateLabels(memberCards ?? [], layout);

  return (
    <div className="stack">
      <div className="no-print spread">
        <h1>{t('nav.labels')}</h1>
        <button type="button" className="primary" onClick={() => window.print()}>
          {t('common.print')}
        </button>
      </div>

      <div className="no-print card row">
        <label>
          <input type="radio" name="mode" checked={mode === 'items'} onChange={() => setMode('items')} /> Item labels
        </label>
        <label>
          <input type="radio" name="mode" checked={mode === 'members'} onChange={() => setMode('members')} /> Member cards
        </label>
        <select value={layoutId} onChange={(e) => setLayoutId(e.target.value)}>
          {LABEL_SHEET_LAYOUTS.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>

      {pages.map((page, pageIdx) => (
        <div key={pageIdx} className="label-sheet" style={{ gridTemplateColumns: `repeat(${layout.columns}, 1fr)` }}>
          {page.map((label, i) =>
            mode === 'items' ? <ItemLabel key={i} label={label as ItemLabelData} /> : <MemberCard key={i} card={label as MemberCardData} />,
          )}
        </div>
      ))}
    </div>
  );
}

function ItemLabel({ label }: { label: ItemLabelData }) {
  return (
    <div className="label">
      <div className="label-title">{label.shortTitle}</div>
      <BarcodeSvg value={label.barcode} symbology={label.symbology} />
      <div className="label-code">{label.barcode}</div>
      {label.shelfLocation && <div className="label-shelf">{label.shelfLocation}</div>}
    </div>
  );
}

function MemberCard({ card }: { card: MemberCardData }) {
  return (
    <div className="label member-card">
      <div className="label-title">{card.name}</div>
      <div>{card.classGroup ?? card.memberType}</div>
      <BarcodeSvg value={card.barcode} symbology="code128" />
      <div className="label-code">{card.barcode}</div>
    </div>
  );
}
