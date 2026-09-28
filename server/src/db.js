import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA_SQL } from './schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 数据目录支持 DATA_DIR 环境变量覆盖（公网部署挂持久卷用）
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new Database(path.join(DATA_DIR, 'worldcampus.db'));
db.pragma('journal_mode = WAL');
db.exec(SCHEMA_SQL);
// 旧库迁移：tokens 表补 expires_at 列（新库 schema 已包含该列，重复添加报错直接忽略）
try {
  db.exec('ALTER TABLE tokens ADD COLUMN expires_at INTEGER');
} catch {}

export function bumpSchoolLit(qid, delta) {
  db.prepare('UPDATE schools SET lit_count = MAX(0, lit_count + ?) WHERE qid = ?').run(delta, qid);
}
