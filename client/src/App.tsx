import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, authLogout, clearToken, getToken, SchoolRes } from './api';
import { I18nContext, I18nKey, Lang, detectLang, translate } from './i18n';
import WorldGlobe, { GlobeHandle } from './globe/WorldGlobe';
import SchoolPicker from './components/SchoolPicker';
import AuthModal from './components/AuthModal';
import EnrollModal from './components/EnrollModal';
import StoryModal from './components/StoryModal';
import CapsuleModal from './components/CapsuleModal';
import LeaderboardModal from './components/LeaderboardModal';
import SchoolPanel from './components/SchoolPanel';
import ProfileModal from './components/ProfileModal';
import {
  Enrollment,
  GlobePoint,
  School,
  Stats,
  Trajectory,
  TYPE_COLORS,
  TypeBucket,
  User,
  schoolName,
  typeLabel,
} from './types';

const BUCKET_ORDER: TypeBucket[] = ['university', 'college', 'high', 'secondary', 'middle', 'primary', 'kindergarten', 'school'];
const DEFAULT_BUCKETS: TypeBucket[] = ['university', 'college'];

export default function App() {
  const [lang, setLangState] = useState<Lang>(detectLang);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    localStorage.setItem('wc_lang', l);
  }, []);
  const t = useCallback((key: I18nKey, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
  const i18n = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);

  const [me, setMe] = useState<User | null>(null);
  const [myEnrollments, setMyEnrollments] = useState<Enrollment[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [litSchools, setLitSchools] = useState<School[]>([]);
  const [trajectories, setTrajectories] = useState<Trajectory[]>([]);
  const [overviewData, setOverviewData] = useState<Partial<Record<TypeBucket, GlobePoint[]>>>({});
  const [detailPoints, setDetailPoints] = useState<GlobePoint[]>([]);
  const [activeBuckets, setActiveBuckets] = useState<Set<TypeBucket>>(new Set(DEFAULT_BUCKETS));
  const [manifestCounts, setManifestCounts] = useState<Record<string, number> | null>(null);
  const [loadingBuckets, setLoadingBuckets] = useState(true);
  const [selected, setSelected] = useState<SchoolRes | null>(null);
  const [modal, setModal] = useState<'auth' | 'enroll' | 'story' | 'capsule' | 'leaderboard' | null>(null);
  const [enrollPrefill, setEnrollPrefill] = useState<School | null>(null);
  const [storyPrefill, setStoryPrefill] = useState<School | null>(null);
  const [capsulePrefill, setCapsulePrefill] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<number | null>(null);
  const [profileRefresh, setProfileRefresh] = useState(0);
  const [highlightUserId, setHighlightUserId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ msg: string; err?: boolean } | null>(null);
  const [offline, setOffline] = useState(false);
  const [pendingModal, setPendingModal] = useState<'enroll' | 'story' | 'capsule' | null>(null);
  const globeRef = useRef<GlobeHandle | null>(null);
  const replayTimers = useRef<number[]>([]);
  const toastTimer = useRef<number | null>(null);
  const selectedRef = useRef<SchoolRes | null>(null);

  const showToast = useCallback((msg: string, err = false) => {
    if (toastTimer.current != null) window.clearTimeout(toastTimer.current);
    setToast({ msg, err });
    toastTimer.current = window.setTimeout(() => setToast(null), err ? 5000 : 2600);
  }, []);

  const refreshWorld = useCallback(async () => {
    try {
      const [s, lit, net] = await Promise.all([api.stats(), api.litSchools(), api.network()]);
      setStats(s);
      setLitSchools(lit.schools);
      setTrajectories(net.trajectories);
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);

  const refreshMe = useCallback(async () => {
    if (!getToken()) return;
    try {
      const res = await api.me();
      if (res.user) {
        setMe(res.user);
        setMyEnrollments(res.enrollments ?? []);
      } else {
        clearToken();
        setMe(null);
        setMyEnrollments([]);
      }
    } catch (e) {
      // 仅 401 判定登录态失效，网络抖动等其它错误不清 token
      if ((e as { status?: number }).status === 401) {
        clearToken();
        setMe(null);
        setMyEnrollments([]);
      }
    }
  }, []);

  const loadBucket = useCallback(
    async (b: TypeBucket) => {
      try {
        // 轻量两级策略：远视角只加载 0.5° 聚合网格；放大后再按视野拉明细
        const raw: [number, number, number][] = await fetch(`/points/overview-${b}.json`).then((r) => r.json());
        setOverviewData((prev) => ({
          ...prev,
          [b]: raw.map(([la, lo, cnt]) => ({ q: `ov-${b}-${la}-${lo}`, la, lo, t: b, cnt })),
        }));
      } catch {
        showToast(t('globe.loadTypeFail', { type: typeLabel(lang, b) }), true);
      }
    },
    [showToast, t, lang]
  );

  // 初始加载
  useEffect(() => {
    refreshMe();
    refreshWorld();
    (async () => {
      try {
        const m = await fetch('/points/manifest.json').then((r) => r.json());
        setManifestCounts(m.counts);
      } catch { /* ignore */ }
      for (const b of DEFAULT_BUCKETS) await loadBucket(b);
      setLoadingBuckets(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 离线时每 10s 自动重试世界数据，成功即恢复
  useEffect(() => {
    if (!offline) return;
    const id = window.setInterval(() => refreshWorld(), 10000);
    return () => window.clearInterval(id);
  }, [offline, refreshWorld]);

  // selectedRef 跟踪最新选中学校，防止 await 期间面板已关闭又被旧数据“复活”
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  // 视角变化：alt<0.85 进入明细模式（按视野 bbox 拉该区域学校），alt>1.15 回总览（滞回防抖）
  const detailStateRef = useRef<{ active: boolean; key: string }>({ active: false, key: '' });
  const bboxAbortRef = useRef<AbortController | null>(null);
  const handlePovChange = useCallback(
    (pov: { lat: number; lng: number; alt: number }) => {
      const st = detailStateRef.current;
      // 已进入明细态时，滞回区间（alt<=1.15）内的视角变化同样按明细刷新，key 变化才发请求
      if (pov.alt < 0.85 || (st.active && pov.alt <= 1.15)) {
        const span = Math.min(60, Math.max(5, pov.alt * 55));
        const s = Math.max(-90, pov.lat - span / 2);
        const n = Math.min(90, pov.lat + span / 2);
        const w = pov.lng - span / 2;
        const e = pov.lng + span / 2;
        const types = BUCKET_ORDER.filter((b) => activeBuckets.has(b));
        const key = `${s.toFixed(1)},${w.toFixed(1)},${n.toFixed(1)},${e.toFixed(1)},${types.join(',')}`;
        if (!st.active || key !== st.key) {
          detailStateRef.current = { active: true, key };
          // 先中断上一笔在途请求再发新请求；旧响应回来时因代际不匹配被丢弃
          bboxAbortRef.current?.abort();
          const ctrl = new AbortController();
          bboxAbortRef.current = ctrl;
          api
            .bbox(s, w, n, e, types)
            .then((d) => {
              if (ctrl.signal.aborted || bboxAbortRef.current !== ctrl) return;
              if (detailStateRef.current.key !== key) return;
              setDetailPoints(
                (d.schools ?? []).map((x: { qid: string; lat: number; lng: number; type: TypeBucket }) => ({
                  q: x.qid, la: x.lat, lo: x.lng, t: x.type,
                }))
              );
            })
            .catch(() => {});
        }
      } else if (st.active) {
        detailStateRef.current = { active: false, key: '' };
        setDetailPoints([]);
      }
    },
    [activeBuckets]
  );

  const toggleBucket = async (b: TypeBucket) => {
    const next = new Set(activeBuckets);
    if (next.has(b)) next.delete(b);
    else next.add(b);
    setActiveBuckets(next);
    if (next.has(b) && !overviewData[b]) await loadBucket(b);
  };

  const points = useMemo(() => {
    if (detailPoints.length) return detailPoints;
    const all: GlobePoint[] = [];
    for (const b of BUCKET_ORDER) {
      const arr = activeBuckets.has(b) ? overviewData[b] : undefined;
      if (arr) for (const p of arr) all.push(p);
    }
    return all;
  }, [activeBuckets, overviewData, detailPoints]);

  const litPoints = useMemo(
    () =>
      litSchools.map((s) => ({
        q: s.qid,
        la: s.lat,
        lo: s.lng,
        t: s.type,
        lit: s.lit_count,
        name: schoolName(s, lang) || s.name_en,
      })),
    [litSchools, lang]
  );

  const openSchool = useCallback(
    async (qid: string) => {
      try {
        const res = await api.school(qid);
        setSelected(res);
        globeRef.current?.flyTo(res.school.lat, res.school.lng, 0.75);
      } catch (e) {
        showToast((e as { status?: number }).status === 404 ? t('panel.schoolMissing') : (e as Error).message, true);
      }
    },
    [showToast, t]
  );

  const handleSchoolClick = useCallback(
    (qid: string) => {
      if (qid.startsWith('ov-')) {
        // 总览网格点：放大进入该区域（视角轮询会自动加载视野内明细学校）
        const m = qid.match(/ov-[\w]+-(-?[\d.]+)-(-?[\d.]+)$/);
        if (m) globeRef.current?.flyTo(Number(m[1]), Number(m[2]), 0.55);
        return;
      }
      openSchool(qid);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openSchool]
  );

  const clearReplay = useCallback(() => {
    replayTimers.current.forEach(clearTimeout);
    replayTimers.current = [];
    setHighlightUserId(null);
  }, []);

  const replay = useCallback(
    (enrollments: Enrollment[]) => {
      clearReplay();
      const segs = enrollments.filter((e) => e.lat != null && e.lng != null);
      if (!segs.length) return;
      setHighlightUserId(segs[0].user_id);
      setModal(null);
      setProfileId(null);
      segs.forEach((seg, i) => {
        replayTimers.current.push(
          window.setTimeout(() => globeRef.current?.flyTo(seg.lat!, seg.lng!, 0.7), i * 2400)
        );
      });
      replayTimers.current.push(
        window.setTimeout(() => setHighlightUserId(null), segs.length * 2400 + 3000)
      );
      showToast(t('profile.replaying', { n: segs.length }));
    },
    [clearReplay, showToast, t]
  );

  // 卸载清理：中断在途 bbox 请求、清掉 replay / toast 定时器
  useEffect(() => {
    return () => {
      bboxAbortRef.current?.abort();
      clearReplay();
      if (toastTimer.current != null) window.clearTimeout(toastTimer.current);
    };
  }, [clearReplay]);

  const afterDataChange = async (msg: string) => {
    setModal(null);
    await Promise.all([refreshMe(), refreshWorld()]);
    const sel = selectedRef.current;
    if (sel) {
      try {
        setSelected(await api.school(sel.school.qid));
      } catch { /* ignore */ }
    }
    showToast(msg);
  };

  const logout = () => {
    authLogout().catch(() => {});
    clearToken();
    setMe(null);
    setMyEnrollments([]);
    showToast(t('auth.loggedOut'));
  };

  // 未登录拦截：记住原意图（prefill 已提前存好），登录成功后自动续上
  const guardedOpen = (kind: 'enroll' | 'story' | 'capsule', prepare: () => void) => {
    prepare();
    if (!me) {
      setPendingModal(kind);
      setModal('auth');
      showToast(t('auth.continueHint'));
      return;
    }
    setModal(kind);
  };

  const school = selected?.school ?? null;

  return (
    <I18nContext.Provider value={i18n}>
      <>
        <header className="topbar">
          <div className="brand">
            <h1>ALMA</h1>
            <span className="sub">{t('brand.sub')}</span>
          </div>
          <SchoolPicker onSelect={(s) => openSchool(s.qid)} />
          <div className="topbar-right">
            {stats && (
              <div className="stat-chips">
                <span><b>{stats.users}</b>{t('stats.users')}</span>
                <span><b>{stats.schools_lit}</b>{t('stats.schoolsLit')}</span>
                <span><b>{stats.countries_lit}</b>{t('stats.countries')}</span>
                <span><b>{stats.stories}</b>{t('stats.stories')}</span>
                <span><b>{stats.capsules}</b>{t('stats.capsules')}</span>
              </div>
            )}
            <button className="btn btn-ghost btn-sm" onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}>
              {lang === 'zh' ? 'EN' : '中文'}
            </button>
            <button className="btn" onClick={() => setModal('leaderboard')}>{t('nav.leaderboard')}</button>
            {me ? (
              <>
                <button className="user-chip" onClick={() => setProfileId(me.id)}>
                  <span className="avatar">{me.nickname.slice(0, 1)}</span>
                  {me.nickname}
                </button>
                <button className="btn btn-ghost btn-sm" onClick={logout}>{t('nav.logout')}</button>
              </>
            ) : (
              <button className="btn" onClick={() => setModal('auth')}>{t('nav.login')}</button>
            )}
            <button className="btn btn-primary" onClick={() => guardedOpen('enroll', () => setEnrollPrefill(null))}>
              {t('nav.lightUp')}
            </button>
          </div>
        </header>

        {offline && <div className="offline-bar">{t('common.offline')}</div>}

        <main className="globe-area">
          <WorldGlobe
            points={points}
            litPoints={litPoints}
            trajectories={trajectories}
            selected={school ? { qid: school.qid, lat: school.lat, lng: school.lng } : null}
            highlightUserId={highlightUserId}
            onSchoolClick={handleSchoolClick}
            onPovChange={handlePovChange}
            onReady={(h) => (globeRef.current = h)}
          />
          {loadingBuckets && <div className="loading-hint">{t('globe.loading')}</div>}
          <div className="type-filter">
            {BUCKET_ORDER.filter((b) => !manifestCounts || manifestCounts[b] > 0).map((b) => (
              <button
                key={b}
                className={`type-chip ${activeBuckets.has(b) ? 'active' : ''} ${overviewData[b] ? '' : 'loading'}`}
                onClick={() => toggleBucket(b)}
              >
                <span className="dot" style={{ background: TYPE_COLORS[b] }} />
                {typeLabel(lang, b)}
                {manifestCounts?.[b] != null && (
                  <span className="cnt">
                    {manifestCounts[b] >= 1000 ? `${Math.round(manifestCounts[b] / 1000)}k` : manifestCounts[b]}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="legend">
            <span><span className="dot" style={{ background: '#ffd166' }} />{t('globe.legendLit')}</span>
            <span><span className="dot" style={{ background: 'linear-gradient(90deg,#6ee7ff,#3b82f6)' }} />{t('globe.legendArc')}</span>
            <span style={{ color: 'var(--text-dim)' }}>{t('globe.legendHint')}</span>
          </div>
          {selected && school && (
            <SchoolPanel
              school={school}
              members={selected.members}
              stories={selected.stories}
              me={me}
              onClose={() => setSelected(null)}
              onEnrollHere={(s) => guardedOpen('enroll', () => setEnrollPrefill(s))}
              onWriteStory={(s) => guardedOpen('story', () => setStoryPrefill(s))}
              onBuryCapsule={(s) => guardedOpen('capsule', () => setCapsulePrefill(s.qid))}
              onOpenUser={(id) => { setProfileId(id); clearReplay(); }}
              onDeleteStory={async (id) => {
                try {
                  await api.deleteStory(id);
                } catch (e) {
                  if ((e as { status?: number }).status !== 404) {
                    showToast((e as Error).message, true);
                    return;
                  }
                }
                await afterDataChange(t('profile.storyDeleted'));
              }}
            />
          )}
        </main>

        {modal === 'auth' && (
          <AuthModal
            onClose={() => { setModal(null); setPendingModal(null); }}
            onDone={async (u) => {
              setModal(null);
              setMe(u);
              await refreshMe();
              showToast(t('auth.welcome', { name: u.nickname }));
              // 未登录时被拦截的意图：登录成功后自动打开原本要进的弹窗
              if (pendingModal) {
                setModal(pendingModal);
                setPendingModal(null);
              }
            }}
          />
        )}
        {modal === 'enroll' && (
          <EnrollModal
            prefillSchool={enrollPrefill}
            onClose={() => setModal(null)}
            onDone={() => afterDataChange(t('enroll.done'))}
          />
        )}
        {modal === 'story' && (
          <StoryModal
            prefillSchool={storyPrefill}
            myEnrollments={myEnrollments}
            onClose={() => setModal(null)}
            onDone={() => afterDataChange(t('story.published'))}
          />
        )}
        {modal === 'capsule' && (
          <CapsuleModal
            prefillQid={capsulePrefill}
            myEnrollments={myEnrollments}
            onClose={() => setModal(null)}
            onDone={() => afterDataChange(t('panel.capsuleDone'))}
          />
        )}
        {modal === 'leaderboard' && (
          <LeaderboardModal onClose={() => setModal(null)} onOpenSchool={openSchool} />
        )}
        {profileId != null && (
          <ProfileModal
            key={`${profileId}-${profileRefresh}`}
            userId={profileId}
            me={me}
            onClose={() => { setProfileId(null); clearReplay(); }}
            onOpenSchool={(qid) => { setProfileId(null); openSchool(qid); }}
            onReplay={replay}
            onDeleteStory={async (id) => {
              try {
                await api.deleteStory(id);
              } catch (e) {
                if ((e as { status?: number }).status !== 404) {
                  showToast((e as Error).message, true);
                  return;
                }
              }
              setProfileRefresh((k) => k + 1);
              await Promise.all([refreshMe(), refreshWorld()]);
              showToast(t('profile.storyDeleted'));
            }}
            onDeleteEnrollment={async (id) => {
              try {
                await api.deleteEnrollment(id);
              } catch (e) {
                if ((e as { status?: number }).status !== 404) {
                  showToast((e as Error).message, true);
                  return;
                }
              }
              setMyEnrollments((prev) => prev.filter((x) => x.id !== id));
              setProfileRefresh((k) => k + 1);
              await Promise.all([refreshMe(), refreshWorld()]);
              const sel = selectedRef.current;
              if (sel) {
                try { setSelected(await api.school(sel.school.qid)); } catch { /* ignore */ }
              }
              showToast(t('profile.enrollDeleted'));
            }}
          />
        )}
        {toast && <div className={`toast ${toast.err ? 'err' : ''}`}>{toast.msg}</div>}
      </>
    </I18nContext.Provider>
  );
}
