'use strict';
/* 业务数据可见范围：超级管理员看全部，部门资产管理员看本部门，其余只看自己提交的。 */
const { db } = require('./db');
const auth = require('./auth');
const access = require('./access');

function isDeptManager(user) {
  if (!user) return false;
  if (user.role === 'manager') return true;
  const roles = (user.access && user.access.roles) || [];
  return roles.some(function (r) { return r.code === 'manager'; });
}

function docScope(user) {
  if (auth.isAdmin(user)) return { sql: '', args: [] };
  if (isDeptManager(user) && user.dept_id) return { sql: ' AND (d.created_by=? OR d.created_by_dept=?)', args: [user.id, user.dept_id] };
  return { sql: ' AND d.created_by=?', args: [user.id] };
}

function canSeeDoc(user, doc) {
  if (!doc) return false;
  if (auth.isAdmin(user)) return true;
  if (Number(doc.created_by) === Number(user.id)) return true;
  return isDeptManager(user) && !!user.dept_id && Number(doc.created_by_dept) === Number(user.dept_id);
}

function stockScope(user) {
  if (auth.isAdmin(user)) return { sql: '', args: [] };
  if (isDeptManager(user) && user.dept_id) return { sql: ' AND (ed.created_by=? OR ed.created_by_dept=?)', args: [user.id, user.dept_id] };
  return { sql: ' AND ed.created_by=?', args: [user.id] };
}

function actorOf(userId) {
  const row = db.prepare('SELECT id, role, dept_id FROM app_user WHERE id=?').get(userId);
  if (!row) return null;
  return { id: row.id, role: row.role, dept_id: row.dept_id, access: access.loadAccess(row.id) };
}

function canSeeStock(user, stockId) {
  const ed = db.prepare(`SELECT ed.created_by, ed.created_by_dept FROM stock s
    JOIN doc ed ON ed.doc_no=s.entry_doc_no AND ed.type='inbound' WHERE s.id=?`).get(stockId);
  return !!ed && canSeeDoc(user, ed);
}

function canSeeOrigin(user, originItemId) {
  const row = db.prepare(`SELECT d.created_by, d.created_by_dept, d.type FROM doc_item di
    JOIN doc d ON d.id=di.doc_id WHERE di.id=?`).get(originItemId);
  if (!row || (row.type !== 'lend' && row.type !== 'borrow')) return false;
  return canSeeDoc(user, row);
}

module.exports = { isDeptManager, docScope, canSeeDoc, stockScope, actorOf, canSeeStock, canSeeOrigin };
