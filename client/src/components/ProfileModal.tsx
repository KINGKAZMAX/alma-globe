import { useEffect, useState } from 'react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { Enrollment, Story, TimeCapsule, User, schoolName, typeLabel } from '../types';

interface Props {
  userId: number;
  onClose: () => void;
  onOpenSchool: (qid: string) => void;
  onReplay: (enrollments: Enrollment[]) => void;
  onDeleteStory: (id: number) => void;
  onDeleteEnrollment: (id: number) => void;
  me: User | null;
}

export default function ProfileModal({ userId, onClose, onOpenSchool, onReplay, onDeleteStory, onDeleteEnrollment, me }: Props) {
  const { t, lang } = useI18n();
  const [user, setUser] = useState<User | null>(null);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [capsules, setCapsules] = useState<TimeCapsule[]>([]);
  const [err, setErr] = useState('');
  const [confirmCapsuleId, setConfirmCapsuleId] = useState<number | null>(null);
  const [deletingCapsuleId, setDeletingCapsuleId] = useState<number | null>(null);

  const myId = me?.id;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.user(userId);
        if (cancelled) return;
        setUser(res.user);
        setEnrollments(res.enrollments);
        setStories(res.stories);
      } catch (e) {
        if (!cancelled) setErr((e as Error).message);
      }
      if (myId !== undefined && myId === userId) {
        try {
          const r = await api.myCapsules();
          if (!cancelled) setCapsules(r.capsules);
        } catch {
          // 胶囊加载失败不阻塞主页其余内容展示
        }
      } else if (!cancelled) {
        setCapsules([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, myId]);

  const canEdit = me && user && me.id === user.id;

  const deleteCapsule = async (id: number) => {
    // 两段确认：首次点击进入确认态，再次点击才真正删除
    if (confirmCapsuleId !== id) {
      setConfirmCapsuleId(id);
      return;
    }
    if (deletingCapsuleId !== null) return; // 防双击重复请求
    setDeletingCapsuleId(id);
    try {
      await api.deleteCapsule(id);
      setCapsules((prev) => prev.filter((x) => x.id !== id));
    } catch (e) {
      const msg = (e as Error).message || '';
      if (msg.includes('404')) {
        // 404 视为已删除成功，同样从列表移除
        setCapsules((prev) => prev.filter((x) => x.id !== id));
      } else {
        setErr(t('common.netFail'));
      }
    } finally {
      setDeletingCapsuleId(null);
      setConfirmCapsuleId(null);
    }
  };

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="avatar" style={{ width: 34, height: 34, fontSize: 16 }}>{user?.nickname.slice(0, 1) ?? '…'}</span>
            {user?.nickname ?? t('common.loading')}
          </h2>
          <button className="panel-close" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">
          {err && <div className="form-error">{err}</div>}
          <h3 style={{ margin: '4px 0 10px', fontSize: 13, color: 'var(--text-dim)' }}>
            {t('profile.journey', { n: enrollments.length })}
          </h3>
          {enrollments.length === 0 && <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>{t('profile.noEnroll')}</div>}
          <div className="timeline">
            {enrollments.map((e) => (
              <div key={e.id} className="timeline-item">
                <div className="school" onClick={() => onOpenSchool(e.school_qid)}>
                  {schoolName(e)}
                  <span style={{ color: 'var(--text-dim)', fontWeight: 400, fontSize: 12, marginLeft: 8 }}>
                    {typeLabel(lang, e.type)}
                  </span>
                </div>
                <div className="meta">
                  <span>{e.class_year ? t('panel.classOf', { year: e.class_year }) : ''}</span>
                  {(e.start_year || e.end_year) && (
                    <span>{e.start_year ?? '?'}–{e.end_year ?? t('profile.present')}</span>
                  )}
                </div>
                {canEdit && (
                  <div className="row-actions">
                    <button className="btn btn-sm btn-danger" onClick={() => onDeleteEnrollment(e.id)}>
                      {t('profile.deleteEnroll')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
          {enrollments.length >= 2 && (
            <div style={{ marginTop: 4 }}>
              <button className="btn" onClick={() => onReplay(enrollments)}>{t('profile.replay')}</button>
            </div>
          )}

          {canEdit && (
            <>
              <h3 style={{ margin: '18px 0 10px', fontSize: 13, color: 'var(--text-dim)' }}>
                ⏳ {t('capsule.mine')}（{capsules.length}）
              </h3>
              {capsules.length === 0 && (
                <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>{t('panel.capsuleEmpty')}</div>
              )}
              {capsules.map((c) => (
                <div key={c.id} className="story-card">
                  <div className="head">
                    <span className="title">{c.locked ? '🔒' : '🎉'} {c.title}</span>
                    <span className="year">
                      {c.locked ? t('panel.capsuleLocked', { days: c.days_left }) : t('panel.capsuleOpen')}
                    </span>
                  </div>
                  <div className="author">
                    {c.school_name_zh || c.school_name_en} · {c.open_at}
                  </div>
                  <div className="content">{c.content}</div>
                  <div className="actions">
                    <button
                      className="btn btn-sm btn-danger"
                      disabled={deletingCapsuleId !== null}
                      onClick={() => deleteCapsule(c.id)}
                    >
                      {confirmCapsuleId === c.id ? t('common.deleteConfirm') : t('common.delete')}
                    </button>
                  </div>
                </div>
              ))}
            </>
          )}

          <h3 style={{ margin: '18px 0 10px', fontSize: 13, color: 'var(--text-dim)' }}>
            {canEdit ? t('profile.myStories') : t('profile.stories')}（{stories.length}）
          </h3>
          {stories.length === 0 && <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>{t('profile.noStories')}</div>}
          {stories.map((st) => (
            <div key={st.id} className="story-card">
              <div className="head">
                <span className="title">{st.title}</span>
                {st.year_tag && <span className="year">{st.year_tag}</span>}
              </div>
              <div className="author">
                {schoolName(st)} · {st.created_at?.slice(0, 10)}
              </div>
              <div className="content">{st.content}</div>
              {canEdit && (
                <div className="actions">
                  <button className="btn btn-sm btn-danger" onClick={() => onDeleteStory(st.id)}>{t('common.delete')}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
