#!/usr/bin/env node
/**
 * fetch-schools-osm.mjs — 从 OpenStreetMap (Overpass API) 采集学校，重点：中国大陆/香港/澳门/台湾
 *
 * Wikidata 在大中华区覆盖薄弱，OSM 恰好相反（港澳台极好、大陆城市区良好）。
 * 查询 amenity ∈ {school, university, college, kindergarten}（含自适应细分防超时），
 * 中文名按模式智能分桶（中学/小学/初中/高中/幼儿园/大学/学院），
 * 输出与 Wikidata 管线同格式追加 data/schools.jsonl（qid = O<类型首字母><osm id>，import 时做跨源地理去重）。
 * 断点续传：data/osm-progress.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = path.join(ROOT, 'data');
const OUT = path.join(DATA_DIR, 'schools.jsonl');
const PROGRESS_FILE = path.join(DATA_DIR, 'osm-progress.json');
const UA = 'WorldCampus/1.0 (world-campus project; local dev)';

// Overpass 镜像轮换
const MIRRORS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

// 桶 → 规范 QID（import 的 QID_TO_BUCKET 能映射）
const BUCKET_QID = {
  university: 'Q3918',
  college: 'Q189004',
  high: 'Q9826',
  secondary: 'Q159334',
  middle: 'Q149566',
  primary: 'Q9842',
  kindergarten: 'Q126807',
  school: 'Q3914',
};

// 中文名模式 → 桶（顺序敏感：先匹配更具体的）
const ZH_PATTERNS = [
  [/高级中[学學]|完全中[学學]/, 'high'],
  [/高[中中學]/, 'high'],
  [/初级中[学學]|初[中中]/, 'middle'],
  [/中[学學]/, 'secondary'],
  [/國民中[学學]|國中/, 'secondary'], // 台湾
  [/实验小[学學]|中心小[学學]|小[学學]/, 'primary'],
  [/國民小[学學]|國小/, 'primary'], // 台湾
  [/幼稚[園园]|幼兒[園园]|幼儿[園园]/, 'kindergarten'],
  [/大[学學]/, 'university'],
  [/(职业技术|职业技[術术]|理工|师范[大學]|科技)[学學][院]/, 'college'],
  [/学[院院]/, 'college'],
];

function isCJK(s) {
  return /[\u4e00-\u9fff\u3400-\u4dbf]/.test(s || '');
}

function bucketFor(tags, amenity) {
  const name = tags.name || tags['name:zh'] || '';
  if (isCJK(name)) {
    for (const [re, bucket] of ZH_PATTERNS) {
      if (re.test(name)) {
        // 名称说“中学”但 amenity=kindergarten 时以 amenity 为准
        if (amenity === 'kindergarten' && bucket !== 'kindergarten') break;
        return bucket;
      }
    }
  }
  if (amenity === 'university') return 'university';
  if (amenity === 'college') return 'college';
  if (amenity === 'kindergarten') return 'kindergarten';
  return 'school';
}

// ---------- 区域配置：港澳台用 ISO 精确区域；大陆 bbox 分块（南方网格会覆盖到港澳台元素，靠先跑港澳台+同名去重排除） ----------
const REGIONS = [
  { cc: 'HK', name: '香港', iso: 'HK', fallbackBoxes: [[22.14, 113.84, 22.52, 114.44]] },
  { cc: 'MO', name: '澳门', iso: 'MO', fallbackBoxes: [[22.10, 113.52, 22.24, 113.63]] },
  { cc: 'TW', name: '台湾', iso: 'TW', fallbackBoxes: [[21.85, 119.9, 25.35, 122.01], [24.37, 118.24, 24.52, 118.62], [25.9, 119.9, 26.5, 120.6]] },
  { cc: 'CN', name: '中国大陆', boxes: tileBoxes(17.8, 73.4, 53.6, 135.1, 3, 6) }, // 6°×12° 起步，过载自适应细分
];

function tileBoxes(s, w, n, e, latStep, lngStep) {
  const boxes = [];
  for (let lat = s; lat < n; lat += latStep) {
    for (let lng = w; lng < e; lng += lngStep) {
      boxes.push([lat, lng, Math.min(lat + latStep, n), Math.min(lng + lngStep, e)]);
    }
  }
  return boxes;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function overpass(query, { timeoutMs = 100_000 } = {}) {
  let lastErr;
  for (let i = 0; i < MIRRORS.length; i++) {
    const url = MIRRORS[(mirrorIdx + i) % MIRRORS.length];
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }),
      });
      if (res.status === 429 || res.status === 504) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
      const json = await res.json();
      if (json.remark && /timed out|runtime error/i.test(json.remark)) throw new Error('partial: ' + json.remark.slice(0, 60));
      mirrorIdx = (mirrorIdx + i) % MIRRORS.length; // 记住可用的镜像
      return json;
    } catch (e) {
      lastErr = e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}
let mirrorIdx = 0;

function boxStr([s, w, n, e]) {
  return `${s},${w},${n},${e}`;
}

function queryBox(box) {
  return `[out:json][timeout:90];
nwr["amenity"~"^(school|university|college|kindergarten)$"](${boxStr(box)});
out center tags;`;
}

function queryArea(iso, amenityRe = '^(school|university|college|kindergarten)$') {
  return `[out:json][timeout:250];
area["ISO3166-1"="${iso}"]->.a;
nwr["amenity"~"${amenityRe}"](area.a);
out center tags;`;
}

async function fetchArea(region) {
  // 1) 区域单查询（regex 一次拿全部类型）
  try {
    return parseElements(await overpass(queryArea(region.iso)), region.cc);
  } catch (e) {
    console.log(`  区域单查询失败(${String(e.message).slice(0, 60)})，按类型拆分…`);
  }
  // 2) 按类型拆分（失败逐类型记日志）
  const all = [];
  const failed = [];
  let lastErr;
  for (const t of ['school', 'university', 'college', 'kindergarten']) {
    try {
      all.push(...parseElements(await overpass(queryArea(region.iso, `^${t}$`)), region.cc));
      await sleep(800);
    } catch (e) {
      failed.push(t);
      lastErr = e;
      console.log(`  类型 ${t} 查询失败: ${String(e.message).slice(0, 80)}`);
    }
  }
  if (failed.length && failed.length < 4) console.log(`  按类型拆分部分失败: ${failed.join('/')}（该类型本轮缺数）`);
  // 3) 全部类型失败才走收紧 bbox 兜底；无兜底则上抛，由 main 记入 failed 待重试
  if (failed.length === 4) {
    if (region.fallbackBoxes) {
      console.log('  区域查询全失败，用收紧 bbox 兜底…');
      for (const b of region.fallbackBoxes) {
        all.push(...(await fetchBox(b, region.cc)));
        await sleep(800);
      }
    } else {
      throw lastErr ?? new Error('区域查询全失败');
    }
  }
  return all;
}

// 全局去重网格（同名 + <300m 视为同一所）
const dupoGrid = new Map();
function isDuplicate(name, lat, lng) {
  const key = `${Math.round(lat / 4)}:${Math.round(lng / 4)}`;
  const arr = dupoGrid.get(key) ?? [];
  for (const p of arr) {
    if (p.name === name && Math.abs(p.lat - lat) < 0.003 && Math.abs(p.lng - lng) < 0.003) return true;
  }
  arr.push({ name, lat, lng });
  dupoGrid.set(key, arr);
  return false;
}

function parseElements(json, cc) {
  const rows = [];
  for (const el of json.elements || []) {
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    const tags = el.tags;
    if (lat == null || !tags?.name) continue; // 无名学校对搜索无意义
    const name = tags.name;
    if (isDuplicate(name, lat, lng)) continue;
    const bucket = bucketFor(tags, tags.amenity);
    rows.push({
      q: `O${el.type[0]}${el.id}`,
      t: BUCKET_QID[bucket],
      la: Math.round(lat * 1e4) / 1e4,
      lo: Math.round(lng * 1e4) / 1e4,
      zh: tags['name:zh'] || (isCJK(name) ? name : ''),
      en: tags['name:en'] || (!isCJK(name) ? name : ''),
      na: name,
      cc,
    });
  }
  return rows;
}

async function fetchBox(box, cc, depth = 0) {
  try {
    const json = await overpass(queryBox(box));
    return parseElements(json, cc);
  } catch (e) {
    if (depth < 2) {
      // 超时/限流 → 四分再试
      const [s, w, n, e] = box;
      const midLat = (s + n) / 2;
      const midLng = (w + e) / 2;
      console.log(`    超载，细分 [${boxStr(box)}]…`);
      const subs = [
        [s, w, midLat, midLng],
        [s, midLng, midLat, e],
        [midLat, w, n, midLng],
        [midLat, midLng, n, e],
      ];
      const all = [];
      for (const b of subs) {
        all.push(...(await fetchBox(b, cc, depth + 1)));
        await sleep(800);
      }
      return all;
    }
    console.log(`    放弃 [${boxStr(box)}]: ${String(e.message).slice(0, 80)}`);
    throw e; // 上抛给 main 记入 failed（不标 done，下次运行重试）
  }
}

async function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  // ---------- 简单文件锁：防止并发实例双写 schools.jsonl / progress ----------
  const LOCK_FILE = path.join(DATA_DIR, 'fetch.lock');
  let lockFd;
  try {
    lockFd = fs.openSync(LOCK_FILE, 'wx');
  } catch {
    console.error(`已有拉取进程在运行（${LOCK_FILE} 被占用），本次退出。`);
    process.exit(1);
  }
  fs.writeSync(lockFd, String(process.pid));
  const releaseLock = () => {
    try { fs.closeSync(lockFd); } catch {}
    try { fs.unlinkSync(LOCK_FILE); } catch {}
  };
  process.on('exit', releaseLock);
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => { releaseLock(); process.exit(sig === 'SIGINT' ? 130 : 143); });
  }

  const progress = fs.existsSync(PROGRESS_FILE)
    ? JSON.parse(fs.readFileSync(PROGRESS_FILE, 'utf8'))
    : { done: [], failed: {} };
  progress.done ??= [];
  progress.failed ??= {};
  const doneSet = new Set(progress.done);
  let total = 0;

  for (const region of REGIONS) {
    if (region.iso) {
      const key = `${region.cc}:area`;
      if (doneSet.has(key)) continue;
      console.log(`\n===== ${region.name} (${region.cc}) ISO 区域 =====`);
      try {
        const rows = await fetchArea(region);
        if (rows.length) fs.appendFileSync(OUT, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
        total += rows.length;
        console.log(`  ${rows.length} 所 (本次累计 ${total})`);
        progress.done.push(key); // 成功才标 done
        delete progress.failed[key];
      } catch (e) {
        progress.failed[key] = String(e.message).slice(0, 120); // 失败记档，下次运行重试
        console.log(`  FAILED: ${String(e.message).slice(0, 120)}`);
      }
      fs.writeFileSync(PROGRESS_FILE, JSON.stringify(progress));
      await sleep(2000);
      continue;
    }
    console.log(`\n===== ${region.name} (${region.cc}) ${region.boxes.length} 个网格 =====`);
    for (let i = 0; i < region.boxes.length; i++) {
      const key = `${region.cc}:${i}:${region.boxes[i].join(',')}`;
      if (doneSet.has(key)) continue;
      process.stdout.write(`  [${i + 1}/${region.boxes.length}] [${region.boxes[i].join(',')}] … `);
      try {
        const rows = await fetchBox(region.boxes[i], region.cc);
        if (rows.length) fs.appendFileSync(OUT, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
        total += rows.length;
        console.log(`${rows.length} 所 (本次累计 ${total})`);
        progress.done.push(key); // 成功才标 done
        delete progress.failed[key];
      } catch (e) {
        progress.failed[key] = String(e.message).slice(0, 120); // 失败记档，下次运行重试
        console.log(`FAILED: ${String(e.message).slice(0, 120)}`);
      }
      fs.writeFileSync(PROGRESS_FILE, JSON.stringify(progress));
      await sleep(2000);
    }
  }
  console.log(`\n===== 完成：本次新增 ${total} 所 =====`);
  const failedKeys = Object.keys(progress.failed);
  if (failedKeys.length) console.log(`失败待重试: ${failedKeys.length} 个 → ${failedKeys.join(', ')}`);
}

main().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});
