'use strict';
/* 角色、菜单、功能权限。超级管理员始终拥有全部权限，用户权限是角色权限与额外授权的并集。 */
const { db } = require('./db');

const MENUS = [
  { key: 'basic/category', label: '基础分类', group: '基础信息' },
  { key: 'basic/item', label: '物品信息', group: '基础信息' },
  { key: 'basic/warehouse', label: '仓库信息', group: '基础信息' },
  { key: 'basic/vendor', label: '销售商信息', group: '基础信息' },
  { key: 'doc/purchase', label: '购置计划', group: '业务' },
  { key: 'doc/inbound', label: '入库申请', group: '业务' },
  { key: 'stock/info', label: '库存信息', group: '业务' },
  { key: 'stock/warning', label: '库存预警', group: '业务' },
  { key: 'doc/lend', label: '领用申请', group: '业务' },
  { key: 'doc/borrow', label: '借用申请', group: '业务' },
  { key: 'doc/return', label: '退还管理', group: '业务' },
  { key: 'report/overdue', label: '催还管理', group: '查询' },
  { key: 'report/data', label: '数据查询', group: '查询' },
  { key: 'report/docs', label: '单据查询', group: '查询' },
  { key: 'wf/todo', label: '待我审批', group: '流程审批' },
  { key: 'wf/done', label: '审批记录', group: '流程审批' },
  { key: 'sys/profile', label: '个人中心', group: '系统设置' },
  { key: 'sys/roles', label: '角色权限', group: '系统设置' },
  { key: 'sys/users', label: '用户管理', group: '系统设置' },
  { key: 'sys/depts', label: '部门管理', group: '系统设置' },
  { key: 'sys/flows', label: '流程设置', group: '系统设置' }
];
const FUNCS = [
  { key: 'master.write', label: '维护基础信息' },
  { key: 'doc.create', label: '填写并提交单据' },
  { key: 'doc.approve', label: '审批分给自己的单据' },
  { key: 'doc.approve.any', label: '审批全部单据' },
  { key: 'user.manage', label: '管理用户' },
  { key: 'dept.manage', label: '管理部门' },
  { key: 'role.manage', label: '管理角色权限' },
  { key: 'flow.manage', label: '管理审批流程' }
];
const MENU_KEYS = MENUS.map(function (m) { return m.key; });
const FUNC_KEYS = FUNCS.map(function (f) { return f.key; });

const READ_MENUS = ['basic/category', 'basic/item', 'basic/warehouse', 'basic/vendor', 'stock/info', 'stock/warning', 'report/overdue', 'report/data', 'report/docs', 'sys/profile'];
const BIZ_MENUS = READ_MENUS.concat(['doc/purchase', 'doc/inbound', 'doc/lend', 'doc/borrow', 'doc/return']);
const ROLE_SEED = [
  { code: 'admin', name: '超级管理员', menus: MENU_KEYS, funcs: FUNC_KEYS },
  { code: 'manager', name: '资产管理员', menus: BIZ_MENUS.concat(['wf/todo', 'wf/done']), funcs: ['doc.create', 'doc.approve'] },
  { code: 'user', name: '普通用户', menus: BIZ_MENUS, funcs: ['doc.create'] },
  { code: 'viewer', name: '只读用户', menus: READ_MENUS, funcs: [] }
];

