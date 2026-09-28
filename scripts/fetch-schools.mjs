#!/usr/bin/env node
/**
 * fetch-schools.mjs — 从 Wikidata 拉取全球学校数据（含坐标、多语言名称、国家）
 *
 * 类型策略：先枚举学校类型 QID 的完整子类树（P279*，纯子类图查询很快），
 * 因为多数大学在 Wikidata 的 P31 是 Q3918 的子类（public/private university 等）而非 Q3918 本身。
 * 数据策略：按国家(ISO2) 分片查询，避免全量递归+坐标联表超时。
 * 单国失败自动降级：整国查询 → 按 QID 取模分片。
 * 断点续传：data/fetch-progress.json（v2，按当前类型集）。可重复运行。
 * 输出：data/type-qids.json、data/countries.json、data/schools.jsonl（每行一校，import 时按类型优先级去重）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = path.join(ROOT, 'data');
const OUT_SCHOOLS = path.join(DATA_DIR, 'schools.jsonl');
const OUT_COUNTRIES = path.join(DATA_DIR, 'countries.json');
const OUT_TYPES = path.join(DATA_DIR, 'type-qids.json');
const PROGRESS_FILE = path.join(DATA_DIR, 'fetch-progress.json');
const UA = 'WorldCampus/1.0 (world-campus project; local dev) node';
const ENDPOINT = 'https://query.wikidata.org/sparql';

// 根类型 → 桶名（越靠前优先级越高；import 脚本按此去重）
const ROOTS = [
  ['Q3918', 'university'],
  ['Q189004', 'college'],
  ['Q159334', 'secondary'],
  ['Q9842', 'primary'],
  ['Q126807', 'kindergarten'],
  ['Q3914', 'school'],
];

fs.mkdirSync(DATA_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sparql(query, { timeoutMs = 120_000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/sparql-results+json',
      },
      body: new URLSearchParams({ query, format: 'json' }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// ---------- 第一步：枚举类型子类树 ----------
async function buildTypeMap() {
  if (fs.existsSync(OUT_TYPES)) return JSON.parse(fs.readFileSync(OUT_TYPES, 'utf8'));
  const map = {}; // qid -> bucket
  // 按优先级从低到高处理，高优先级后写覆盖低优先级：
  // 同一类型同时属于多棵树时（如 secondary ⊂ school、部分大学类型 ⊂ school），归属优先级最高的桶
  for (const [rootQid, bucket] of [...ROOTS].reverse()) {
    const q = `SELECT DISTINCT ?t WHERE { ?t wdt:P279* wd:${rootQid} }`;
    const json = await sparql(q, { timeoutMs: 180_000 });
    const qids = json.results.bindings.map((b) => b.t.value.split('/').pop());
    console.log(`类型树 ${rootQid} (${bucket}): ${qids.length} 个类型`);
    for (const qid of qids) map[qid] = bucket; // 覆盖写
  }
  fs.writeFileSync(OUT_TYPES, JSON.stringify(map, null, 0));
  console.log(`类型映射共 ${Object.keys(map).length} 个 QID → ${OUT_TYPES}`);
  return map;
}

// ---------- 第二步：按国家拉取 ----------
const coordRe = /^Point\(([-\d.]+) ([-\d.]+)\)$/;

function makeParser(typeMap) {
  const priority = {}; // qid -> 数字优先级（按 ROOTS 顺序）
  for (const [qid, bucket] of Object.entries(typeMap)) {
    priority[qid] = ROOTS.findIndex(([, b]) => b === bucket);
  }
  return function parseRows(json) {
    const out = new Map();
    for (const b of json.results.bindings) {
      const qid = b.item.value.split('/').pop();
      const typeQid = b.t.value.split('/').pop();
      if (!(typeQid in priority)) continue; // VALUES 之外的漏网类型，忽略
      const m = b.coord?.value.match(coordRe);
      if (!m) continue;
      const lng = Math.round(parseFloat(m[1]) * 1e4) / 1e4;
      const lat = Math.round(parseFloat(m[2]) * 1e4) / 1e4;
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
      const rec = {
        q: qid,
        t: typeQid,
        lo: lng,
        la: lat,
        zh: b.zh?.value ?? '',
        en: b.en?.value ?? '',
        na: b.na?.value ?? '',
        cc: b.cc?.value ?? '',
      };
      const prev = out.get(qid);
      if (!prev || priority[rec.t] < priority[prev.t]) out.set(qid, rec);
    }
    return [...out.values()];
  };
}

function schoolQuery(iso, typeQids) {
  const values = typeQids.map((q) => `wd:${q}`).join(' ');
  const lines = [
    'SELECT ?item ?t ?coord ?zh ?en ?na ?cc WHERE {',
    `VALUES ?t { ${values} }`,
    '?item wdt:P31 ?t .',
    '?item wdt:P625 ?coord .',
    '?item wdt:P17 ?country . ?country wdt:P297 ?cc .',
    `FILTER(?cc = "${iso}")`,
    'OPTIONAL { ?item rdfs:label ?zh FILTER(LANG(?zh) = "zh") }',
    'OPTIONAL { ?item rdfs:label ?en FILTER(LANG(?en) = "en") }',
    'OPTIONAL { ?item wdt:P1705 ?na }',
    '}',
  ];
  return lines.join('\n');
}

async function queryCountry(iso, typeQids, parseRows) {
  // 1) 整国一次查询（小国家快路径）
  try {
    return parseRows(await sparql(schoolQuery(iso, typeQids)));
  } catch (e) {
    console.log(`  [${iso}] 整国查询失败(${e.message.slice(0, 80)})，降级按类型分块…`);
  }
  // 2) 类型分块（每块 300，再失败细分 75）。SPARQL 无取模运算符，只能按类型或范围切分。
  let all = [];
  const failedChunks = [];
  for (let size of [300, 75]) {
    if (size === 75) console.log(`  [${iso}] 300 块仍有失败，细分到 75…`);
    const todo = size === 300 ? [typeQids] : failedChunks.splice(0);
    let idx = 0;
    while (idx < todo.length) {
      const chunk = todo[idx];
      try {
        all.push(...parseRows(await sparql(schoolQuery(iso, chunk))));
      } catch (e) {
        if (size === 300) failedChunks.push(...splitList(chunk, 75));
        else failedChunks.push(chunk);
      }
      idx++;
      await sleep(250);
    }
    if (failedChunks.length === 0) break;
  }
  if (failedChunks.length) throw new Error(`${failedChunks.length} 个类型块失败`);
  const byQid = new Map();
  for (const r of all) if (!byQid.has(r.q)) byQid.set(r.q, r);
  return [...byQid.values()];
}

function splitList(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function fetchCountries() {
  if (fs.existsSync(OUT_COUNTRIES)) return JSON.parse(fs.readFileSync(OUT_COUNTRIES, 'utf8'));
  const q = `SELECT DISTINCT ?iso ?zh ?en WHERE {
    ?c wdt:P297 ?iso .
    OPTIONAL { ?c rdfs:label ?zh FILTER(LANG(?zh) = "zh") }
    OPTIONAL { ?c rdfs:label ?en FILTER(LANG(?en) = "en") }
  }`;
  const json = await sparql(q);
  const seen = new Set();
  const uniq = json.results.bindings
    .map((b) => ({ iso: b.iso.value, zh: b.zh?.value ?? '', en: b.en?.value ?? b.iso.value }))
    .filter((c) => (seen.has(c.iso) ? false : (seen.add(c.iso), true)))
    .sort((a, b) => a.iso.localeCompare(b.iso));
  fs.writeFileSync(OUT_COUNTRIES, JSON.stringify(uniq));
  console.log(`国家列表: ${uniq.length} 个`);
  return uniq;
}

async function main() {
  const typeMap = await buildTypeMap();
  const typeQids = Object.keys(typeMap);
  const parseRows = makeParser(typeMap);
  const countries = await fetchCountries();

  const progress = fs.existsSync(PROGRESS_FILE)
    ? JSON.parse(fs.readFileSync(PROGRESS_FILE, 'utf8'))
    : { done: [], failed: {} };
  // 类型集变更后重新拉取：progress 记录的 types 版本不同则清空 done
  const typesVersion = String(typeQids.length);
  if (progress.typesVersion !== typesVersion) {
    progress.done = [];
    progress.failed = {};
    progress.typesVersion = typesVersion;
  }
  // 上次失败的国家本次重试
  for (const iso of Object.keys(progress.failed)) {
    progress.done = progress.done.filter((x) => x !== iso);
    delete progress.failed[iso];
  }
  const doneSet = new Set(progress.done);
  let total = 0;
  for (const c of countries) {
    if (doneSet.has(c.iso)) continue;
    process.stdout.write(`[${c.iso}] ${c.zh || c.en} … `);
    try {
      const rows = await queryCountry(c.iso, typeQids, parseRows);
      if (rows.length) fs.appendFileSync(OUT_SCHOOLS, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
      total += rows.length;
      console.log(`${rows.length} 所 (累计 ${total})`);
    } catch (e) {
      progress.failed[c.iso] = String(e.message).slice(0, 100);
      console.log(`FAILED: ${e.message.slice(0, 100)}`);
    }
    progress.done.push(c.iso);
    fs.writeFileSync(PROGRESS_FILE, JSON.stringify(progress));
    await sleep(300);
  }
  console.log('\n===== 完成 =====');
  console.log(`本次新增学校: ${total}`);
  console.log(`失败国家: ${Object.keys(progress.failed).length} → ${Object.keys(progress.failed).join(', ') || '无'}`);
}

main().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});
