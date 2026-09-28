import { useState } from 'react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { Enrollment, School, schoolName } from '../types';

interface Props {
  prefillSchool?: School | null;
  myEnrollments: Enrollment[];
  onClose: () => void;
  onDone: () => void;
}

export default function StoryModal({ prefillSchool, myEnrollments, onClose, onDone }: Props) {
  const { t } = useI18n();
  const initialQid =
    prefillSchool?.qid ?? (myEnrollments.length ? myEnrollments[myEnrollments.length - 1].school_qid : '');
  const [qid, setQid] = useState(initialQid);
  const [title, setTitle] = useState('');
  const [yearTag, setYearTag] = useState('');
  const [content, setContent] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const options: { qid: string; label: string }[] = myEnrollments.length
    ? myEnrollments.map((e) => ({ qid: e.school_qid, label: schoolName(e) }))
    : initialQid
      ? [{ qid: initialQid, label: prefillSchool ? schoolName(prefillSchool) : initialQid }]
      : [];

  const submit = async () => {
    if (!qid) return setErr(t('story.pickFirst'));
    setErr('');
    setBusy(true);
    try {
      await api.addStory({ school_qid: qid, title, content, year_tag: yearTag });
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
          <h2>{t('story.title')}</h2>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="modal-body">
          <div className="form-row">
            <label>{t('story.school')}</label>
            {options.length === 0 ? (
              <div className="form-hint">{t('story.needSchool')}</div>
            ) : (
              <select className="form-select" value={qid} onChange={(e) => setQid(e.target.value)}>
                {options.map((o) => (
                  <option key={o.qid} value={o.qid}>{o.label}</option>
                ))}
              </select>
            )}
          </div>
          <div className="form-inline">
            <div className="form-row" style={{ flex: 2 }}>
              <label>{t('story.storyTitle')}</label>
              <input className="form-input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder={t('story.titlePh')} />
            </div>
            <div className="form-row">
              <label>{t('story.yearTag')}</label>
              <input className="form-input" value={yearTag} maxLength={20} onChange={(e) => setYearTag(e.target.value)} placeholder="2015" />
            </div>
          </div>
          <div className="form-row">
            <label>{t('story.content')}</label>
            <textarea
              className="form-textarea"
              value={content}
              maxLength={5000}
              onChange={(e) => setContent(e.target.value)}
              placeholder={t('story.contentPh')}
            />
          </div>
          <div className="form-error">{err}</div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !qid || !title.trim() || !content.trim()}>
              {busy ? t('common.submit') : t('story.publish')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