function ensure() {
  db.exec(`CREATE TABLE IF NOT EXISTS app_role(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    name TEXT NOT NULL,
    built_in INTEGER NOT NULL DEFAULT 0,
    created_at TEXT
  );
  CREATE TABLE IF NOT EXISTS app_role_menu(role_id INTEGER NOT NULL, menu_key TEXT NOT NULL, PRIMARY KEY(role_id, menu_key));
  CREATE TABLE IF NOT EXISTS app_role_func(role_id INTEGER NOT NULL, func_key TEXT NOT NULL, PRIMARY KEY(role_id, func_key));
  CREATE TABLE IF NOT EXISTS app_user_role(user_id INTEGER NOT NULL, role_id INTEGER NOT NULL, PRIMARY KEY(user_id, role_id));
  CREATE TABLE IF NOT EXISTS app_user_menu(user_id INTEGER NOT NULL, menu_key TEXT NOT NULL, PRIMARY KEY(user_id, menu_key));
  CREATE TABLE IF NOT EXISTS app_user_func(user_id INTEGER NOT NULL, func_key TEXT NOT NULL, PRIMARY KEY(user_id, func_key));`);
  const now = require('./util').now();
  ROLE_SEED.forEach(function (r) {
    let row = db.prepare('SELECT * FROM app_role WHERE code=?').get(r.code);
    if (!row) {
      const info = db.prepare('INSERT INTO app_role(code,name,built_in,created_at) VALUES(?,?,1,?)').run(r.code, r.name, now);
      row = { id: Number(info.lastInsertRowid) };
    }
    if (!db.prepare('SELECT 1 FROM app_role_menu WHERE role_id=?').get(row.id)) {
      const ins = db.prepare('INSERT INTO app_role_menu(role_id,menu_key) VALUES(?,?)');
      r.menus.forEach(function (k) { ins.run(row.id, k); });
    }
    if (!db.prepare('SELECT 1 FROM app_role_func WHERE role_id=?').get(row.id) && r.funcs.length) {
      const ins = db.prepare('INSERT INTO app_role_func(role_id,func_key) VALUES(?,?)');
      r.funcs.forEach(function (k) { ins.run(row.id, k); });
    }
  });
  const users = db.prepare('SELECT id, role FROM app_user').all();
  users.forEach(function (u) {
    if (db.prepare('SELECT 1 FROM app_user_role WHERE user_id=?').get(u.id)) return;
    const role = db.prepare('SELECT id FROM app_role WHERE code=?').get(u.role || 'user')
      || db.prepare("SELECT id FROM app_role WHERE code='user'").get();
    if (role) db.prepare('INSERT INTO app_user_role(user_id,role_id) VALUES(?,?)').run(u.id, role.id);
  });
}

function loadAccess(userId) {
  const roles = db.prepare(`SELECT r.id, r.code, r.name, r.built_in FROM app_role r
    JOIN app_user_role ur ON ur.role_id=r.id WHERE ur.user_id=? ORDER BY r.id`).all(userId);
  const isAdmin = roles.some(function (r) { return r.code === 'admin'; });
  if (isAdmin) return { isAdmin: true, roles: roles, menus: MENU_KEYS.slice(), funcs: FUNC_KEYS.slice() };
  const menus = new Set();
  const funcs = new Set();
  roles.forEach(function (r) {
    db.prepare('SELECT menu_key FROM app_role_menu WHERE role_id=?').all(r.id).forEach(function (x) { menus.add(x.menu_key); });
    db.prepare('SELECT func_key FROM app_role_func WHERE role_id=?').all(r.id).forEach(function (x) { funcs.add(x.func_key); });
  });
  db.prepare('SELECT menu_key FROM app_user_menu WHERE user_id=?').all(userId).forEach(function (x) { menus.add(x.menu_key); });
  db.prepare('SELECT func_key FROM app_user_func WHERE user_id=?').all(userId).forEach(function (x) { funcs.add(x.func_key); });
  menus.add('sys/profile');
  return { isAdmin: false, roles: roles, menus: Array.from(menus), funcs: Array.from(funcs) };
}

function allows(access, func) {
  return !!access && (access.isAdmin || access.funcs.indexOf(func) >= 0);
}
function allowsMenu(access, menu) {
  return !!access && (access.isAdmin || (access.menus || []).indexOf(menu) >= 0);
}

module.exports = { MENUS, FUNCS, MENU_KEYS, FUNC_KEYS, ensure, loadAccess, allows, allowsMenu };
