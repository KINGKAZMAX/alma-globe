import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { db, bumpSchoolLit } from './db.js';
import { requireAuth, register, login, issueToken, publicUser, userFromRequest, httpError } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const h = (fn) => (req, res, next) => {
  try {
    fn(req, res, next);
  } catch (e) {
    next(e);
  }
};
const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);

// ---------- 认证 ----------
app.post(
  '/api/auth/register',
  h((req, res) => {
    const u = register(req.body || {});
    res.json({ token: issueToken(u.id), user: publicUser(u) });
  })
);
app.post(
  '/api/auth/login',
  h((req, res) => {
    const u = login(req.body || {});
    res.json({ token: issueToken(u.id), user: publicUser(u) });
  })
);
app.get(
  '/api/me',
  h((req, res) => {
    const u = userFromRequest(req);
    if (!u) return res.json({ user: null });
    const enrollments = db
      .prepare(
        `SELECT e.*, s.name_zh, s.name_en, s.name_native, s.country, s.type, s.lat, s.lng
         FROM enrollments e JOIN schools s ON s.qid = e.school_qid WHERE e.user_id = ?
         ORDER BY COALESCE(e.start_year, e.class_year, 9999), e.id`
      )
      .all(u.id);
    const stories = db
      .prepare(
        `SELECT st.*, s.name_zh, s.name_en FROM stories st JOIN schools s ON s.qid = st.school_qid
         WHERE st.user_id = ? ORDER BY st.id DESC`
      )
      .all(u.id);
    res.json({ user: publicUser(u), enrollments, stories });
  })
);

// ---------- 用户公开主页 ----------
app.get(
  '/api/users/:id',
  h((req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
    if (!u) throw httpError(404, '用户不存在');
    const enrollments = db
      .prepare(
        `SELECT e.*, s.name_zh, s.name_en, s.name_native, s.country, s.type, s.lat, s.lng
         FROM enrollments e JOIN schools s ON s.qid = e.school_qid WHERE e.user_id = ?
         ORDER BY COALESCE(e.start_year, e.class_year, 9999), e.id`
      )
      .all(u.id);
    const stories = db
      .prepare(
        `SELECT st.*, s.name_zh, s.name_en FROM stories st JOIN schools s ON s.qid = st.school_qid
         WHERE st.user_id = ? ORDER BY st.id DESC`
      )
      .all(u.id);
    res.json({ user: publicUser(u), enrollments, stories });
  })
);

// ---------- 学校搜索 ----------
app.get(
  '/api/schools/search',
  h((req, res) => {
    const q = String(req.query.q || '').trim();
    const type = String(req.query.type || '').trim();
    if (q.length < 1) return res.json({ results: [] });
    const like = `%${likeEscape(q)}%`;
    const prefix = `${likeEscape(q)}%`;
    const params = [like, like, like, prefix, prefix, prefix];
    let sql = `SELECT q.qid, q.name_zh, q.name_en, q.name_native, q.country, q.type, q.lat, q.lng, q.lit_count,
        c.name_zh AS country_zh, c.name_en AS country_en
      FROM schools q LEFT JOIN countries c ON c.iso = q.country
      WHERE (q.name_zh LIKE ? ESCAPE '\\' OR q.name_en LIKE ? ESCAPE '\\' OR q.name_native LIKE ? ESCAPE '\\')`;
    if (type) {
      sql += ' AND q.type = ?';
      params.push(type);
    }
    sql += ` ORDER BY CASE
        WHEN q.name_zh LIKE ? ESCAPE '\\' THEN 0
        WHEN q.name_en LIKE ? ESCAPE '\\' THEN 1
        WHEN q.name_native LIKE ? ESCAPE '\\' THEN 2
        ELSE 3 END, q.lit_count DESC, q.name_en LIMIT 20`;
    res.json({ results: db.prepare(sql).all(...params) });
  })
);

