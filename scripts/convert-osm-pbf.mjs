#!/usr/bin/env node
/**
 * convert-osm-pbf.mjs — Geofabrik .osm.pbf → 学校 JSONL（大陆全量，本地秒级处理）
 *
 * 前置：brew install osmium-tool && 下载 <region>-latest.osm.pbf 到 data/
 * 用法：node scripts/convert-osm-pbf.mjs data/china-latest.osm.pbf CN
 * 输出追加 data/schools.jsonl（与 Overpass 管线同格式，qid=O<类型首字母><id>，import 按 qid 去重）
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = path.join(ROOT, 'data');
const OUT = path.join(DATA_DIR, 'schools.jsonl');

const pbfPath = process.argv[2];
const cc = process.argv[3] || 'CN';
if (!pbfPath || !fs.existsSync(pbfPath)) {
  console.error('用法: node scripts/convert-osm-pbf.mjs <pbf路径> <国家代码>');
  process.exit(1);
}

// ---- 与 fetch-schools-osm.mjs 保持一致的分桶规则 ----
const BUCKET_QID = {
  university: 'Q3918', college: 'Q189004', high: 'Q9826', secondary: 'Q159334',
  middle: 'Q149566', primary: 'Q9842', kindergarten: 'Q126807', school: 'Q3914',
};
const ZH_PATTERNS = [
  [/高级中[学學]|完全中[学學]/, 'high'],
  [/高[中中學]/, 'high'],
  [/初级中[学學]|初[中中]/, 'middle'],
  [/中[学學]/, 'secondary'],
  [/國民中[学學]|國中/, 'secondary'],
  [/实验小[学學]|中心小[学學]|小[学學]/, 'primary'],
  [/國民小[学學]|國小/, 'primary'],
  [/幼稚[園园]|幼兒[園园]|幼儿[園园]/, 'kindergarten'],
  [/大[学學]/, 'university'],
  [/(职业技术|职业技[術术]|理工|师范[大學]|科技)[学學][院]/, 'college'],
  [/学[院院]/, 'college'],
];
const isCJK = (s) => /[\u4e00-\u9fff\u3400-\u4dbf]/.test(s || '');
function bucketFor(tags, amenity) {
  const name = tags.name || tags['name:zh'] || '';
  if (isCJK(name)) {
    for (const [re, bucket] of ZH_PATTERNS) {
      if (re.test(name)) {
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

// ---- osmium 两步：tags-filter → export（属性带元素 id/type，面/线在 JS 里取质心） ----
const filtered = path.join(DATA_DIR, `schools-${cc}.osm.pbf`);
const geojson = path.join(DATA_DIR, `schools-${cc}.geojson`);
const configPath = path.join(DATA_DIR, 'osmium-export.config.json');
fs.writeFileSync(configPath, JSON.stringify({
  attributes: { type: true, id: true, timestamp: false, version: false, changeset: false, uid: false, user: false },
  linear_tags: true,
  area_tags: true,
}));
console.log('1/3 标签过滤…');
execFileSync('osmium', [
  'tags-filter', pbfPath,
  'nwr/amenity=school', 'nwr/amenity=university', 'nwr/amenity=college', 'nwr/amenity=kindergarten',
  '--overwrite', '-o', filtered,
], { stdio: 'inherit' });
console.log('2/3 导出 GeoJSON…');
execFileSync('osmium', [
  'export', filtered, '--config', configPath,
  '--geometry-types', 'point,linestring,polygon', '--overwrite', '-o', geojson,
], { stdio: 'inherit' });
console.log('3/3 转 JSONL…');

const fc = JSON.parse(fs.readFileSync(geojson, 'utf8'));
const rows = [];
const seen = new Set();
function centroidOf(geometry) {
  if (!geometry) return null;
  if (geometry.type === 'Point') return geometry.coordinates;
  let coords;
  if (geometry.type === 'Polygon') coords = geometry.coordinates[0] || [];
  else if (geometry.type === 'MultiPolygon') coords = (geometry.coordinates[0] || [[]])[0] || [];
  else if (geometry.type === 'LineString') coords = geometry.coordinates || [];
  else if (geometry.type === 'MultiLineString') coords = (geometry.coordinates[0] || []);
  else return null;
  if (!coords.length) return null;
  let x = 0, y = 0;
  for (const [lng, lat] of coords) { x += lng; y += lat; }
  return [x / coords.length, y / coords.length];
}

let dbg = { total: 0, noName: 0, noCenter: 0, noId: 0 };
for (const f of fc.features || []) {
  dbg.total++;
  const tags = f.properties || {};
  const name = tags.name;
  if (!name) { dbg.noName++; continue; }
  const center = centroidOf(f.geometry);
  if (!center) { dbg.noCenter++; continue; }
  const [lng, lat] = center;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
  const rawId = `${tags['@type'] ?? tags.type ?? 'n'}${tags['@id'] ?? tags.id ?? f.id ?? ''}`;
  if (rawId === 'n') { dbg.noId++; continue; }
  const m = String(rawId).match(/^(node|way|relation|n|w|r)(\d+)$/);
  const q = m ? `O${m[1][0]}${m[2]}` : `Oh${String(rawId)}`;
  if (seen.has(q)) continue;
  seen.add(q);
  const bucket = bucketFor(tags, tags.amenity);
  rows.push({
    q,
    t: BUCKET_QID[bucket],
    la: Math.round(lat * 1e4) / 1e4,
    lo: Math.round(lng * 1e4) / 1e4,
    zh: tags['name:zh'] || (isCJK(name) ? name : ''),
    en: tags['name:en'] || (!isCJK(name) ? name : ''),
    na: name,
    cc,
  });
}
fs.appendFileSync(OUT, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(`新增 ${rows.length} 所（${cc}）→ ${OUT}`);
console.log('分阶段:', JSON.stringify(dbbFix(dbg)));
function dbbFix(d) { return d; }
// 中间产物保留供调试（重跑会覆盖）
