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

// 锁定与本地 globe.gl 匹配的 three-globe@2.45.2 示例纹理，避免 CDN latest 漂移
const EARTH_IMG = 'https://unpkg.com/three-globe@2.45.2/example/img/earth-night.jpg';
const BUMP_IMG = 'https://unpkg.com/three-globe@2.45.2/example/img/earth-topology.png';

// Vite 注入的环境标记（tsconfig 未含 vite/client，故防御式读取）
const IS_DEV = !!(import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV;

interface Ring {
  la: number;
  lo: number;
  lit: number;
}

interface ArcDatum {
  user_id: number;
  nickname: string;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  from: string;
  to: string;
  year: number | null;
}

// labels 层数据：点亮学校 + 选中高亮大点（__sel 标记，name 置空只渲染大圆点）
interface LabelDatum extends GlobePoint {
  __sel?: boolean;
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
  const arcs = useMemo<ArcDatum[]>(() => {
    const list: ArcDatum[] = [];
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

  // 环数据 = 点亮脉冲（仅依赖 litPoints；选中高亮改由 labels 层追加的大点承担，
  // 避免每次选中/取消选中时重建全部脉冲环）
  const rings: Ring[] = useMemo(
    () => litPoints.map((p) => ({ la: p.la, lo: p.lo, lit: p.lit ?? 1 })),
    [litPoints]
  );

  // labels 数据 = 点亮学校 + 选中高亮大点（青色空名 dot）
  const labelData = useMemo<LabelDatum[]>(() => {
    if (!selected) return litPoints;
    return [
      ...litPoints,
      {
        q: selected.qid,
        la: selected.lat,
        lo: selected.lng,
        t: 'university', // labels 层不读该字段，仅满足类型
        name: '',
        __sel: true,
      },
    ];
  }, [litPoints, selected]);

  // 初始化：每次挂载都新建实例，卸载时销毁释放 WebGL 资源（StrictMode 双挂载安全）
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const globe = (Globe as unknown as (cfg: object) => any)({ rendererConfig: { antialias: true, alpha: true } })(el)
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
    if (IS_DEV) {
      (window as unknown as { __globe?: unknown }).__globe = globe; // 调试钩子（仅开发环境）
    }
    globe.pointOfView({ lat: 22, lng: 110, alt: 2.6 }, 0);

    const controls = globe.controls();
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.35;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 115;
    controls.maxDistance = 900;
    // 用户一旦开始交互即永久停转，避免 autoRotate 与拖拽互相拉扯
    controls.addEventListener('start', () => {
      controls.autoRotate = false;
    });

    onReady({
      flyTo: (lat, lng, alt = 0.9) => {
        // 定点飞行视为主动操作，先停自转再移动相机
        globe.controls().autoRotate = false;
        globe.pointOfView({ lat, lng, alt }, 900);
      },
    });

    // resize 用 rAF 合帧，避免高频回调直写画布尺寸
    let raf = 0;
    const resize = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = 0;
        globe.width(el.clientWidth).height(el.clientHeight);
      });
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
      (globe as any)._destructor?.(); // 释放 WebGL 资源与动画帧
      globeRef.current = null;
      if (IS_DEV) {
        delete (window as unknown as { __globe?: unknown }).__globe;
      }
    };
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

  // 静态学校点（合并单次绘制，性能优先；交互通过地球点击反查）；LOD 回退时清空残留
  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
    if (!points.length) {
      g.pointsData([]);
      gridRef.current = new Map();
      return;
    }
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

  // 点亮学校：label 层（金点 + 校名，可点击）+ 选中高亮大点（青色空名 dot）
  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
    g.labelsData(labelData)
      .labelLat('la')
      .labelLng('lo')
      .labelText((p: LabelDatum) => (p.__sel ? '' : p.name ?? ''))
      .labelSize((p: LabelDatum) => (p.__sel ? 0.8 : 0.5 + Math.min(1.1, Math.log2((p.lit ?? 1) + 1) * 0.35)))
      .labelDotRadius((p: LabelDatum) =>
        p.__sel ? 0.85 : 0.34 + Math.min(1.2, Math.log2((p.lit ?? 1) + 1) * 0.38)
      )
      .labelColor((p: LabelDatum) => (p.__sel ? '#6ee7ff' : '#ffd166'))
      .labelResolution(2)
      .labelAltitude(0.012)
      .labelsTransitionDuration(0)
      .onLabelClick((p: LabelDatum) => clickRef.current(p.q));
  }, [labelData]);

  // 点亮脉冲环（选中态不混入，数据只在 litPoints 变化时重建）
  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
    g.ringsData(rings)
      .ringLat('la')
      .ringLng('lo')
      .ringColor(
        () => (t: number) => `rgba(255, 209, 102, ${Math.max(0, 1 - t) * 0.85})`
      )
      .ringMaxRadius((r: Ring) => 3 + Math.min(6, Math.log2((r.lit ?? 1) + 1) * 2))
      .ringPropagationSpeed(() => 1.6)
      .ringRepeatPeriod((r: Ring) => Math.max(800, 2600 - r.lit * 130));
  }, [rings]);

  // 求学轨迹弧线：数据/静态样式（仅 arcs 变化时全量重建）
  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
    g.arcsData(arcs)
      .arcStartLat('startLat')
      .arcStartLng('startLng')
      .arcEndLat('endLat')
      .arcEndLng('endLng')
      .arcAltitudeAutoScale(0.42)
      .arcStroke(0.4)
      .arcDashLength(0.45)
      .arcDashGap(0.18)
      .arcLabel((a: ArcDatum) => `${a.nickname}：${a.from} → ${a.to}`)
      .arcsTransitionDuration(0);
  }, [arcs]);

  // 弧线高亮：只重设两个 accessor（不重传 arcsData），避免切换高亮时全量重建弧线
  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
    g.arcColor((a: ArcDatum) => {
      const [c1, c2] = userColor(a.user_id);
      if (highlightUserId === null || highlightUserId === a.user_id) return [c1, c2];
      return ['rgba(110,140,200,0.06)', 'rgba(110,140,200,0.06)'];
    }).arcDashAnimateTime((a: ArcDatum) => (highlightUserId === a.user_id ? 2400 : 4200));
  }, [highlightUserId]);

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
