'use strict';
/* 角色权限：菜单与功能。内置角色不能删除，超级管理员在判定时始终拥有全部权限。 */
const { db } = require('./db');
const { ok, readBody, httpError, now } = require('./util');
const { MENUS, FUNCS, MENU_KEYS, FUNC_KEYS } = require('./access');

function cleanKeys(list, allowed) {
  const src = Array.isArray(list) ? list : [];
  return src.filter(function (k, i) { return allowed.indexOf(k) >= 0 && src.indexOf(k) === i; });
}
function replaceGrants(table, idCol, id, keyCol, keys) {
  db.prepare('DELETE FROM ' + table + ' WHERE ' + idCol + '=?').run(id);
  const ins = db.prepare('INSERT INTO ' + table + '(' + idCol + ',' + keyCol + ') VALUES(?,?)');
  keys.forEach(function (k) { ins.run(id, k); });
}
function roleDetail(row) {
  return Object.assign({}, row, {
    menus: db.prepare('SELECT menu_key FROM app_role_menu WHERE role_id=? ORDER BY menu_key').all(row.id).map(function (x) { return x.menu_key; }),
    funcs: db.prepare('SELECT func_key FROM app_role_func WHERE role_id=? ORDER BY func_key').all(row.id).map(function (x) { return x.func_key; }),
    user_count: db.prepare('SELECT COUNT(*) AS c FROM app_user_role WHERE role_id=?').get(row.id).c
  });
}

module.exports = function register(route) {
  route('GET', '/api/access/catalog', async (req, res) => {
    ok(res, { menus: MENUS, funcs: FUNCS });
  });

  route('GET', '/api/roles', async (req, res) => {
    ok(res, db.prepare('SELECT * FROM app_role ORDER BY built_in DESC, id').all().map(roleDetail));
  });

  route('POST', '/api/roles', async (req, res) => {
    const b = await readBody(req);
    const name = String(b.name || '').trim();
    if (!name) throw httpError(400, '角色名称不能为空');
    const info = db.prepare('INSERT INTO app_role(code,name,built_in,created_at) VALUES(NULL,?,0,?)').run(name, now());
    const id = Number(info.lastInsertRowid);
    replaceGrants('app_role_menu', 'role_id', id, 'menu_key', cleanKeys(b.menus, MENU_KEYS));
    replaceGrants('app_role_func', 'role_id', id, 'func_key', cleanKeys(b.funcs, FUNC_KEYS));
    ok(res, { id: id });
  });

  route('PUT', '/api/roles/:id', async (req, res, p) => {
    const row = db.prepare('SELECT * FROM app_role WHERE id=?').get(p.id);
    if (!row) throw httpError(404, '角色不存在');
    const b = await readBody(req);
    const name = String(b.name || '').trim() || row.name;
    db.prepare('UPDATE app_role SET name=? WHERE id=?').run(name, row.id);
    if (row.code !== 'admin') {
      replaceGrants('app_role_menu', 'role_id', row.id, 'menu_key', cleanKeys(b.menus, MENU_KEYS));
      replaceGrants('app_role_func', 'role_id', row.id, 'func_key', cleanKeys(b.funcs, FUNC_KEYS));
    }
    ok(res, {});
  });

  route('DELETE', '/api/roles/:id', async (req, res, p) => {
    const row = db.prepare('SELECT * FROM app_role WHERE id=?').get(p.id);
    if (!row) throw httpError(404, '角色不存在');
    if (row.built_in) throw httpError(400, '内置角色不能删除');
    if (db.prepare('SELECT COUNT(*) AS c FROM app_user_role WHERE role_id=?').get(row.id).c) throw httpError(400, '仍有用户使用该角色，无法删除');
    db.prepare('DELETE FROM app_role_menu WHERE role_id=?').run(row.id);
    db.prepare('DELETE FROM app_role_func WHERE role_id=?').run(row.id);
    db.prepare('DELETE FROM app_role WHERE id=?').run(row.id);
    ok(res, {});
  });
};
