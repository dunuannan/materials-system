'use strict';
/* 用户管理：归属部门、一个或多个角色，以及角色之外的菜单和功能权限 */
const { db } = require('./db');
const { ok, readBody, httpError, now } = require('./util');
const auth = require('./auth');
const { MENU_KEYS, FUNC_KEYS } = require('./access');

function adminRoleId() {
  const row = db.prepare("SELECT id FROM app_role WHERE code='admin'").get();
  return row ? row.id : 0;
}
function otherEnabledAdmins(userId) {
  return db.prepare(`SELECT COUNT(*) AS c FROM app_user u JOIN app_user_role ur ON ur.user_id=u.id
    WHERE ur.role_id=? AND u.enabled=1 AND u.id<>?`).get(adminRoleId(), userId).c;
}
function resolveDept(target, b) {
  let deptId = target.dept_id;
  let deptName = target.dept;
  if (b.dept_id !== undefined) {
    if (b.dept_id) {
      const d = db.prepare('SELECT * FROM department WHERE id=?').get(b.dept_id);
      if (!d) throw httpError(400, '所选部门不存在');
      deptId = d.id; deptName = d.name;
    } else { deptId = null; deptName = ''; }
  }
  return [deptId, deptName];
}
function clean(list, allowed) {
  const src = Array.isArray(list) ? list : [];
  return src.filter(function (k, i) { return allowed.indexOf(k) >= 0 && src.indexOf(k) === i; });
}
function roleRows(userId) {
  return db.prepare(`SELECT r.id, r.code, r.name FROM app_role r JOIN app_user_role ur ON ur.role_id=r.id
    WHERE ur.user_id=? ORDER BY r.id`).all(userId);
}
function applyRoles(userId, roleIds) {
  const ids = (Array.isArray(roleIds) ? roleIds : []).map(Number).filter(function (id, i, arr) { return id && arr.indexOf(id) === i; });
  if (!ids.length) throw httpError(400, '请至少选择一个角色');
  const roles = ids.map(function (id) {
    const row = db.prepare('SELECT * FROM app_role WHERE id=?').get(id);
    if (!row) throw httpError(400, '所选角色不存在');
    return row;
  });
  const current = roleRows(userId);
  const hadAdmin = current.some(function (r) { return r.code === 'admin'; });
  const hasAdmin = roles.some(function (r) { return r.code === 'admin'; });
  const enabled = db.prepare('SELECT enabled FROM app_user WHERE id=?').get(userId);
  if (hadAdmin && enabled && enabled.enabled && !hasAdmin && otherEnabledAdmins(userId) === 0) {
    throw httpError(400, '系统至少需要保留一个启用的超级管理员');
  }
  db.prepare('DELETE FROM app_user_role WHERE user_id=?').run(userId);
  const ins = db.prepare('INSERT INTO app_user_role(user_id,role_id) VALUES(?,?)');
  roles.forEach(function (r) { ins.run(userId, r.id); });
  const primary = roles.find(function (r) { return r.code === 'admin'; }) || roles[0];
  db.prepare('UPDATE app_user SET role=? WHERE id=?').run(primary.code || 'user', userId);
}
function applyExtras(userId, menus, funcs) {
  db.prepare('DELETE FROM app_user_menu WHERE user_id=?').run(userId);
  db.prepare('DELETE FROM app_user_func WHERE user_id=?').run(userId);
  const im = db.prepare('INSERT INTO app_user_menu(user_id,menu_key) VALUES(?,?)');
  const iff = db.prepare('INSERT INTO app_user_func(user_id,func_key) VALUES(?,?)');
  clean(menus, MENU_KEYS).forEach(function (k) { im.run(userId, k); });
  clean(funcs, FUNC_KEYS).forEach(function (k) { iff.run(userId, k); });
}
function present(row) {
  const roles = roleRows(row.id);
  return {
    id: row.id, username: row.username, display_name: row.display_name, dept: row.dept, dept_id: row.dept_id,
    role: row.role, enabled: row.enabled, created_at: row.created_at,
    roles: roles,
    extra_menus: db.prepare('SELECT menu_key FROM app_user_menu WHERE user_id=?').all(row.id).map(function (x) { return x.menu_key; }),
    extra_funcs: db.prepare('SELECT func_key FROM app_user_func WHERE user_id=?').all(row.id).map(function (x) { return x.func_key; })
  };
}

