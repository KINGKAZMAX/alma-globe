#!/usr/bin/env node
/**
 * fetch-schools.mjs — QLever 版全量学校拉取
 *
 * WDQS 按国家分片太慢且易超时；QLever（qlever.dev，Wikidata 全量镜像）做 P279* 递归查询极快。
 * 策略：6 个类型根（school/university/college/secondary/primary/kindergarten 的子类树），
 * 每根按 QID 数值区间分块拉取（含坐标、中/英/本地名、国家 ISO）。
 * 断点续传：data/qlever-progress.json。输出追加 data/schools.jsonl（import 按类型优先级去重）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = path.join(ROOT, 'data');
const OUT_SCHOOLS = path.join(DATA_DIR, 'schools.jsonl');
const PROGRESS_FILE = path.join(DATA_DIR, 'qlever-progress.json');
const UA = 'WorldCampus/1.0 (world-campus project; local dev) node';
const ENDPOINT = 'https://qlever.dev/api/wikidata';
const PREAMBLE =
  'PREFIX wdt: <http://www.wikidata.org/prop/direct/> ' +
  'PREFIX wd: <http://www.wikidata.org/entity/> ' +
  'PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> ' +
  'PREFIX xsd: <http://www.w3.org/2001/XMLSchema#> ';

// 根 QID → 兜底桶（行内类型无法映射时使用）；优先级 university > college > secondary > primary > kindergarten > school
const ROOTS = [
  ['Q3918', 'university'],
  ['Q189004', 'college'],
  ['Q159334', 'secondary'],
  ['Q9842', 'primary'],
  ['Q126807', 'kindergarten'],
  ['Q3914', 'school'],
];
const ROOT_QID = Object.fromEntries(ROOTS.map(([qid, bucket]) => [bucket, qid]));

// QID 区间（左闭右开）；学校 QID 分布偏旧，前段密
const RANGES = [
  [1, 5_000_000],
  [5_000_000, 20_000_000],
  [20_000_000, 60_000_000],
  [60_000_000, 90_000_000],
  [90_000_000, 120_000_000],
  [120_000_000, 150_000_000],
  [150_000_000, 400_000_000],
  [400_000_000, 2_000_000_000],
];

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sparql(query, { timeoutMs = 300_000 } = {}) {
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
      body: new URLSearchParams({ query: PREAMBLE + query, format: 'json' }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 150)}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const coordRe = /^point\(([-\d.]+) ([-\d.]+)\)$/i;

function chunkQuery(rootQid, lo, hi) {
  return `SELECT ?i ?t ?co ?cc ?zh ?en ?na WHERE {
  ?i wdt:P31/wdt:P279* wd:${rootQid} .
  ?i wdt:P31 ?t .
  ?i wdt:P625 ?co .
  OPTIONAL { ?i wdt:P17 ?c . ?c wdt:P297 ?cc }
  OPTIONAL { ?i rdfs:label ?zh FILTER(LANG(?zh) = "zh") }
  OPTIONAL { ?i rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?i wdt:P1705 ?na }
  FILTER(xsd:integer(STRAFTER(STR(?i), "http://www.wikidata.org/entity/Q")) >= ${lo})
  FILTER(xsd:integer(STRAFTER(STR(?i), "http://www.wikidata.org/entity/Q")) < ${hi})
}`;
}

// type-qids.json 的 QID→桶映射（与 import 共用），行类型取优先级最高者；无映射则用根兜底
const typeMap = fs.existsSync(path.join(DATA_DIR, 'type-qids.json'))
  ? JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'type-qids.json'), 'utf8'))
  : {};
const BUCKET_PRIORITY = { university: 8, college: 7, high: 6, secondary: 5, middle: 4, primary: 3, kindergarten: 2, school: 1 };

function parseRows(json, fallbackBucket) {
  const byQid = new Map();
  for (const b of json.results.bindings) {
    const qid = b.i.value.split('/').pop();
    const typeQid = b.t.value.split('/').pop();
    const m = b.co?.value.match(coordRe);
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
    const prev = byQid.get(qid);
    const mapped = typeMap[typeQid] !== undefined;
    if (!prev) {
      byQid.set(qid, { ...rec, t: mapped ? typeQid : null });
    } else {
      // 同一学校多类型行：标签补空；类型只在「新行有映射且优先级更高」或「旧行无映射」时替换
      prev.zh ||= rec.zh;
      prev.en ||= rec.en;
      prev.na ||= rec.na;
      prev.cc ||= rec.cc;
      if (mapped) {
        if (prev.t === null || bucketPriority(typeQid) > bucketPriority(prev.t)) prev.t = typeQid;
      }
    }
  }
  return [...byQid.values()].map((r) => (r.t === null ? { ...r, t: ROOT_QID[fallbackBucket] } : r));
}

function bucketPriority(typeQid) {
  const bucket = typeMap[typeQid];
  return bucket ? BUCKET_PRIORITY[bucket] ?? 1 : -1;
}

async function main() {
  const progress = fs.existsSync(PROGRESS_FILE)
    ? JSON.parse(fs.readFileSync(PROGRESS_FILE, 'utf8'))
    : { done: [], failed: {} };
  progress.done ??= [];
  progress.failed ??= {};
  // 上次失败的分片移出 done，本次自动重试
  const failedKeys = Object.keys(progress.failed);
  if (failedKeys.length) {
    const failedSet = new Set(failedKeys);
    progress.done = progress.done.filter((k) => !failedSet.has(k));
    console.log(`重试上次失败分片: ${failedKeys.join(', ')}`);
  }
  const doneSet = new Set(progress.done);
  let total = 0;
  for (const [rootQid, bucket] of ROOTS) {
    for (const [lo, hi] of RANGES) {
      const key = `${rootQid}:${lo}`;
      if (doneSet.has(key)) continue;
      process.stdout.write(`[${rootQid} ${bucket}] Q${lo.toLocaleString()}+ … `);
      try {
        const rows = parseRows(await sparql(chunkQuery(rootQid, lo, hi)), bucket);
        if (rows.length) fs.appendFileSync(OUT_SCHOOLS, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
        total += rows.length;
        console.log(`${rows.length} 所 (本次累计 ${total})`);
        progress.done.push(key); // 成功才进 done
        delete progress.failed[key];
      } catch (e) {
        progress.failed[key] = String(e.message).slice(0, 120); // 失败不进 done，下次重试
        console.log(`FAILED: ${e.message.slice(0, 120)}`);
      }
      fs.writeFileSync(PROGRESS_FILE, JSON.stringify(progress));
      await sleep(400);
    }
  }
  console.log('\n===== 完成 =====');
  console.log(`本次新增: ${total}`);
  console.log(`失败分片: ${Object.keys(progress.failed).length} → ${Object.keys(progress.failed).join(', ') || '无'}`);
}

main().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});
