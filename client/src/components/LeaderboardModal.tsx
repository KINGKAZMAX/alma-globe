import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { School, countryName, flagEmoji, schoolName, typeLabel } from '../types';

interface Props {
  onClose: () => void;
  onOpenSchool: (qid: string) => void;
}

export default function LeaderboardModal({ onClose, onOpenSchool }: Props) {
  const { t, lang } = useI18n();
  const [schools, setSchools] = useState<School[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    let cancelled = false;
    setFailed(false);
    api.leaderboard()
      .then((r) => {
        if (!cancelled) setSchools(r.schools);
      })
      .catch(() => {
        if (!cancelled) {
          setSchools(null);
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => load(), [load]);

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ width: 480 }}>
        <div className="modal-head">
          <h2>🏆 {t('leaderboard.title')}</h2>
        </div>
        <div className="modal-body">
          {failed ? (
            <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>
              {t('common.loadFail')}
              <button className="btn btn-sm" style={{ marginLeft: 10 }} onClick={load}>
                {t('common.retry')}
              </button>
            </div>
          ) : (
            <>
              {schools === null && <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>{t('common.loading')}</div>}
              {schools?.length === 0 && <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>{t('leaderboard.empty')}</div>}
              {schools?.map((s, i) => (
            <button
              key={s.qid}
              className="member-row"
              style={{ width: '100%', background: 'none', border: 'none', color: 'var(--text)', textAlign: 'left', cursor: 'pointer' }}
              onClick={() => {
                onClose();
                onOpenSchool(s.qid);
              }}
            >
              <span style={{ width: 34, fontWeight: 700, color: i < 3 ? 'var(--accent-warm)' : 'var(--text-dim)', fontSize: 15 }}>
                {i + 1}
              </span>
              <span className="who">
                {schoolName(s) || s.name_en}
                <span style={{ color: 'var(--text-dim)', fontSize: 12, marginLeft: 8 }}>
                  {typeLabel(lang, s.type)} · {flagEmoji(s.country)} {countryName(lang, s)}
                </span>
              </span>
              <span className="yr" style={{ color: 'var(--accent-warm)' }}>
                {t('leaderboard.litBy', { n: s.lit_count })}
              </span>
            </button>
          ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
