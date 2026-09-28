import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db } from './db.js';

// token 有效期：30 天
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function publicUser(u) {
  if (!u) return null;
  return { id: u.id, nickname: u.nickname, bio: u.bio, created_at: u.created_at };
}

export function issueToken(userId) {
  // 库里只存 SHA-256 摘要，不落明文；顺手清理过期/历史遗留 token
  const token = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  db.prepare('DELETE FROM tokens WHERE expires_at IS NULL OR expires_at <= ?').run(now);
  db
    .prepare('INSERT INTO tokens (token, user_id, expires_at) VALUES (?, ?, ?)')
    .run(sha256(token), userId, now + TOKEN_TTL_MS);
  return token;
}

export function tokenFromRequest(req) {
  const auth = req.headers.authorization || '';
  return auth.startsWith('Bearer ') ? auth.slice(7) : null;
}

export function userFromRequest(req) {
  const token = tokenFromRequest(req);
  if (!token) return null;
  // 查摘要且未过期（旧行 expires_at 为 NULL 视为过期，需重新登录）
  const row = db
    .prepare(
      'SELECT u.* FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token = ? AND t.expires_at > ?'
    )
    .get(sha256(token), Date.now());
  return row || null;
}

// 登出：删除当前请求携带的 token
export function revokeToken(req) {
  const token = tokenFromRequest(req);
  if (!token) return false;
  const info = db.prepare('DELETE FROM tokens WHERE token = ?').run(sha256(token));
  return info.changes > 0;
}

export async function register({ nickname, password, bio = '' }) {
  nickname = String(nickname || '').trim();
  if (nickname.length < 1 || nickname.length > 24) throw httpError(400, '昵称需为 1-24 个字符');
  if (!/^[\p{L}\p{N}_\-. ]+$/u.test(nickname)) throw httpError(400, '昵称含非法字符');
  if (typeof password !== 'string' || password.length < 8) throw httpError(400, '密码至少 8 位');
  if (Buffer.byteLength(password, 'utf8') > 72) throw httpError(400, '密码过长，最多 72 字节');
  const exists = db.prepare('SELECT id FROM users WHERE nickname = ?').get(nickname);
  if (exists) throw httpError(409, '昵称已被使用');
  const hash = await bcrypt.hash(password, 10);
  const { lastInsertRowid } = db
    .prepare('INSERT INTO users (nickname, password_hash, bio) VALUES (?, ?, ?)')
    .run(nickname, hash, String(bio).slice(0, 200));
  return db.prepare('SELECT * FROM users WHERE id = ?').get(lastInsertRowid);
}

export async function login({ nickname, password }) {
  const u = db.prepare('SELECT * FROM users WHERE nickname = ?').get(String(nickname || '').trim());
  if (!u || !(await bcrypt.compare(String(password || ''), u.password_hash))) {
    throw httpError(401, '昵称或密码不正确');
  }
  return u;
}

export function requireAuth(req, res, next) {
  const u = userFromRequest(req);
  if (!u) return res.status(401).json({ error: '请先登录' });
  req.user = u;
  next();
}

export function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
