import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { School, Story, TimeCapsule, User, WallMessage, countryName, flagEmoji, schoolName, roleLabel, typeLabel } from '../types';

interface Member {
  user_id: number;
  class_year: number | null;
  role: string;
  start_year: number | null;
  end_year: number | null;
  note: string;
  nickname: string;
}

interface Props {
  school: School;
  members: Member[];
  stories: Story[];
  me: User | null;
  onClose: () => void;
  onEnrollHere: (school: School) => void;
  onWriteStory: (school: School) => void;
  onBuryCapsule: (school: School) => void;
  onOpenUser: (userId: number) => void;
  onDeleteStory: (id: number) => void;
}

export default function SchoolPanel({
  school,
  members,
  stories,
  me,
  onClose,
  onEnrollHere,
  onWriteStory,
  onBuryCapsule,
  onOpenUser,
  onDeleteStory,
}: Props) {
  const { t, lang } = useI18n();
  // null = 加载中；[] = 加载完成但为空
  const [wall, setWall] = useState<WallMessage[] | null>(null);
  const [wallFailed, setWallFailed] = useState(false);
  const [wallInput, setWallInput] = useState('');
  const [wallErr, setWallErr] = useState('');
  const [wallBusy, setWallBusy] = useState(false);
  const [delErr, setDelErr] = useState<{ id: number; msg: string } | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [capsules, setCapsules] = useState<TimeCapsule[] | null>(null);
  const [capsulesFailed, setCapsulesFailed] = useState(false);

  // 请求序号守卫：过期的异步响应一律丢弃（切换学校 / 重试并发时防竞态）
  const wallSeqRef = useRef(0);
  const capsuleSeqRef = useRef(0);
  // 始终指向当前学校的 qid，用于异步回调后校验学校是否已切换
  const qidRef = useRef(school.qid);
  useEffect(() => {
    qidRef.current = school.qid;
  }, [school.qid]);

  const loadWall = useCallback(async (qid: string, stale?: () => boolean) => {
    const seq = ++wallSeqRef.current;
    setWall(null);
    setWallFailed(false);
    try {
      const r = await api.wall(qid);
      if (stale?.() || seq !== wallSeqRef.current) return;
      setWall(r.messages);
    } catch {
      if (stale?.() || seq !== wallSeqRef.current) return;
      setWallFailed(true);
    }
  }, []);

  const loadCapsules = useCallback(async (qid: string, stale?: () => boolean) => {
    const seq = ++capsuleSeqRef.current;
    setCapsules(null);
    setCapsulesFailed(false);
    try {
      const r = await api.capsules(qid);
      if (stale?.() || seq !== capsuleSeqRef.current) return;
      setCapsules(r.capsules);
    } catch {
      if (stale?.() || seq !== capsuleSeqRef.current) return;
      setCapsulesFailed(true);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const stale = () => cancelled;
    setWallInput('');
    setWallErr('');
    setDelErr(null);
    setConfirmId(null);
    loadWall(school.qid, stale);
    loadCapsules(school.qid, stale);
    return () => {
      cancelled = true;
    };
  }, [school.qid, loadWall, loadCapsules]);

  const postWall = async () => {
    const text = wallInput.trim();
    if (!text || wallBusy) return;
    const qid = school.qid;
    setWallBusy(true);
    setWallErr('');
    try {
      await api.postWall(qid, text);
      setWallInput('');
      const r = await api.wall(qid);
      if (qidRef.current === qid) {
        setWall(r.messages);
        setWallFailed(false);
      }
    } catch (e) {
      if (qidRef.current === qid) setWallErr((e as Error).message || t('common.netFail'));
    } finally {
      setWallBusy(false);
    }
  };

  const handleDeleteWall = async (m: WallMessage) => {
    if (deletingId !== null) return;
    if (confirmId !== m.id) {
      // 两段确认：第一次点击进入待确认，3 秒内再点才真正删除
      setConfirmId(m.id);
      setDelErr(null);
      window.setTimeout(() => setConfirmId((cur) => (cur === m.id ? null : cur)), 3000);
      return;
    }
    setConfirmId(null);
    setDeletingId(m.id);
    setDelErr(null);
    try {
      await api.deleteWall(m.id);
      if (qidRef.current === school.qid) {
        setWall((prev) => (prev ? prev.filter((x) => x.id !== m.id) : prev));
      }
    } catch (e) {
      setDelErr({ id: m.id, msg: (e as Error).message || t('common.netFail') });
    } finally {
      setDeletingId(null);
    }
  };

  const byYear = new Map<number | string, Member[]>();
  for (const m of members) {
    const key = m.class_year ?? 'unknown';
    const arr = byYear.get(key);
    if (arr) arr.push(m);
    else byYear.set(key, [m]);
  }
  const yearKeys = [...byYear.keys()].sort((a, b) => (typeof a === 'number' && typeof b === 'number' ? b - a : 0));

  const retryRow = (label: string, onRetry: () => void) => (
    <div
      role="button"
      tabIndex={0}
      style={{ color: 'var(--accent-warm)', fontSize: 13, cursor: 'pointer' }}
      onClick={onRetry}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onRetry();
      }}
    >
      {label}
    </div>
  );

  return (
    <div className="side-panel">
      <div className="panel-head">
        <div className="titles">
          <div className="panel-title">{schoolName(school)}</div>
          <div className="panel-sub">
            {(school.name_native || school.name_en) && school.name_zh ? `${school.name_native || school.name_en} · ` : ''}
            {typeLabel(lang, school.type)} · {flagEmoji(school.country)} {countryName(lang, school)}
          </div>
        </div>
        <button className="panel-close" aria-label={t('common.close')} onClick={onClose}>×</button>
      </div>
      <div className="panel-body">
        <h3>{t('panel.alumni')}（{members.length}）</h3>
        {members.length === 0 && <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>{t('panel.alumniEmpty')}</div>}
        {yearKeys.map((k) => (
          <div key={String(k)} style={{ marginBottom: 8 }}>
            {yearKeys.length > 1 && (
              <div style={{ fontSize: 12, color: 'var(--accent-warm)', margin: '6px 0 2px' }}>
                {typeof k === 'number' ? t('panel.classOf', { year: k }) : t('panel.unknownYear')}
              </div>
            )}
            {byYear.get(k)!.map((m, i) => (
              <div
                key={`${m.user_id}-${m.class_year}-${i}`}
                className="member-row"
                role="button"
                tabIndex={0}
                onClick={() => onOpenUser(m.user_id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onOpenUser(m.user_id);
                }}
              >
                <span className="avatar">{m.nickname.slice(0, 1)}</span>
                <span className="who">{m.nickname}</span>
                {m.note && (
                  <span className="role" style={{ maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {m.note}
                  </span>
                )}
                <span className="role">{roleLabel(lang, m.role)}</span>
                <span className="yr">{m.class_year ? t('panel.classOf', { year: m.class_year }) : ''}</span>
              </div>
            ))}
          </div>
        ))}

        <h3>{t('panel.wall')}（{wall?.length ?? 0}）</h3>
        {me && (
          <div style={{ marginBottom: 10 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="form-input"
                style={{ flex: 1 }}
                value={wallInput}
                maxLength={500}
                placeholder={t('panel.wallPh')}
                onChange={(e) => {
                  setWallInput(e.target.value);
                  if (wallErr) setWallErr('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) postWall();
                }}
              />
              <button className="btn btn-primary" disabled={wallBusy || !wallInput.trim()} onClick={postWall}>
                {t('panel.wallSend')}
              </button>
            </div>
            {wallErr && <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 4 }}>{wallErr}</div>}
          </div>
        )}
        {wallFailed
          ? retryRow(`${t('common.loadFail')} · ${t('common.retry')}`, () => loadWall(school.qid))
          : wall === null
            ? <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>{t('common.loading')}</div>
            : wall.length === 0
              ? <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>{t('panel.wallEmpty')}</div>
              : wall.map((m) => (
                  <div key={m.id} className="story-card" style={{ padding: '8px 12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span
                        style={{ fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
                        role="button"
                        tabIndex={0}
                        onClick={() => onOpenUser(m.user_id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') onOpenUser(m.user_id);
                        }}
                      >
                        {m.nickname}
                      </span>
                      <span style={{ fontSize: 11.5, color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>{m.created_at?.slice(0, 10)}</span>
                    </div>
                    <div style={{ marginTop: 4, fontSize: 13.5, lineHeight: 1.6, color: '#c9d6f2' }}>{m.content}</div>
                    {me && me.id === m.user_id && (
                      <div className="actions">
                        <button
                          className="btn btn-sm btn-danger"
                          disabled={deletingId !== null}
                          onClick={() => handleDeleteWall(m)}
                        >
                          {deletingId === m.id ? t('common.submit') : confirmId === m.id ? t('common.deleteConfirm') : t('common.delete')}
                        </button>
                      </div>
                    )}
                    {delErr?.id === m.id && (
                      <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 4 }}>{delErr.msg}</div>
                    )}
                  </div>
                ))}

        <h3>
          {t('panel.capsules')}
          {capsules && capsules.length > 0 && <span style={{ color: 'var(--text-dim)', fontWeight: 400 }}> · {t('panel.capsuleCount', { n: capsules.length })}</span>}
        </h3>
        {capsulesFailed
          ? retryRow(`${t('common.loadFail')} · ${t('common.retry')}`, () => loadCapsules(school.qid))
          : capsules === null
            ? <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>{t('common.loading')}</div>
            : capsules.length === 0
              ? <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>{t('panel.capsuleEmpty')}</div>
              : capsules.map((c) => (
                  <div key={c.id} className="story-card">
                    <div className="head">
                      <span className="title">{c.locked ? '🔒' : '🎉'} {c.title}</span>
                      <span className="year">
                        {c.locked ? t('panel.capsuleLocked', { days: c.days_left }) : t('panel.capsuleOpen')}
                      </span>
                    </div>
                    <div className="author">
                      {c.nickname} · {c.open_at}
                    </div>
                    <div className="content" style={c.locked ? { filter: 'blur(4px)', userSelect: 'none' } : undefined}>
                      {c.locked ? '▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓' : c.content}
                    </div>
                  </div>
                ))}

        <h3>{t('panel.stories')}（{stories.length}）</h3>
        {stories.length === 0 && <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>{t('panel.noStories')}</div>}
        {stories.map((st) => (
          <div key={st.id} className="story-card">
            <div className="head">
              <span className="title">{st.title}</span>
              {st.year_tag && <span className="year">{st.year_tag}</span>}
            </div>
            <div
              className="author"
              role="button"
              tabIndex={0}
              onClick={() => onOpenUser(st.user_id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onOpenUser(st.user_id);
              }}
              style={{ cursor: 'pointer' }}
            >
              {st.nickname} · {st.created_at?.slice(0, 10)}
            </div>
            <div className="content">{st.content}</div>
            {me && me.id === st.user_id && (
              <div className="actions">
                <button className="btn btn-sm btn-danger" onClick={() => onDeleteStory(st.id)}>{t('common.delete')}</button>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="panel-actions">
        <button className="btn btn-primary" onClick={() => onEnrollHere(school)}>{t('panel.iWasHere')}</button>
        <button className="btn" onClick={() => onWriteStory(school)}>{t('panel.writeStory')}</button>
        <button className="btn" onClick={() => onBuryCapsule(school)}>⏳ {t('panel.buryCapsule')}</button>
      </div>
    </div>
  );
}
