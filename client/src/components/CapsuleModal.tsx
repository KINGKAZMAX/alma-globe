import { useState } from 'react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { Enrollment, schoolName } from '../types';

interface Props {
  prefillQid?: string | null;
  myEnrollments: Enrollment[];
  onClose: () => void;
  onDone: () => void;
}

export default function CapsuleModal({ prefillQid, myEnrollments, onClose, onDone }: Props) {
  const { t, lang } = useI18n();
  const options = myEnrollments.length
    ? myEnrollments.map((e) => ({ qid: e.school_qid, label: schoolName(e) || e.name_en || e.school_qid }))
    : [];
  const [qid, setQid] = useState(prefillQid ?? options[0]?.qid ?? '');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const defaultOpen = new Date(Date.now() + 365 * 5 * 86400000).toISOString().slice(0, 10);
  const [openAt, setOpenAt] = useState(defaultOpen);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr('');
    setBusy(true);
    try {
      await api.addCapsule({ school_qid: qid, title, content, open_at: openAt });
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
          <h2>⏳ {t('capsule.title')}</h2>
        </div>
        <div className="modal-body">
          <div className="form-hint" style={{ marginBottom: 12 }}>{t('capsule.intro')}</div>
          <div className="form-row">
            <label>{t('story.school')}</label>
            <select className="form-select" value={qid} onChange={(e) => setQid(e.target.value)}>
              {options.map((o) => (
                <option key={o.qid} value={o.qid}>{o.label}</option>
              ))}
              {options.length === 0 && <option value="">{t('story.pickFirst')}</option>}
            </select>
          </div>
          <div className="form-inline">
            <div className="form-row" style={{ flex: 2 }}>
              <label>{t('story.storyTitle')}</label>
              <input className="form-input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="form-row">
              <label>{t('capsule.openAt')}</label>
              <input className="form-input" type="date" value={openAt} onChange={(e) => setOpenAt(e.target.value)} />
            </div>
          </div>
          <div className="form-hint">{t('capsule.openAtHint')}</div>
          <div className="form-row">
            <label>{t('story.content')}</label>
            <textarea
              className="form-textarea"
              value={content}
              maxLength={3000}
              onChange={(e) => setContent(e.target.value)}
              placeholder={lang === 'zh' ? '致十年后的你，或致未来偶然路过这里的学弟学妹…' : 'To you in ten years, or to a junior wandering by…'}
            />
          </div>
          <div className="form-error">{err}</div>
        </div>
        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button
            className="btn btn-primary"
            disabled={busy || !qid || !title.trim() || !content.trim()}
            onClick={submit}
          >
            {busy ? t('common.submit') : t('capsule.bury')}
          </button>
        </div>
      </div>
    </div>
  );
}
