import { useEffect, useState } from 'react';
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
  const [wall, setWall] = useState<WallMessage[]>([]);
  const [wallInput, setWallInput] = useState('');
  const [wallBusy, setWallBusy] = useState(false);
  const [capsules, setCapsules] = useState<TimeCapsule[]>([]);

  useEffect(() => {
    setWallInput('');
    api.wall(school.qid).then((r) => setWall(r.messages)).catch(() => setWall([]));
    api.capsules(school.qid).then((r) => setCapsules(r.capsules)).catch(() => setCapsules([]));
  }, [school.qid]);

  const postWall = async () => {
    if (!wallInput.trim()) return;
    setWallBusy(true);
    try {
      await api.postWall(school.qid, wallInput.trim());
      setWallInput('');
      const r = await api.wall(school.qid);
      setWall(r.messages);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setWallBusy(false);
    }
  };

  const byYear = new Map<number | string, Member[]>();
  for (const m of members) {
    const key = m.class_year ?? '未知届';
    const arr = byYear.get(key);
    if (arr) arr.push(m);
    else byYear.set(key, [m]);
  }
  const yearKeys = [...byYear.keys()].sort((a, b) => (typeof a === 'number' && typeof b === 'number' ? b - a : 0));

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
        <button className="panel-close" onClick={onClose}>×</button>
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
            {byYear.get(k)!.map((m) => (
              <div key={`${m.user_id}-${m.class_year}`} className="member-row" onClick={() => onOpenUser(m.user_id)}>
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

        <h3>{t('panel.wall')}（{wall.length}）</h3>
        {me && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input
              className="form-input"
              style={{ flex: 1 }}
              value={wallInput}
              maxLength={500}
              placeholder={t('panel.wallPh')}
              onChange={(e) => setWallInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && postWall()}
            />
            <button className="btn btn-primary" disabled={wallBusy || !wallInput.trim()} onClick={postWall}>
              {t('panel.wallSend')}
            </button>
          </div>
        )}
        {wall.length === 0 && <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>{t('panel.wallEmpty')}</div>}
        {wall.map((m) => (
          <div key={m.id} className="story-card" style={{ padding: '8px 12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span
                style={{ fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
                onClick={() => onOpenUser(m.user_id)}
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
                  onClick={async () => {
                    await api.deleteWall(m.id);
                    setWall((prev) => prev.filter((x) => x.id !== m.id));
                  }}
                >
                  {t('common.delete')}
                </button>
              </div>
            )}
          </div>
        ))}

        <h3>
          {t('panel.capsules')}
          {capsules.length > 0 && <span style={{ color: 'var(--text-dim)', fontWeight: 400 }}> · {t('panel.capsuleCount', { n: capsules.length })}</span>}
        </h3>
        {capsules.length === 0 && <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>{t('panel.capsuleEmpty')}</div>}
        {capsules.map((c) => (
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
            <div className="author" onClick={() => onOpenUser(st.user_id)} style={{ cursor: 'pointer' }}>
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
