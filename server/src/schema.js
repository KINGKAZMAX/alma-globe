// 数据库 schema，供 db.js 与导入/种子脚本共用
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS countries (
  iso TEXT PRIMARY KEY,
  name_zh TEXT NOT NULL DEFAULT '',
  name_en TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS schools (
  qid TEXT PRIMARY KEY,
  name_zh TEXT NOT NULL DEFAULT '',
  name_en TEXT NOT NULL DEFAULT '',
  name_native TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'school',
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  lit_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_schools_name_zh ON schools(name_zh);
CREATE INDEX IF NOT EXISTS idx_schools_name_en ON schools(name_en);
CREATE INDEX IF NOT EXISTS idx_schools_country ON schools(country);
CREATE INDEX IF NOT EXISTS idx_schools_latlng ON schools(lat, lng);
CREATE INDEX IF NOT EXISTS idx_schools_lit ON schools(lit_count DESC);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nickname TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tokens (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at INTEGER
);

CREATE TABLE IF NOT EXISTS enrollments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  school_qid TEXT NOT NULL REFERENCES schools(qid) ON DELETE CASCADE,
  class_year INTEGER,
  role TEXT NOT NULL DEFAULT 'student',
  start_year INTEGER,
  end_year INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, school_qid, class_year)
);
CREATE INDEX IF NOT EXISTS idx_enrollments_school ON enrollments(school_qid);
CREATE INDEX IF NOT EXISTS idx_enrollments_user ON enrollments(user_id);

CREATE TABLE IF NOT EXISTS stories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  school_qid TEXT NOT NULL REFERENCES schools(qid) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  year_tag TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_stories_school ON stories(school_qid);
CREATE INDEX IF NOT EXISTS idx_stories_user ON stories(user_id);
CREATE INDEX IF NOT EXISTS idx_stories_school_id ON stories(school_qid, id DESC);

CREATE TABLE IF NOT EXISTS wall_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  school_qid TEXT NOT NULL REFERENCES schools(qid) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_wall_school ON wall_messages(school_qid);
CREATE INDEX IF NOT EXISTS idx_wall_school_id ON wall_messages(school_qid, id DESC);

CREATE TABLE IF NOT EXISTS time_capsules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  school_qid TEXT NOT NULL REFERENCES schools(qid) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  open_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_capsules_school ON time_capsules(school_qid);
CREATE INDEX IF NOT EXISTS idx_capsules_user ON time_capsules(user_id);
`;

// 类型桶 → 中文（fetch 脚本与前端共用同一套桶名）
export const TYPE_ZH = {
  university: '大学',
  college: '学院',
  high: '高中',
  secondary: '中学',
  middle: '初中',
  primary: '小学',
  kindergarten: '幼儿园',
  school: '学校',
};

export const TYPE_PRIORITY = [
  'university',
  'college',
  'high',
  'secondary',
  'middle',
  'primary',
  'kindergarten',
  'school',
];
