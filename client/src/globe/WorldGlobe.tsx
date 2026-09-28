import { useEffect, useMemo, useRef } from 'react';
import Globe from 'globe.gl';
import { GlobePoint, Trajectory, TYPE_COLORS, userColor, schoolName } from '../types';

export interface GlobeHandle {
  flyTo: (lat: number, lng: number, alt?: number) => void;
}

interface Props {
  points: GlobePoint[];
  onPovChange?: (pov: { lat: number; lng: number; alt: number }) => void;
  litPoints: GlobePoint[];
  trajectories: Trajectory[];
  selected: { qid: string; lat: number; lng: number } | null;
  highlightUserId: number | null;
  onSchoolClick: (qid: string) => void;
  onReady: (handle: GlobeHandle) => void;
}

const EARTH_IMG = 'https://unpkg.com/three-globe/example/img/earth-night.jpg';
const BUMP_IMG = 'https://unpkg.com/three-globe/example/img/earth-topology.png';

interface Ring {
  la: number;
  lo: number;
  k: 'lit' | 'sel';
  lit: number;
}

export default function WorldGlobe({
  points,
  onPovChange,
  litPoints,
  trajectories,
  selected,
  highlightUserId,
  onSchoolClick,
  onReady,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const globeRef = useRef<any>(null);
  const clickRef = useRef(onSchoolClick);
  clickRef.current = onSchoolClick;
  // 最近学校反查网格（cell 2°，供地球表面点击反查）
  const gridRef = useRef(new Map<string, GlobePoint[]>());

  // 轨迹 → 弧线
  const arcs = useMemo(() => {
    const list: {
      user_id: number;
      nickname: string;
      startLat: number;
      startLng: number;
      endLat: number;
      endLng: number;
      from: string;
      to: string;
      year: number | null;
    }[] = [];
    for (const t of trajectories) {
      const segs = [...t.segs].sort(
        (a, b) => (a.start_year ?? a.class_year ?? 9999) - (b.start_year ?? b.class_year ?? 9999)
      );
      for (let i = 1; i < segs.length; i++) {
        list.push({
          user_id: t.userId,
          nickname: t.nickname,
          startLat: segs[i - 1].lat,
          startLng: segs[i - 1].lng,
          endLat: segs[i].lat,
          endLng: segs[i].lng,
          from: schoolName(segs[i - 1]),
          to: schoolName(segs[i]),
          year: segs[i].start_year ?? segs[i].class_year ?? null,
        });
      }
    }
    return list;
  }, [trajectories]);

  // 环数据 = 点亮脉冲 + 选中高亮
  const rings: Ring[] = useMemo(() => {
    const base: Ring[] = litPoints.map((p) => ({ la: p.la, lo: p.lo, k: 'lit', lit: p.lit ?? 1 }));
    if (selected) base.push({ la: selected.lat, lo: selected.lng, k: 'sel', lit: 0 });
    return base;
  }, [litPoints, selected]);

  // 初始化（globe 实例只建一次；resize 观察每次挂载都要接上，避免 StrictMode 双挂载/晚布局后画布停在 0 尺寸）
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let globe = globeRef.current;
    if (!globe) {
      globe = (Globe as unknown as (cfg: object) => any)({ rendererConfig: { antialias: true, alpha: true } })(el)
        .backgroundColor('rgba(0,0,0,0)')
        .showAtmosphere(true)
        .atmosphereColor('#5f9fff')
        .atmosphereAltitude(0.16)
        .globeImageUrl(EARTH_IMG)
        .bumpImageUrl(BUMP_IMG)
        .onGlobeClick((latLng: { lat: number; lng: number }) => {
          const near = nearestPoint(gridRef.current, latLng.lat, latLng.lng);
          if (near) clickRef.current(near.q);
        });
      globeRef.current = globe;
      (window as unknown as { __globe?: unknown }).__globe = globe; // 调试钩子
      globe.pointOfView({ lat: 22, lng: 110, alt: 2.6 }, 0);

      const controls = globe.controls();
      controls.autoRotate = true;
      controls.autoRotateSpeed = 0.35;
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.minDistance = 115;
      controls.maxDistance = 900;

      onReady({
        flyTo: (lat, lng, alt = 0.9) => globe.pointOfView({ lat, lng, alt }, 900),
      });
    }
    const resize = () => {
      globe!.width(el.clientWidth).height(el.clientHeight);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 视角轮询：供上层实现「放大加载该区域明细」的轻量两级策略。
  // 注意：不能调用 g.pointOfView() 读值（会以 undefined 触发 setter 导致相机被重置），
  // 直接从相机位置反算 lat/lng/alt。
  useEffect(() => {
    const timer = window.setInterval(() => {
      const g = globeRef.current;
      if (!g || !onPovChange) return;
      const cam = g.camera();
      const d = cam.position.length();
      if (!Number.isFinite(d) || d === 0) return;
      const polar = Math.acos(cam.position.y / d);
      const rot = Math.atan2(cam.position.z, cam.position.x);
      const lat = 90 - (polar * 180) / Math.PI;
      const lng = 90 - (rot * 180) / Math.PI;
      onPovChange({ lat, lng: lng > 180 ? lng - 360 : lng < -180 ? lng + 360 : lng, alt: d / 100 - 1 });
    }, 700);
    return () => window.clearInterval(timer);
  }, [onPovChange]);

  // 静态学校点（合并单次绘制，性能优先；交互通过地球点击反查）
  useEffect(() => {
    const g = globeRef.current;
    if (!g || !points.length) return;
    g.pointsData(points)
      .pointLat('la')
      .pointLng('lo')
      .pointColor((p: GlobePoint) => TYPE_COLORS[p.t] ?? '#6b7fa8')
      .pointAltitude(0.006)
      .pointRadius((p: GlobePoint) => (p.cnt ? 0.3 : 0.16))
      .pointsMerge(true)
      .pointsTransitionDuration(0);
    const grid = new Map<string, GlobePoint[]>();
    for (const p of points) {
      const key = `${Math.floor(p.la / 2)}:${Math.floor(p.lo / 2)}`;
      const arr = grid.get(key);
      if (arr) arr.push(p);
      else grid.set(key, [p]);
    }
    gridRef.current = grid;
  }, [points]);

  // 点亮学校：label 层（金点 + 校名，可点击）+ 脉冲环
  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
    g.labelsData(litPoints)
      .labelLat('la')
      .labelLng('lo')
      .labelText((p: GlobePoint) => p.name ?? '')
      .labelSize((p: GlobePoint) => 0.5 + Math.min(1.1, Math.log2((p.lit ?? 1) + 1) * 0.35))
      .labelDotRadius((p: GlobePoint) => 0.34 + Math.min(1.2, Math.log2((p.lit ?? 1) + 1) * 0.38))
      .labelColor(() => '#ffd166')
      .labelResolution(2)
      .labelAltitude(0.012)
      .onLabelClick((p: GlobePoint) => clickRef.current(p.q));
  }, [litPoints]);

  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
    g.ringsData(rings)
      .ringLat('la')
      .ringLng('lo')
      .ringColor((r: Ring) =>
        r.k === 'sel'
          ? (t: number) => `rgba(110, 231, 255, ${Math.max(0, 1 - t)})`
          : (t: number) => `rgba(255, 209, 102, ${Math.max(0, 1 - t) * 0.85})`
      )
      .ringMaxRadius((r: Ring) => (r.k === 'sel' ? 5 : 3 + Math.min(6, Math.log2((r.lit ?? 1) + 1) * 2)))
      .ringPropagationSpeed((r: Ring) => (r.k === 'sel' ? 4 : 1.6))
      .ringRepeatPeriod((r: Ring) => (r.k === 'sel' ? 700 : Math.max(800, 2600 - r.lit * 130)));
  }, [rings]);

  // 求学轨迹弧线
  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
    g.arcsData(arcs)
      .arcStartLat('startLat')
      .arcStartLng('startLng')
      .arcEndLat('endLat')
      .arcEndLng('endLng')
      .arcColor((a: (typeof arcs)[number]) => {
        const [c1, c2] = userColor(a.user_id);
        if (highlightUserId === null || highlightUserId === a.user_id) return [c1, c2];
        return ['rgba(110,140,200,0.06)', 'rgba(110,140,200,0.06)'];
      })
      .arcAltitudeAutoScale(0.42)
      .arcStroke((a: (typeof arcs)[number]) => (highlightUserId === a.user_id ? 1.1 : 0.4))
      .arcDashLength(0.45)
      .arcDashGap(0.18)
      .arcDashAnimateTime((a: (typeof arcs)[number]) => (highlightUserId === a.user_id ? 2400 : 4200))
      .arcLabel((a: (typeof arcs)[number]) => `${a.nickname}：${a.from} → ${a.to}`);
  }, [arcs, highlightUserId]);

  return <div ref={containerRef} style={{ width: '100%', height: '100%' }} />;
}

// 在 3x3 邻域网格内找最近学校（度数近似距离，2.2 ≈ 1.5°内有效）
function nearestPoint(grid: Map<string, GlobePoint[]>, lat: number, lng: number): GlobePoint | null {
  const cl = Math.floor(lat / 2);
  const cg = Math.floor(lng / 2);
  let best: GlobePoint | null = null;
  let bestD = Infinity;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const arr = grid.get(`${cl + i}:${cg + j}`);
      if (!arr) continue;
      for (const p of arr) {
        const d = (p.la - lat) ** 2 + ((p.lo - lng) * Math.cos((lat * Math.PI) / 180)) ** 2;
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
    }
  }
  return bestD <= 2.2 ? best : null;
}
