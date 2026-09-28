#!/usr/bin/env node
/**
 * fetch-schools-google.mjs — 用 Google Places API (v1) 采集学校（可选补充源）
 *
 * 需要：export GOOGLE_MAPS_API_KEY=...（Places API 需在 GCP 启用并绑卡，注意配额费用；
 *       Google 服务条款对地点数据的缓存有时长限制，长期入库请自行评估合规，个人实验用途）。
 * 用法：node scripts/fetch-schools-google.mjs [--region=cn|hk|mo|tw|all] [--step=0.15]
 * 网格步长越小越全但请求越多（0.15° ≈ 15km，一格一请求，港澳台全量约 600+ 请求）。
 * 输出与 Wikidata/OSM 管线同格式追加 data/schools.jsonl，qid = G<placeId 哈希>。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = path.join(ROOT, 'data');
const OUT = path.join(DATA_DIR, 'schools.jsonl');
const KEY = process.env.GOOGLE_MAPS_API_KEY;
if (!KEY) {
  console.error('未检测到 GOOGLE_MAPS_API_KEY。请先 export GOOGLE_MAPS_API_KEY=你的密钥（需启用 Places API）。\n' +
    '提示：免费替代方案 OpenStreetMap 管线无需 Key：npm run fetch:schools:osm');
  process.exit(1);
}

const REGIONS = {
  hk: { cc: 'HK', name: '香港', box: [22.13, 113.82, 22.58, 114.51] },
  mo: { cc: 'MO', name: '澳门', box: [22.10, 113.52, 22.24, 113.63] },
  tw: { cc: 'TW', name: '台湾', box: [21.85, 118.0, 25.35, 122.01] },
  cn: { cc: 'CN', name: '中国大陆', box: [18.0, 73.5, 53.5, 135.0] },
};

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const regionKeys = (args.region || 'hk,mo,tw').split(',');
const step = Number(args.step || 0.15);

// Places 类型 → 桶 QID
const TYPE_BUCKET = {
  university: 'Q3918',
  college: 'Q189004',
  school: 'Q3914',
  primary_school: 'Q9842',
  secondary_school: 'Q159334',
  kindergarten: 'Q126807',
};

const isCJK = (s) => /[\u4e00-\u9fff]/.test(s || '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function searchNearby(sw, ne) {
  const res = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': KEY,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.location,places.primaryType',
    },
    body: JSON.stringify({
      includedTypes: Object.keys(TYPE_BUCKET),
      maxResultCount: 20,
      locationRestriction: {
        rectangle: {
          southwest: { latitude: sw[0], longitude: sw[1] },
          northeast: { latitude: ne[0], longitude: ne[1] },
        },
      },
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).places || [];
}

async function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const seen = new Set();
  let total = 0;
  for (const rk of regionKeys) {
    const region = REGIONS[rk];
    if (!region) continue;
    const { box, cc, name } = region;
    const lats = Math.ceil((box[2] - box[0]) / step);
    const lngs = Math.ceil((box[3] - box[1]) / step);
    console.log(`===== ${name}（${lats * lngs} 个网格，步长 ${step}°）=====`);
    for (let i = 0; i < lats; i++) {
      for (let j = 0; j < lngs; j++) {
        const sw = [box[0] + i * step, box[1] + j * step];
        const ne = [Math.min(sw[0] + step, box[2]), Math.min(sw[1] + step, box[3])];
        try {
          const places = await searchNearby(sw, ne);
          const rows = [];
          for (const p of places) {
            if (seen.has(p.id)) continue;
            seen.add(p.id);
            const text = p.displayName?.text || '';
            if (!text) continue;
            const t = TYPE_BUCKET[p.primaryType] || 'Q3914';
            rows.push({
              q: 'G' + crypto.createHash('sha1').update(p.id).digest('hex').slice(0, 15),
              t,
              la: Math.round(p.location.latitude * 1e4) / 1e4,
              lo: Math.round(p.location.longitude * 1e4) / 1e4,
              zh: isCJK(text) ? text : '',
              en: isCJK(text) ? '' : text,
              na: text,
              cc,
            });
          }
          if (rows.length) fs.appendFileSync(OUT, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
          total += rows.length;
        } catch (e) {
          console.log(`  网格 ${sw.map((x) => x.toFixed(2))} 失败: ${String(e.message).slice(0, 80)}`);
        }
        await sleep(300);
      }
      console.log(`  纬度行 ${i + 1}/${lats} 完成（累计 ${total}）`);
    }
  }
  console.log(`\n完成：新增 ${total} 所（含配额消耗约 ${seen.size ? '见 GCP 控制台' : 0}）`);
}

main().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});
