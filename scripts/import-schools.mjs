#!/usr/bin/env node
/**
 * import-schools.mjs — data/schools.jsonl + countries.json → SQLite + 前端点层 JSON
 * 可重复运行（增量更新学校信息，保留 lit_count）。
 * 输出：server/data/worldcampus.db、client/public/points/<type>.json
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../server/package.json', import.meta.url));
const Database = require('better-sqlite3');
const { SCHEMA_SQL } = await import('../server/src/schema.js');

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = path.join(ROOT, 'data');
const DB_PATH = path.join(ROOT, 'server', 'data', 'worldcampus.db');
const POINTS_DIR = path.join(ROOT, 'client', 'public', 'points');

// 类型 QID → 桶：优先用 fetch 生成的完整子类树映射，叠加第一轮的旧类型（Q9826/Q149566 等）
const LEGACY_TYPES = {
  Q3918: 'university', Q189004: 'college', Q9826: 'high', Q159334: 'secondary',
  Q149566: 'middle', Q9842: 'primary', Q126807: 'kindergarten', Q3914: 'school',
};
const typeQidMapPath = path.join(DATA_DIR, 'type-qids.json');
const QID_TO_BUCKET = fs.existsSync(typeQidMapPath)
  ? { ...LEGACY_TYPES, ...JSON.parse(fs.readFileSync(typeQidMapPath, 'utf8')) }
  : LEGACY_TYPES;
const BUCKET_PRIORITY = {
  university: 8, college: 7, high: 6, secondary: 5, middle: 4, primary: 3, kindergarten: 2, school: 1,
};

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(POINTS_DIR, { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.exec(SCHEMA_SQL);

// 国家表
const countries = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'countries.json'), 'utf8'));
const insCountry = db.prepare('INSERT INTO countries (iso, name_zh, name_en) VALUES (?, ?, ?) ON CONFLICT(iso) DO UPDATE SET name_zh = excluded.name_zh, name_en = excluded.name_en');
db.transaction(() => countries.forEach((c) => insCountry.run(c.iso, c.zh, c.en)))();
console.log(`国家: ${countries.length} 个已入库`);

// 学校：流式读取 + 全局按 qid 去重（保留优先级最高类型），批量入库
const best = new Map(); // qid -> record
const rl = readline.createInterface({ input: fs.createReadStream(path.join(DATA_DIR, 'schools.jsonl')), crlfDelay: Infinity });
let lineCount = 0;
for await (const line of rl) {
  if (!line.trim()) continue;
  lineCount++;
  let r;
  try { r = JSON.parse(line); } catch { continue; }
  const bucket = QID_TO_BUCKET[r.t] || 'school';
  const prev = best.get(r.q);
  if (!prev || BUCKET_PRIORITY[bucket] > prev.priority) {
    best.set(r.q, { priority: BUCKET_PRIORITY[bucket], zh: r.zh || '', en: r.en || '', na: r.na || '', cc: r.cc || '', bucket, la: r.la, lo: r.lo });
  }
}
console.log(`读取 ${lineCount} 行，去重后 ${best.size} 所学校`);

// 跨源去重：OSM(G 前缀)/Google(O 前缀)行若与 Wikidata(Q 前缀)行同名且相距 <300m 则丢弃
{
  const qGrid = new Map();
  for (const [qid, rec] of best) {
    if (!qid.startsWith('Q')) continue;
    const key = `${Math.floor(rec.la / 2)}:${Math.floor(rec.lo / 2)}`;
    const arr = qGrid.get(key);
    if (arr) arr.push(rec);
    else qGrid.set(key, [rec]);
  }
  const norm = (s) => String(s || '').replace(/[\s·•・()（）【】\[\]]/g, '');
  let lastMatch = null;
  const nearQExists = (rec) => {
    lastMatch = null;
    const cl = Math.floor(rec.la / 2);
    const cg = Math.floor(rec.lo / 2);
    const cosLat = Math.cos((rec.la * Math.PI) / 180);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const arr = qGrid.get(`${cl + i}:${cg + j}`);
        if (!arr) continue;
        for (const q of arr) {
          if (Math.abs(q.la - rec.la) > 0.003) continue;
          if (Math.abs(q.lo - rec.lo) * cosLat > 0.003) continue;
          const a = norm(rec.zh || rec.na || rec.en);
          const b = norm(q.zh || q.na || q.en);
          if (a && b && (a === b || a.includes(b) || b.includes(a))) {
            lastMatch = { osmName: rec.na, osmZh: rec.zh, qName: b, qZh: q.zh, qEn: q.en, qCc: q.cc, dist: `${Math.abs(q.la - rec.la).toFixed(4)}/${Math.abs(q.lo - rec.lo).toFixed(4)}` };
            return true;
          }
        }
      }
    }
    return false;
  };
  let dropped = 0;
  const dropByCc = {};
  let samples = 0;
  for (const [qid, rec] of [...best]) {
    if (!qid.startsWith('Q') && nearQExists(rec)) {
      best.delete(qid);
      dropped++;
      dropByCc[rec.cc] = (dropByCc[rec.cc] || 0) + 1;
      if (samples < 5 && (rec.cc === 'HK' || rec.cc === 'MO')) {
        samples++;
        console.log('  丢弃样本:', JSON.stringify(lastMatch));
      }
    }
  }
  console.log(`跨源去重：丢弃 ${dropped} 所与 Wikidata 重复的 OSM/Google 学校`, JSON.stringify(dropByCc));

// 地理重划港澳台：Wikidata 的 P17 常把港澳学校标为 CN，按坐标修正归属
{
  const inBox = (la, lo, [s, w, n, e]) => la >= s && la <= n && lo >= w && lo <= e;
  const TERRITORIES = [
    // 主区域优先，其次金门/马祖；边界避开深圳蛇口（lng<113.94 时仅认 lat<22.45）、珠海拱北（限纬度上限）
    { cc: 'HK', test: (la, lo) => (lo > 113.94 && inBox(la, lo, [22.13, 113.82, 22.515, 114.44])) || (la < 22.45 && inBox(la, lo, [22.13, 113.82, 22.50, 114.44])) },
    { cc: 'MO', test: (la, lo) => inBox(la, lo, [22.107, 113.521, 22.202, 113.601]) },
    { cc: 'TW', test: (la, lo) => inBox(la, lo, [21.85, 119.3, 25.35, 122.01]) || inBox(la, lo, [24.37, 118.24, 24.52, 118.62]) || inBox(la, lo, [25.9, 119.9, 26.5, 120.6]) },
  ];
  let fixed = 0;
  const fixCount = {};
  for (const rec of best.values()) {
    if (rec.cc === 'HK' || rec.cc === 'MO' || rec.cc === 'TW') continue;
    for (const t of TERRITORIES) {
      if (t.test(rec.la, rec.lo)) {
        rec.cc = t.cc;
        fixed++;
        fixCount[t.cc] = (fixCount[t.cc] || 0) + 1;
        break;
      }
    }
  }
  console.log(`地理重划港澳台: ${fixed} 所`, JSON.stringify(fixCount));
}
}

const insSchool = db.prepare(`
  INSERT INTO schools (qid, name_zh, name_en, name_native, country, type, lat, lng)
  VALUES (@qid, @zh, @en, @na, @cc, @bucket, @la, @lo)
  ON CONFLICT(qid) DO UPDATE SET
    name_zh = excluded.name_zh, name_en = excluded.name_en, name_native = excluded.name_native,
    country = excluded.country, type = excluded.type, lat = excluded.lat, lng = excluded.lng
`);
const records = [...best.entries()].map(([qid, v]) => ({ qid, ...v }));
db.transaction(() => {
  for (let i = 0; i < records.length; i++) insSchool.run(records[i]);
})();
// 库内存量行按坐标修正港澳台归属（覆盖已不在 JSONL 的历史行，如 Wikidata P17=CN 的港澳学校）
db.exec(`
  UPDATE schools SET country =
    CASE
      WHEN (lng > 113.94 AND lat BETWEEN 22.13 AND 22.515 AND lng BETWEEN 113.82 AND 114.44)
        OR (lat < 22.45 AND lat BETWEEN 22.13 AND 22.50 AND lng BETWEEN 113.82 AND 114.44) THEN 'HK'
      WHEN lat BETWEEN 22.107 AND 22.202 AND lng BETWEEN 113.521 AND 113.601 THEN 'MO'
      WHEN (lat BETWEEN 21.85 AND 25.35 AND lng BETWEEN 119.3 AND 122.01)
        OR (lat BETWEEN 24.37 AND 24.52 AND lng BETWEEN 118.24 AND 118.62)
        OR (lat BETWEEN 25.9 AND 26.5 AND lng BETWEEN 119.9 AND 120.6) THEN 'TW'
      ELSE country
    END
  WHERE country IN ('CN','HK','MO','TW')
    AND ((lng > 113.94 AND lat BETWEEN 22.13 AND 22.515 AND lng BETWEEN 113.82 AND 114.44)
      OR (lat < 22.45 AND lat BETWEEN 22.13 AND 22.50 AND lng BETWEEN 113.82 AND 114.44)
      OR (lat BETWEEN 22.107 AND 22.202 AND lng BETWEEN 113.521 AND 113.601)
      OR (lat BETWEEN 21.85 AND 25.35 AND lng BETWEEN 119.3 AND 122.01)
      OR (lat BETWEEN 24.37 AND 24.52 AND lng BETWEEN 118.24 AND 118.62)
      OR (lat BETWEEN 25.9 AND 26.5 AND lng BETWEEN 119.9 AND 120.6));
`);
console.log(`已入库 ${records.length} 所`);

// 前端点层：按类型桶输出紧凑 JSON。Wikidata 行 [qid数字, lat, lng]（客户端补 'Q' 前缀）；
// OSM/Google 行保留字符串 qid（'On123'/'Gabc'）以免与 Wikidata 数字 id 冲突
const byBucket = {};
for (const rec of records) {
  const isQ = /^Q\d+$/.test(rec.qid);
  const id = isQ ? Number(rec.qid.slice(1)) : rec.qid;
  (byBucket[rec.bucket] ??= []).push([id, Math.round(rec.la * 1000) / 1000, Math.round(rec.lo * 1000) / 1000]);
}
const counts = {};
for (const [bucket, arr] of Object.entries(byBucket)) {
  fs.writeFileSync(path.join(POINTS_DIR, `${bucket}.json`), JSON.stringify(arr));
  counts[bucket] = arr.length;
}

// 轻量总览：0.5° 网格聚合（远视角用，文件只有全量的 1/10~1/20）
const CELL = 0.5;
const ovCells = {};
for (const bucket of Object.keys(counts)) {
  const grid = new Map();
  for (const [, la, lo] of byBucket[bucket]) {
    const i = Math.floor(la / CELL);
    const j = Math.floor(lo / CELL);
    const key = `${i}:${j}`;
    const entry = grid.get(key) ?? [(i + 0.5) * CELL, (j + 0.5) * CELL, 0];
    entry[2]++;
    grid.set(key, entry);
  }
  const arr = [...grid.values()];
  fs.writeFileSync(path.join(POINTS_DIR, `overview-${bucket}.json`), JSON.stringify(arr));
  ovCells[bucket] = arr.length;
}
fs.writeFileSync(
  path.join(POINTS_DIR, 'manifest.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), counts, overviewCells: ovCells })
);
console.log('总览网格:', ovCells);
console.log('点层文件:', counts);
db.close();
