import { useState } from 'react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { School, countryName, flagEmoji, schoolName, typeLabel } from '../types';
import SchoolPicker from './SchoolPicker';

interface Props {
  prefillSchool?: School | null;
  onClose: () => void;
  onDone: () => void;
}

export default function EnrollModal({ prefillSchool, onClose, onDone }: Props) {
  const { t, lang } = useI18n();
  const [school, setSchool] = useState<School | null>(prefillSchool ?? null);
  const [classYear, setClassYear] = useState('');
  const [role, setRole] = useState('student');
  const [startYear, setStartYear] = useState('');
  const [endYear, setEndYear] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!school) return setErr(t('enroll.pickSchool'));
    setErr('');
    setBusy(true);
    try {
      await api.addEnrollment({
        school_qid: school.qid,
        class_year: classYear || null,
        role,
        start_year: startYear || null,
        end_year: endYear || null,
        note,
      });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2>{t('enroll.title')}</h2>
        </div>
        <div className="modal-body">
          {school ? (
            <div className="form-row">
              <label>{t('enroll.selected')}</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 15, fontWeight: 600 }}>{schoolName(school)}</span>
                <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>
                  {typeLabel(lang, school.type)} · {flagEmoji(school.country)} {countryName(lang, school)}
                </span>
                <button className="btn btn-sm" onClick={() => setSchool(null)}>{t('enroll.reselect')}</button>
              </div>
            </div>
          ) : (
            <div className="form-row">
              <label>{t('enroll.pickLabel')}</label>
              <SchoolPicker autoFocus onSelect={setSchool} />
            </div>
          )}
          <div className="form-inline">
            <div className="form-row">
              <label>{t('enroll.classYear')}</label>
              <input className="form-input" inputMode="numeric" value={classYear} onChange={(e) => setClassYear(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="2015" />
            </div>
            <div className="form-row">
              <label>{t('enroll.role')}</label>
              <select className="form-select" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="student">{t('enroll.student')}</option>
                <option value="teacher">{t('enroll.teacher')}</option>
                <option value="staff">{t('enroll.staff')}</option>
              </select>
            </div>
          </div>
          <div className="form-inline">
            <div className="form-row">
              <label>{t('enroll.startYear')}</label>
              <input className="form-input" inputMode="numeric" value={startYear} onChange={(e) => setStartYear(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="2012" />
            </div>
            <div className="form-row">
              <label>{t('enroll.endYear')}</label>
              <input className="form-input" inputMode="numeric" value={endYear} onChange={(e) => setEndYear(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="2015" />
            </div>
          </div>
          <div className="form-row">
            <label>{t('enroll.note')}</label>
            <input className="form-input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={t('enroll.notePh')} />
          </div>
          <div className="form-error">{err}</div>
          <div className="form-hint">{t('enroll.hint')}</div>
        </div>
        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={submit}>
            {busy ? t('common.submit') : `✨ ${lang === 'zh' ? '点亮这所学校' : 'Light it up'}`}
          </button>
        </div>
      </div>
    </div>
  );
}
