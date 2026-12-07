import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { useDb } from '../context/DbContext';
import { useAuth } from '../context/AuthContext';
import { createMember, deleteMemberData, exportMemberData, softDeleteMember, updateMember } from '../domain/members';
import type { MemberStatus, MemberType } from '../db/types';

const MEMBER_TYPES: MemberType[] = ['student', 'teacher', 'volunteer', 'community'];
const STATUSES: MemberStatus[] = ['active', 'inactive', 'graduated'];

export function MemberFormPage() {
  const { t } = useTranslation();
  const db = useDb();
  const { currentStaff, can } = useAuth();
  const navigate = useNavigate();
  const { id } = useParams();
  const isEdit = !!id;

  const [name, setName] = useState('');
  const [nameTa, setNameTa] = useState('');
  const [memberType, setMemberType] = useState<MemberType>('student');
  const [classGroup, setClassGroup] = useState('');
  const [barcode, setBarcode] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [status, setStatus] = useState<MemberStatus>('active');
  const [error, setError] = useState('');

  useEffect(() => {
    if (isEdit && id) {
      db.members.get(id).then((m) => {
        if (!m) return;
        setName(m.name);
        setNameTa(m.nameTa ?? '');
        setMemberType(m.memberType);
        setClassGroup(m.classGroup ?? '');
        setBarcode(m.barcode);
        setGuardianName(m.guardianName ?? '');
        setGuardianPhone(m.guardianPhone ?? '');
        setStatus(m.status);
      });
    }
  }, [db, id, isEdit]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      if (isEdit && id) {
        await updateMember(db, id, { name, nameTa: nameTa || undefined, memberType, classGroup: classGroup || undefined, barcode, guardianName: guardianName || undefined, guardianPhone: guardianPhone || undefined, status }, currentStaff?.id);
      } else {
        await createMember(db, { name, nameTa: nameTa || undefined, memberType, classGroup: classGroup || undefined, barcode, guardianName: guardianName || undefined, guardianPhone: guardianPhone || undefined, status, consentReadingHistory: false, joinedAt: Date.now() }, currentStaff?.id);
      }
      navigate('/members');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleDelete() {
    if (!id || !confirm('Delete this member? It can be restored from Trash.')) return;
    await softDeleteMember(db, id, currentStaff?.id);
    navigate('/members');
  }

  async function handleExportData() {
    if (!id) return;
    const data = await exportMemberData(db, id);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `member-${data.member?.barcode ?? id}-data.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleEraseData() {
    if (!id) return;
    if (!confirm('Permanently erase this member and unlink their loan history? This cannot be undone — use this only for a confirmed data-erasure request, not a routine delete.')) return;
    await deleteMemberData(db, id, currentStaff?.id);
    navigate('/members');
  }

  return (
    <div className="stack" style={{ maxWidth: 560 }}>
      <h1>{isEdit ? t('common.edit') : t('members.addMember')}</h1>
      <form className="card stack" onSubmit={handleSubmit}>
        {error && <p style={{ color: 'var(--color-danger)' }}>{error}</p>}
        <div className="field">
          <label htmlFor="name">{t('members.name')}</label>
          <input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="nameTa">{t('members.nameTa')}</label>
          <input id="nameTa" value={nameTa} onChange={(e) => setNameTa(e.target.value)} />
        </div>
        <div className="row">
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="memberType">{t('members.memberType')}</label>
            <select id="memberType" value={memberType} onChange={(e) => setMemberType(e.target.value as MemberType)}>
              {MEMBER_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`members.${type}`)}
                </option>
              ))}
            </select>
          </div>
          {memberType === 'student' && (
            <div className="field" style={{ flex: 1 }}>
              <label htmlFor="classGroup">{t('members.classGroup')}</label>
              <input id="classGroup" value={classGroup} onChange={(e) => setClassGroup(e.target.value)} placeholder="Class 5" />
            </div>
          )}
        </div>
        <div className="field">
          <label htmlFor="barcode">{t('members.barcode')}</label>
          <input id="barcode" value={barcode} onChange={(e) => setBarcode(e.target.value)} required />
        </div>
        <div className="row">
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="guardianName">{t('members.guardianName')}</label>
            <input id="guardianName" value={guardianName} onChange={(e) => setGuardianName(e.target.value)} />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="guardianPhone">{t('members.guardianPhone')}</label>
            <input id="guardianPhone" value={guardianPhone} onChange={(e) => setGuardianPhone(e.target.value)} placeholder="+91…" />
          </div>
        </div>
        {isEdit && (
          <div className="field">
            <label htmlFor="status">{t('members.status')}</label>
            <select id="status" value={status} onChange={(e) => setStatus(e.target.value as MemberStatus)}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`members.${s}`)}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="row">
          <button type="submit" className="primary">
            {t('common.save')}
          </button>
          {isEdit && can('delete_records') && (
            <button type="button" className="danger" onClick={handleDelete}>
              {t('common.delete')}
            </button>
          )}
        </div>
      </form>
      {isEdit && can('delete_records') && (
        <div className="card stack">
          <h2>Personal data requests</h2>
          <p style={{ fontSize: 13 }}>For a DPDP-style data request from this member or their guardian.</p>
          <div className="row">
            <button type="button" className="secondary" onClick={handleExportData}>
              Export this member's data
            </button>
            <button type="button" className="danger" onClick={handleEraseData}>
              Erase personal data now
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