module.exports = function register(route) {
  route('GET', '/api/users/simple', async (req, res) => {
    ok(res, db.prepare(`SELECT id, username, display_name, dept FROM app_user WHERE enabled=1 ORDER BY id`).all());
  });

  route('GET', '/api/users', async (req, res) => {
    ok(res, db.prepare(`SELECT id, username, display_name, dept, dept_id, role, enabled, created_at
      FROM app_user ORDER BY id`).all().map(present));
  });

  route('POST', '/api/users', async (req, res) => {
    const b = await readBody(req);
    const username = String(b.username || '').trim();
    const password = String(b.password || '');
    if (!username) throw httpError(400, '用户名不能为空');
    if (password.length < 10) throw httpError(400, '密码至少 10 位');
    const dd = resolveDept({ dept_id: null, dept: '' }, b);
    let info;
    try {
      info = db.prepare('INSERT INTO app_user(username,password,display_name,dept,dept_id,role,enabled,created_at) VALUES(?,?,?,?,?,?,1,?)')
        .run(username, auth.hashPassword(password), String(b.display_name || username).trim(), dd[1], dd[0], 'user', now());
    } catch (e) { throw httpError(400, '保存失败：用户名可能已存在'); }
    const id = Number(info.lastInsertRowid);
    try {
      applyRoles(id, b.role_ids);
      applyExtras(id, b.extra_menus, b.extra_funcs);
    } catch (e) {
      db.prepare('DELETE FROM app_user_role WHERE user_id=?').run(id);
      db.prepare('DELETE FROM app_user WHERE id=?').run(id);
      throw e;
    }
    ok(res, { id: id });
  });

  route('PUT', '/api/users/:id', async (req, res, p) => {
    const target = db.prepare('SELECT * FROM app_user WHERE id=?').get(p.id);
    if (!target) throw httpError(404, '用户不存在');
    const b = await readBody(req);
    const newEnabled = b.enabled !== undefined ? (b.enabled ? 1 : 0) : target.enabled;
    const roles = roleRows(target.id);
    if (roles.some(function (r) { return r.code === 'admin'; }) && target.enabled === 1 && newEnabled === 0 && otherEnabledAdmins(target.id) === 0) {
      throw httpError(400, '系统至少需要保留一个启用的超级管理员');
    }
    if (b.password !== undefined && b.password !== '' && String(b.password).length < 10) throw httpError(400, '密码至少 10 位');
    const dd = resolveDept(target, b);
    db.prepare('UPDATE app_user SET display_name=?, dept=?, dept_id=?, enabled=?, password=? WHERE id=?')
      .run(String(b.display_name !== undefined ? b.display_name : target.display_name),
        dd[1], dd[0], newEnabled,
        (b.password !== undefined && b.password !== '') ? auth.hashPassword(b.password) : target.password, p.id);
    if (b.role_ids) applyRoles(target.id, b.role_ids);
    if (b.extra_menus || b.extra_funcs) applyExtras(target.id, b.extra_menus, b.extra_funcs);
    if (newEnabled === 0 || b.password) db.prepare('DELETE FROM app_session WHERE user_id=?').run(p.id);
    ok(res, {});
  });

  route('DELETE', '/api/users/:id', async (req, res, p) => {
    if (Number(p.id) === Number(req.user.id)) throw httpError(400, '不能删除当前登录账号');
    const target = db.prepare('SELECT * FROM app_user WHERE id=?').get(p.id);
    if (!target) throw httpError(404, '用户不存在');
    if (roleRows(target.id).some(function (r) { return r.code === 'admin'; }) && target.enabled === 1 && otherEnabledAdmins(target.id) === 0) {
      throw httpError(400, '系统至少需要保留一个启用的超级管理员');
    }
    db.prepare('DELETE FROM app_session WHERE user_id=?').run(p.id);
    db.prepare('DELETE FROM app_user_role WHERE user_id=?').run(p.id);
    db.prepare('DELETE FROM app_user_menu WHERE user_id=?').run(p.id);
    db.prepare('DELETE FROM app_user_func WHERE user_id=?').run(p.id);
    db.prepare('DELETE FROM app_user WHERE id=?').run(p.id);
    ok(res, {});
  });
};
