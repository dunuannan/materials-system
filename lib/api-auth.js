'use strict';
/* 登录 / 登出 / 当前用户 / 修改密码 */
const { db } = require('./db');
const { ok, readBody, httpError, now } = require('./util');
const auth = require('./auth');
const attempts = new Map();

function publicUser(u) {
  return { id: u.id, username: u.username, display_name: u.display_name, dept: u.dept, role: u.role };
}

module.exports = function register(route) {
  route('POST', '/api/auth/login', async (req, res) => {
    const b = await readBody(req);
    const username = String(b.username || '').trim();
    const password = String(b.password || '');
    if (!username || !password) throw httpError(400, '请输入用户名和密码');
    const key = req.socket.remoteAddress || 'unknown';
    const time = Date.now();
    for (const [k, v] of attempts) if (v.until <= time) attempts.delete(k);
    const state = attempts.get(key);
    if (state && state.count >= 10 && state.until > time) throw httpError(429, '登录尝试过多，请稍后再试');
    const u = db.prepare('SELECT * FROM app_user WHERE username=?').get(username);
    if (!u || !auth.verifyPassword(password, u.password)) {
      const entry = state && state.until > time ? state : { count: 0, until: time + 15 * 60 * 1000 };
      entry.count++; attempts.set(key, entry);
      throw httpError(400, '用户名或密码错误');
    }
    if (!u.enabled) throw httpError(400, '该账号已被停用，请联系管理员');
    attempts.delete(key);
    const token = auth.createSession(u.id);
    res.setHeader('Set-Cookie',
      'mtoken=' + token + '; Path=/; HttpOnly; Max-Age=604800; SameSite=Lax' + (process.env.COOKIE_SECURE === '1' ? '; Secure' : ''));
    ok(res, publicUser(u));
  });

  route('POST', '/api/auth/logout', async (req, res) => {
    const token = auth.parseCookies(req.headers.cookie).mtoken;
    if (token) auth.destroySession(token);
    res.setHeader('Set-Cookie', 'mtoken=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax');
    ok(res, {});
  });

  route('GET', '/api/auth/me', async (req, res) => {
    const gate = req.user.access || auth.loadAccess(req.user.id);
    ok(res, Object.assign({}, req.user, { roles: gate.roles, menus: gate.menus, funcs: gate.funcs, access: undefined }));
  });

  route('PUT', '/api/auth/password', async (req, res) => {
    const b = await readBody(req);
    const oldpw = String(b.old_password || '');
    const newpw = String(b.new_password || '');
    if (newpw.length < 10) throw httpError(400, '新密码至少 10 位');
    const u = db.prepare('SELECT * FROM app_user WHERE id=?').get(req.user.id);
    if (!u || !auth.verifyPassword(oldpw, u.password)) throw httpError(400, '原密码不正确');
    db.prepare('UPDATE app_user SET password=? WHERE id=?').run(auth.hashPassword(newpw), u.id);
    const token = auth.parseCookies(req.headers.cookie).mtoken;
    db.prepare('DELETE FROM app_session WHERE user_id=? AND token<>?').run(u.id, token || '');
    ok(res, {});
  });
};
