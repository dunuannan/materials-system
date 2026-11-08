'use strict';
/* 认证与会话：scrypt 口令哈希 / Cookie 会话 / 角色与集中权限规则 */
const crypto = require('crypto');
const { db } = require('./db');
const { httpError, now } = require('./util');

const access = require('./access');
const ROLES = ['admin', 'manager', 'user', 'viewer'];
const SESSION_DAYS = 7;
const IDLE_MS = 30 * 60 * 1000;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 32).toString('hex');
  return salt + ':' + hash;
}
function verifyPassword(pw, stored) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 2) return false;
  const hash = crypto.scryptSync(String(pw), parts[0], 32).toString('hex');
  try { return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(parts[1])); }
  catch (e) { return false; }
}
function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach(function (part) {
    const i = part.indexOf('=');
    if (i <= 0) return;
    const key = part.slice(0, i).trim();
    const raw = part.slice(i + 1).trim();
    try { out[key] = decodeURIComponent(raw); }
    catch (e) { out[key] = raw; }
  });
  return out;
}
function createSession(userId) {
  const token = crypto.randomBytes(24).toString('hex');
  const seen = new Date().toISOString();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  db.prepare('INSERT INTO app_session(token,user_id,created_at,expires_at,last_seen_at) VALUES(?,?,?,?,?)')
    .run(token, userId, now(), expires, seen);
  db.prepare('DELETE FROM app_session WHERE expires_at < ?').run(seen);
  return token;
}
function destroySession(token) {
  db.prepare('DELETE FROM app_session WHERE token=?').run(token);
}
function resolveRequest(req) {
  const token = parseCookies(req.headers.cookie).mtoken;
  if (!token) return null;
  const row = db.prepare(`SELECT u.id, u.username, u.display_name, u.dept, u.dept_id, u.role,
      s.expires_at, s.last_seen_at
    FROM app_session s JOIN app_user u ON u.id=s.user_id
    WHERE s.token=? AND u.enabled=1`).get(token);
  if (!row) return null;
  const nowMs = Date.now();
  const seen = Date.parse(row.last_seen_at || '');
  if (row.expires_at < new Date(nowMs).toISOString() || !Number.isFinite(seen) || nowMs - seen > IDLE_MS) {
    destroySession(token);
    return null;
  }
  db.prepare('UPDATE app_session SET last_seen_at=? WHERE token=?').run(new Date(nowMs).toISOString(), token);
  delete row.expires_at;
  delete row.last_seen_at;
  return row;
}

function isAdmin(user) {
  return !!user && (user.role === 'admin' || (user.access && user.access.isAdmin));
}
function isManager(user) { return !!user && user.role === 'manager'; }
function isViewer(user) { return !!user && user.role === 'viewer'; }
function canApprove(user) { return isAdmin(user) || isManager(user); }

function need(user, func, message) {
  if (!access.allows(user.access, func)) throw httpError(403, message || '没有权限执行此操作');
}
function needMenu(user, keys, message) {
  const list = Array.isArray(keys) ? keys : [keys];
  if (list.some(function (key) { return access.allowsMenu(user.access, key); })) return;
  throw httpError(403, message || '没有访问该功能的权限');
}
function canApproveDocs(user) {
  return access.allows(user.access, 'doc.approve') || access.allows(user.access, 'doc.approve.any');
}