// ---------- 视野范围学校（轻量模式：放大后按需加载该区域明细） ----------
app.get(
  '/api/schools/bbox',
  h((req, res) => {
    const s = Math.max(-90, Number(req.query.s) || 0);
    const n = Math.min(90, Number(req.query.n) || 0);
    const w = Number(req.query.w) || 0;
    const e = Number(req.query.e) || 0;
    if (!(s < n)) throw httpError(400, '无效的纬度范围');
    const types = String(req.query.types || '').split(',').filter(Boolean);
    let sql = `SELECT q.qid, q.name_zh, q.name_en, q.name_native, q.country, q.type, q.lat, q.lng,
        c.name_zh AS country_zh, c.name_en AS country_en
      FROM schools q LEFT JOIN countries c ON c.iso = q.country
      WHERE q.lat BETWEEN ? AND ? AND q.lng BETWEEN ? AND ?`;
    const params = [s, n, Math.min(w, e), Math.max(w, e)];
    if (types.length) {
      sql += ` AND type IN (${types.map(() => '?').join(',')})`;
      params.push(...types);
    }
    sql += ' LIMIT 6000';
    res.json({ schools: db.prepare(sql).all(...params) });
  })
);

// ---------- 学校详情 ----------
const schoolBaseSQL = `SELECT q.*, c.name_zh AS country_zh, c.name_en AS country_en
  FROM schools q LEFT JOIN countries c ON c.iso = q.country WHERE q.qid = ?`;

app.get(
  '/api/schools/:qid',
  h((req, res) => {
    const school = db.prepare(schoolBaseSQL).get(req.params.qid);
    if (!school) throw httpError(404, '学校未收录，可尝试搜索其他名称');
    const members = db
      .prepare(
        `SELECT e.user_id, e.class_year, e.role, e.start_year, e.end_year, e.note, u.nickname
         FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.school_qid = ?
         ORDER BY COALESCE(e.class_year, 9999), u.nickname LIMIT 500`
      )
      .all(school.qid);
    const stories = db
      .prepare(
        `SELECT st.*, u.nickname FROM stories st JOIN users u ON u.id = st.user_id
         WHERE st.school_qid = ? ORDER BY st.id DESC LIMIT 100`
      )
      .all(school.qid);
    res.json({ school, members, stories });
  })
);

