'use strict';
/* 层级部门：层级码每级 3 位，类别为管理部门、使用部门或其他 */
const { db } = require('./db');
const { ok, readBody, httpError, now } = require('./util');

const CATEGORIES = { manage: '管理部门', use: '使用部门', other: '其他' };

function nextCode(parentId) {
  const parent = parentId ? db.prepare('SELECT * FROM department WHERE id=?').get(parentId) : null;
  if (parentId && !parent) throw httpError(400, '上级部门不存在');
  const prefix = parent ? parent.code : '';
  const list = parent
    ? db.prepare('SELECT code FROM department WHERE parent_id=?').all(parent.id)
    : db.prepare('SELECT code FROM department WHERE parent_id IS NULL').all();
  let max = 0;
  list.forEach(function (r) {
    const tail = String(r.code || '').slice(prefix.length);
    if (/^\d{3}$/.test(tail)) max = Math.max(max, Number(tail));
  });
  if (max >= 999) throw httpError(400, '这一级的部门编号已满');
  return prefix + String(max + 1).padStart(3, '0');
}
function categoryOf(value, fallback) {
  const v = value === undefined ? fallback : value;
  if (!CATEGORIES[v]) throw httpError(400, '单位类别无效');
  return v;
}

module.exports = function register(route) {
  route('GET', '/api/departments', async (req, res) => {
    const rows = db.prepare(`SELECT d.*, (SELECT COUNT(*) FROM app_user u WHERE u.dept_id=d.id) AS user_count
      FROM department d ORDER BY d.code`).all();
    rows.forEach(function (r) { r.category_label = CATEGORIES[r.category] || r.category; });
    ok(res, rows);
  });

  route('POST', '/api/departments', async (req, res) => {
    const b = await readBody(req);
    const name = String(b.name || '').trim();
    if (!name) throw httpError(400, '部门名称不能为空');
    const parentId = b.parent_id ? Number(b.parent_id) : null;
    const code = nextCode(parentId);
    const category = categoryOf(b.category, 'use');
    try {
      const info = db.prepare('INSERT INTO department(code,name,parent_id,category,enabled,created_at) VALUES(?,?,?,?,1,?)')
        .run(code, name, parentId, category, now());
      ok(res, { id: Number(info.lastInsertRowid), code: code });
    } catch (e) { throw httpError(400, '保存失败：部门代码可能已存在'); }
  });

  route('PUT', '/api/departments/:id', async (req, res, p) => {
    const row = db.prepare('SELECT * FROM department WHERE id=?').get(p.id);
    if (!row) throw httpError(404, '部门不存在');
    const b = await readBody(req);
    const name = (b.name !== undefined && String(b.name).trim()) ? String(b.name).trim() : row.name;
    const enabled = b.enabled !== undefined ? (b.enabled ? 1 : 0) : row.enabled;
    const category = b.category !== undefined ? categoryOf(b.category) : (row.category || 'use');
    db.prepare('UPDATE department SET name=?, enabled=?, category=? WHERE id=?').run(name, enabled, category, p.id);
    db.prepare('UPDATE app_user SET dept=? WHERE dept_id=?').run(name, p.id);
    db.prepare('UPDATE doc SET dept=? WHERE use_dept_id=?').run(name, p.id);
    ok(res, {});
  });

  route('DELETE', '/api/departments/:id', async (req, res, p) => {
    if (db.prepare('SELECT COUNT(*) AS c FROM app_user WHERE dept_id=?').get(p.id).c) throw httpError(400, '该部门下存在用户，无法删除');
    if (db.prepare('SELECT COUNT(*) AS c FROM department WHERE parent_id=?').get(p.id).c) throw httpError(400, '请先删除下级部门');
    db.prepare('DELETE FROM department WHERE id=?').run(p.id);
    ok(res, {});
  });
};