/* 集中权限规则（在路由处理器之前执行） */
function enforce(user, method, pathname) {
  if (pathname.indexOf('/api/auth/') === 0) return;
  user.access = access.loadAccess(user.id);
  const write = method !== 'GET' && method !== 'HEAD';
  if (pathname === '/api/users/simple') return;
  if (pathname === '/api/access/catalog') {
    if (!access.allows(user.access, 'user.manage') && !access.allows(user.access, 'role.manage')) need(user, 'role.manage');
    return;
  }
  if (pathname.indexOf('/api/users') === 0) { need(user, 'user.manage', '没有用户管理权限'); return; }
  if (pathname.indexOf('/api/roles') === 0) {
    if (method === 'GET' && access.allows(user.access, 'user.manage')) return;
    need(user, 'role.manage', '没有角色管理权限');
    return;
  }
  if (pathname.indexOf('/api/flows') === 0) { need(user, 'flow.manage', '没有流程设置权限'); return; }
  if (pathname.indexOf('/api/departments') === 0 && write) { need(user, 'dept.manage', '没有部门管理权限'); return; }
  if (pathname === '/api/wf/handover' && method === 'POST') {
    if (!canApproveDocs(user)) throw httpError(403, '没有审批权限，不能交接待办');
    return;
  }
  if (pathname === '/api/wf/todo') {
    if (!canApproveDocs(user)) needMenu(user, ['wf/todo'], '没有待办审批权限');
    return;
  }
  if (pathname === '/api/wf/done') {
    if (!canApproveDocs(user)) needMenu(user, ['wf/done'], '没有审批记录权限');
    return;
  }
  if (/^\/api\/docs\/\d+\/review$/.test(pathname) && method === 'POST') {
    if (!canApproveDocs(user)) throw httpError(403, '没有审批权限');
    return;
  }
  if (/^\/api\/(categories|items|warehouses|vendors)/.test(pathname) && write) {
    need(user, 'master.write', '没有基础信息维护权限');
    return;
  }
  if (!write) {
    if (pathname.indexOf('/api/categories') === 0) {
      needMenu(user, ['basic/category', 'basic/item', 'stock/info', 'stock/warning', 'doc/purchase', 'doc/inbound', 'doc/lend', 'doc/borrow'], '没有基础分类访问权限');
      return;
    }
    if (pathname.indexOf('/api/items') === 0) {
      needMenu(user, ['basic/item', 'doc/purchase', 'doc/inbound'], '没有物品信息访问权限');
      return;
    }
    if (pathname.indexOf('/api/warehouses') === 0) {
      needMenu(user, ['basic/warehouse', 'doc/inbound'], '没有仓库信息访问权限');
      return;
    }
    if (pathname.indexOf('/api/vendors') === 0) {
      needMenu(user, ['basic/vendor', 'doc/purchase', 'doc/inbound'], '没有销售商信息访问权限');
      return;
    }
    if (pathname === '/api/stock/warnings' || pathname === '/api/stock/expiring') {
      needMenu(user, ['stock/warning', 'stock/info'], '没有库存预警访问权限');
      return;
    }
    if (pathname === '/api/stock/options') {
      needMenu(user, ['stock/info', 'doc/lend', 'doc/borrow'], '没有库存选择权限');
      return;
    }
    if (pathname.indexOf('/api/stock') === 0) {
      needMenu(user, ['stock/info', 'stock/warning', 'doc/lend', 'doc/borrow'], '没有库存信息访问权限');
      return;
    }
    if (pathname === '/api/returnables') {
      needMenu(user, ['doc/return'], '没有退还管理访问权限');
      return;
    }
    if (pathname === '/api/ledger') {
      needMenu(user, ['report/data'], '没有数据查询权限');
      return;
    }
    if (pathname === '/api/overdue') {
      needMenu(user, ['report/overdue'], '没有催还管理权限');
      return;
    }
    if (pathname === '/api/purchasable') {
      needMenu(user, ['doc/inbound'], '没有入库申请权限');
      return;
    }
    if (pathname.indexOf('/api/docs') === 0 || pathname.indexOf('/api/doc-items') === 0) {
      if (canApproveDocs(user) || access.allows(user.access, 'doc.create')) return;
      needMenu(user, ['doc/purchase', 'doc/inbound', 'doc/lend', 'doc/borrow', 'doc/return', 'report/docs', 'wf/todo', 'wf/done'], '没有单据访问权限');
      return;
    }
  }
  if (write && (/^\/api\/docs/.test(pathname) || /^\/api\/doc-items/.test(pathname))) need(user, 'doc.create', '没有填写单据的权限');
}

/* 单据归属：创建人或超级管理员可改 */
function requireDocOwner(user, doc) {
  if (!doc) throw httpError(404, '单据不存在');
  if (isAdmin(user)) return;
  if (doc.created_by === user.id) return;
  throw httpError(403, '只有单据创建人或超级管理员可以修改该单据');
}

module.exports = {
  ROLES, hashPassword, verifyPassword, parseCookies, createSession, destroySession,
  resolveRequest, isAdmin, isManager, isViewer, canApprove, canApproveDocs, enforce, requireDocOwner, loadAccess: access.loadAccess
};
