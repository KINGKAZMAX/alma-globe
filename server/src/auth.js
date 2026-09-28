import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db } from './db.js';

export function publicUser(u) {
  if (!u) return null;
  return { id: u.id, nickname: u.nickname, bio: u.bio, created_at: u.created_at };
}

export function issueToken(userId) {
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO tokens (token, user_id) VALUES (?, ?)').run(token, userId);
  return token;
}

export function register({ nickname, password, bio = '' }) {
  nickname = String(nickname || '').trim();
  if (nickname.length < 1 || nickname.length > 24) throw httpError(400, '昵称需为 1-24 个字符');
  if (!/^[\p{L}\p{N}_\-. ]+$/u.test(nickname)) throw httpError(400, '昵称含非法字符');
  if (typeof password !== 'string' || password.length < 4) throw httpError(400, '密码至少 4 位');
  const exists = db.prepare('SELECT id FROM users WHERE nickname = ?').get(nickname);
  if (exists) throw httpError(409, '昵称已被使用');
  const hash = bcrypt.hashSync(password, 10);
  const { lastInsertRowid } = db
    .prepare('INSERT INTO users (nickname, password_hash, bio) VALUES (?, ?, ?)')
    .run(nickname, hash, String(bio).slice(0, 200));
  return db.prepare('SELECT * FROM users WHERE id = ?').get(lastInsertRowid);
}

export function login({ nickname, password }) {
  const u = db.prepare('SELECT * FROM users WHERE nickname = ?').get(String(nickname || '').trim());
  if (!u || !bcrypt.compareSync(String(password || ''), u.password_hash)) {
    throw httpError(401, '昵称或密码不正确');
  }
  return u;
}

export function userFromRequest(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return null;
  const row = db
    .prepare('SELECT u.* FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token = ?')
    .get(token);
  return row || null;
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
