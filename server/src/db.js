import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA_SQL } from './schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new Database(path.join(DATA_DIR, 'worldcampus.db'));
db.pragma('journal_mode = WAL');
db.exec(SCHEMA_SQL);

export function bumpSchoolLit(qid, delta) {
  db.prepare('UPDATE schools SET lit_count = MAX(0, lit_count + ?) WHERE qid = ?').run(delta, qid);
}