// ---------- 求学经历 ----------
const ROLES = ['student', 'teacher', 'staff'];
app.post(
  '/api/enrollments',
  requireAuth,
  h((req, res) => {
    const { school_qid, class_year, role = 'student', start_year, end_year, note = '' } = req.body || {};
    const school = db.prepare('SELECT qid FROM schools WHERE qid = ?').get(school_qid);
    if (!school) throw httpError(404, '学校不存在');
    if (!ROLES.includes(role)) throw httpError(400, '身份参数不合法');
    const y = (v) => (v === null || v === undefined || v === '' ? null : Math.round(Number(v)));
    for (const [k, v] of [['class_year', class_year], ['start_year', start_year], ['end_year', end_year]]) {
      const n = y(v);
      if (n !== null && (n < 1800 || n > 2100)) throw httpError(400, `${k} 需在 1800-2100 之间`);
    }
    const dup = db
      .prepare('SELECT id FROM enrollments WHERE user_id = ? AND school_qid = ? AND class_year IS ?')
      .get(req.user.id, school_qid, y(class_year));
    if (dup) throw httpError(409, '已登记过这段经历');
    const info = db
      .prepare(
        `INSERT INTO enrollments (user_id, school_qid, class_year, role, start_year, end_year, note)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user.id, school_qid, y(class_year), role, y(start_year), y(end_year), String(note).slice(0, 200));
    bumpSchoolLit(school_qid, 1);
    res.json({ id: Number(info.lastInsertRowid) });
  })
);
app.delete(
  '/api/enrollments/:id',
  requireAuth,
  h((req, res) => {
    const e = db.prepare('SELECT * FROM enrollments WHERE id = ?').get(req.params.id);
    if (!e || e.user_id !== req.user.id) throw httpError(404, '记录不存在');
    db.prepare('DELETE FROM enrollments WHERE id = ?').run(e.id);
    bumpSchoolLit(e.school_qid, -1);
    res.json({ ok: true });
  })
);

// ---------- 故事 ----------
app.get(
  '/api/stories',
  h((req, res) => {
    const { school_qid, user_id } = req.query;
    const limit = Math.min(Number(req.query.limit) || 50, 100);
    let sql = `SELECT st.*, u.nickname, s.name_zh, s.name_en, s.country FROM stories st
      JOIN users u ON u.id = st.user_id JOIN schools s ON s.qid = st.school_qid WHERE 1=1`;
    const params = [];
    if (school_qid) (sql += ' AND st.school_qid = ?'), params.push(school_qid);
    if (user_id) (sql += ' AND st.user_id = ?'), params.push(user_id);
    sql += ' ORDER BY st.id DESC LIMIT ?';
    params.push(limit);
    res.json({ stories: db.prepare(sql).all(...params) });
  })
);
app.post(
  '/api/stories',
  requireAuth,
  h((req, res) => {
    const { school_qid, title, content, year_tag = '' } = req.body || {};
    const school = db.prepare('SELECT qid FROM schools WHERE qid = ?').get(school_qid);
    if (!school) throw httpError(404, '学校不存在');
    const t = String(title || '').trim();
    const c = String(content || '').trim();
    if (t.length < 1 || t.length > 80) throw httpError(400, '标题需为 1-80 字');
    if (c.length < 1 || c.length > 5000) throw httpError(400, '正文需为 1-5000 字');
    const info = db
      .prepare('INSERT INTO stories (user_id, school_qid, title, content, year_tag) VALUES (?, ?, ?, ?, ?)')
      .run(req.user.id, school_qid, t, c, String(year_tag).slice(0, 20));
    res.json({ id: Number(info.lastInsertRowid) });
  })
);
app.delete(
  '/api/stories/:id',
  requireAuth,
  h((req, res) => {
    const st = db.prepare('SELECT * FROM stories WHERE id = ?').get(req.params.id);
    if (!st || st.user_id !== req.user.id) throw httpError(404, '记录不存在');
    db.prepare('DELETE FROM stories WHERE id = ?').run(st.id);
    res.json({ ok: true });
  })
);

// ---------- 学校留言墙（借鉴校友录「班级+留言板」） ----------
app.get(
  '/api/wall',
  h((req, res) => {
    const { school_qid } = req.query;
    if (!school_qid) throw httpError(400, '缺少 school_qid');
    const rows = db
      .prepare(
        `SELECT w.*, u.nickname FROM wall_messages w JOIN users u ON u.id = w.user_id
         WHERE w.school_qid = ? ORDER BY w.id DESC LIMIT 200`
      )
      .all(school_qid);
    res.json({ messages: rows });
  })
);
app.post(
  '/api/wall',
  requireAuth,
  h((req, res) => {
    const { school_qid, content } = req.body || {};
    const school = db.prepare('SELECT qid FROM schools WHERE qid = ?').get(school_qid);
    if (!school) throw httpError(404, '学校不存在');
    const c = String(content || '').trim();
    if (c.length < 1 || c.length > 500) throw httpError(400, '留言需为 1-500 字');
    const info = db
      .prepare('INSERT INTO wall_messages (school_qid, user_id, content) VALUES (?, ?, ?)')
      .run(school_qid, req.user.id, c);
    res.json({ id: Number(info.lastInsertRowid) });
  })
);
app.delete(
  '/api/wall/:id',
  requireAuth,
  h((req, res) => {
    const m = db.prepare('SELECT * FROM wall_messages WHERE id = ?').get(req.params.id);
    if (!m || m.user_id !== req.user.id) throw httpError(404, '留言不存在');
    db.prepare('DELETE FROM wall_messages WHERE id = ?').run(m.id);
    res.json({ ok: true });
  })
);

// ---------- 时间胶囊（写给未来，到期自动开启） ----------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function capsuleRow(c, viewerId) {
  const today = new Date().toISOString().slice(0, 10);
  const locked = c.open_at > today;
  const daysLeft = locked
    ? Math.max(1, Math.ceil((new Date(c.open_at + 'T00:00:00Z') - new Date(today + 'T00:00:00Z')) / 86400000))
    : 0;
  const mine = viewerId && c.user_id === viewerId;
  return {
    id: c.id,
    user_id: c.user_id,
    nickname: c.nickname,
    school_qid: c.school_qid,
    title: c.title,
    open_at: c.open_at,
    created_at: c.created_at,
    locked: locked && !mine,
    days_left: locked ? daysLeft : 0,
    content: locked && !mine ? null : c.content,
  };
}

app.get(
  '/api/capsules',
  h((req, res) => {
    const viewer = userFromRequest(req);
    const { school_qid, mine } = req.query;
    if (mine) {
      if (!viewer) throw httpError(401, '请先登录');
      const rows = db
        .prepare(
          `SELECT c.*, u.nickname, s.name_zh, s.name_en FROM time_capsules c
           JOIN users u ON u.id = c.user_id JOIN schools s ON s.qid = c.school_qid
           WHERE c.user_id = ? ORDER BY c.id DESC`
        )
        .all(viewer.id);
      return res.json({ capsules: rows.map((c) => ({ ...capsuleRow(c, viewer.id), school_name_zh: c.name_zh, school_name_en: c.name_en })) });
    }
    if (!school_qid) throw httpError(400, '缺少 school_qid');
    const rows = db
      .prepare(
        `SELECT c.*, u.nickname FROM time_capsules c JOIN users u ON u.id = c.user_id
         WHERE c.school_qid = ? ORDER BY c.open_at ASC LIMIT 100`
      )
      .all(school_qid);
    res.json({ capsules: rows.map((c) => capsuleRow(c, viewer?.id)) });
  })
);
app.post(
  '/api/capsules',
  requireAuth,
  h((req, res) => {
    const { school_qid, title, content, open_at } = req.body || {};
    const school = db.prepare('SELECT qid FROM schools WHERE qid = ?').get(school_qid);
    if (!school) throw httpError(404, '学校不存在');
    const t = String(title || '').trim();
    const c = String(content || '').trim();
    if (t.length < 1 || t.length > 80) throw httpError(400, '标题需为 1-80 字');
    if (c.length < 1 || c.length > 3000) throw httpError(400, '正文需为 1-3000 字');
    if (!DATE_RE.test(String(open_at || ''))) throw httpError(400, '开启日期格式应为 YYYY-MM-DD');
    const today = new Date().toISOString().slice(0, 10);
    const openMin = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const openMax = new Date(Date.now() + 50 * 365 * 86400000).toISOString().slice(0, 10);
    if (open_at < openMin) throw httpError(400, '开启日期至少要在 30 天之后');
    if (open_at > openMax) throw httpError(400, '开启日期最远不超过 50 年');
    if (open_at < today) throw httpError(400, '开启日期需在未来');
    const info = db
      .prepare('INSERT INTO time_capsules (user_id, school_qid, title, content, open_at) VALUES (?, ?, ?, ?, ?)')
      .run(req.user.id, school_qid, t, c, open_at);
    res.json({ id: Number(info.lastInsertRowid) });
  })
);
app.delete(
  '/api/capsules/:id',
  requireAuth,
  h((req, res) => {
    const c = db.prepare('SELECT * FROM time_capsules WHERE id = ?').get(req.params.id);
    if (!c || c.user_id !== req.user.id) throw httpError(404, '胶囊不存在');
    db.prepare('DELETE FROM time_capsules WHERE id = ?').run(c.id);
    res.json({ ok: true });
  })
);

// ---------- 全球热校榜 ----------
app.get(
  '/api/leaderboard',
  h((req, res) => {
    const rows = db
      .prepare(
        `SELECT q.qid, q.name_zh, q.name_en, q.name_native, q.country, q.type, q.lit_count,
                c.name_zh AS country_zh, c.name_en AS country_en
         FROM schools q LEFT JOIN countries c ON c.iso = q.country
         WHERE q.lit_count > 0 ORDER BY q.lit_count DESC, q.name_en LIMIT 10`
      )
      .all();
    res.json({ schools: rows });
  })
);
// ---------- 统计 / 地球数据 ----------
app.get(
  '/api/stats',
  h((req, res) => {
    res.json({
      schools_total: db.prepare('SELECT COUNT(*) c FROM schools').get().c,
      schools_lit: db.prepare('SELECT COUNT(*) c FROM schools WHERE lit_count > 0').get().c,
      countries_lit: db
        .prepare("SELECT COUNT(DISTINCT country) c FROM schools WHERE lit_count > 0 AND country != ''")
        .get().c,
      users: db.prepare('SELECT COUNT(*) c FROM users').get().c,
      stories: db.prepare('SELECT COUNT(*) c FROM stories').get().c,
      capsules: db.prepare('SELECT COUNT(*) c FROM time_capsules').get().c,
    });
  })
);

// 已点亮的学校（供地球点层放大/脉冲）
app.get(
  '/api/globe/lit',
  h((req, res) => {
    const rows = db
      .prepare('SELECT qid, name_zh, name_en, country, type, lat, lng, lit_count FROM schools WHERE lit_count > 0')
      .all();
    res.json({ schools: rows });
  })
);

// 全局关系网：多校轨迹（弧线）+ 同校同届校友边
app.get(
  '/api/network',
  h((req, res) => {
    const trajectories = db
      .prepare(
        `SELECT e.user_id, u.nickname, e.school_qid, e.class_year, e.start_year, e.end_year,
                s.lat, s.lng, s.name_zh, s.name_en
         FROM enrollments e JOIN users u ON u.id = e.user_id JOIN schools s ON s.qid = e.school_qid
         ORDER BY e.user_id, COALESCE(e.start_year, e.class_year, 9999), e.id`
      )
      .all();
    const byUser = new Map();
    for (const r of trajectories) {
      if (!byUser.has(r.user_id)) byUser.set(r.user_id, { nickname: r.nickname, segs: [] });
      byUser.get(r.user_id).segs.push(r);
    }
    const trajs = [...byUser.entries()]
      .filter(([, v]) => v.segs.length >= 2)
      .map(([userId, v]) => ({ userId, ...v }));
    // 校友边：同校同届（含相邻一届）
    const classEdges = db
      .prepare(
        `SELECT a.school_qid, a.class_year, COUNT(*) AS cnt FROM enrollments a
         WHERE a.class_year IS NOT NULL AND a.role = 'student'
         GROUP BY a.school_qid, a.class_year HAVING cnt >= 1`
      )
      .all();
    res.json({ trajectories: trajs, classEdges });
  })
);

// 个人轨迹
app.get(
  '/api/trajectory/:userId',
  h((req, res) => {
    const segs = db
      .prepare(
        `SELECT e.*, s.name_zh, s.name_en, s.lat, s.lng FROM enrollments e
         JOIN schools s ON s.qid = e.school_qid WHERE e.user_id = ?
         ORDER BY COALESCE(e.start_year, e.class_year, 9999), e.id`
      )
      .all(req.params.userId);
    res.json({ segs });
  })
);

// ---------- 生产环境静态托管前端 ----------
const distDir = path.join(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message || '服务器错误' });
});

const PORT = Number(process.env.PORT) || 3001;
app.listen(PORT, () => console.log(`世界校园 API → http://localhost:${PORT}`));
