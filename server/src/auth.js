import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

const SESSION_HOURS = 8;

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, saved) {
  if (typeof saved !== 'string') return false;
  const parts = saved.split(':');
  if (parts.length !== 2 || parts[0].length !== 32 || parts[1].length !== 128) return false;
  const actual = scryptSync(password, parts[0], 64);
  const expected = Buffer.from(parts[1], 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function tokenHash(token) { return createHash('sha256').update(token).digest('hex'); }

export function createSession(db, userId) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_HOURS * 3600_000).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)')
    .run(tokenHash(token), userId, expires);
  return token;
}

export function sessionUser(db, req) {
  const cookieHeader = req.headers.cookie ?? '';
  const cookie = cookieHeader.split(';').map(x => x.trim()).find(x => x.startsWith('ktx_session='));
  if (!cookie) return null;
  const token = cookie.slice('ktx_session='.length);
  if (!/^[a-zA-Z0-9_-]{30,150}$/.test(token)) return null;
  return db.prepare(`
    SELECT a.id, a.email, a.role, a.student_code, a.employee_code,
           COALESCE(s.full_name, e.full_name, a.email) AS full_name
    FROM sessions ss
    JOIN accounts a ON a.id = ss.account_id
    LEFT JOIN students s ON s.code = a.student_code
    LEFT JOIN employees e ON e.code = a.employee_code
    WHERE ss.token_hash = ? AND ss.expires_at > ? AND a.is_active = 1
      AND (a.employee_code IS NULL OR e.is_active = 1)
  `).get(tokenHash(token), new Date().toISOString()) ?? null;
}

export function expireSession(db, req) {
  const cookie = (req.headers.cookie ?? '').split(';').map(x => x.trim()).find(x => x.startsWith('ktx_session='));
  if (cookie) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(cookie.slice('ktx_session='.length)));
}

export function sessionCookie(token, secure = false) {
  return `ktx_session=${token}; HttpOnly; SameSite=Lax; Path=/api; Max-Age=${SESSION_HOURS * 3600}${secure ? '; Secure' : ''}`;
}

export function clearSessionCookie(secure = false) {
  return `ktx_session=; HttpOnly; SameSite=Lax; Path=/api; Max-Age=0${secure ? '; Secure' : ''}`;
}
