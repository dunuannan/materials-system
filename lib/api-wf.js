'use strict';
/* 流程设置、待我审批、审批记录、审批交接 */
const { db } = require('./db');
const { ok, readBody, httpError, now } = require('./util');
const access = require('./access');
const wf = require('./workflow');

const KINDS = ['creator_dept', 'dept', 'user'];
const TYPE_LABEL = { purchase: '购置计划', inbound: '入库', lend: '领用', borrow: '借用', return: '退还' };

function saveFlow(type, b) {
  if (wf.DOC_TYPES.indexOf(type) < 0) throw httpError(400, '无效单据类型');
  const steps = Array.isArray(b.steps) ? b.steps : [];
  if (!steps.length) throw httpError(400, '至少保留一个审批步骤');
  steps.forEach(function (s, i) {
    if (!String(s.name || '').trim()) throw httpError(400, '第 ' + (i + 1) + ' 步名称不能为空');
    if (KINDS.indexOf(s.approver_kind) < 0) throw httpError(400, '第 ' + (i + 1) + ' 步的审批人无效');
    if (s.approver_kind === 'dept' && !db.prepare('SELECT id FROM department WHERE id=?').get(s.dept_id)) throw httpError(400, '第 ' + (i + 1) + ' 步的审批部门不存在');
    if (s.approver_kind === 'user' && !db.prepare('SELECT id FROM app_user WHERE id=? AND enabled=1').get(s.user_id)) throw httpError(400, '第 ' + (i + 1) + ' 步的审批人不存在或已停用');
  });
  let def = db.prepare('SELECT * FROM wf_def WHERE doc_type=? ORDER BY id LIMIT 1').get(type);
  if (def) {
    const running = db.prepare("SELECT COUNT(*) AS c FROM wf_inst WHERE def_id=? AND status='running'").get(def.id).c;
    if (running) throw httpError(400, '还有 ' + running + ' 张单据正在审批，办结或撤回后才能修改流程');
  }
  const enabled = b.enabled === undefined || b.enabled ? 1 : 0;
  const name = String(b.name || '').trim() || (TYPE_LABEL[type] + '审批');
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!def) {
      const info = db.prepare('INSERT INTO wf_def(doc_type,name,enabled,created_at) VALUES(?,?,?,?)').run(type, name, enabled, now());
      def = { id: Number(info.lastInsertRowid) };
    } else {
      db.prepare('UPDATE wf_def SET name=?, enabled=? WHERE id=?').run(name, enabled, def.id);
      db.prepare('DELETE FROM wf_step WHERE def_id=?').run(def.id);
    }
    const ins = db.prepare('INSERT INTO wf_step(def_id,seq,name,approver_kind,dept_id,user_id) VALUES(?,?,?,?,?,?)');
    steps.forEach(function (s, i) {
      ins.run(def.id, i + 1, String(s.name).trim(), s.approver_kind,
        s.approver_kind === 'dept' ? s.dept_id : null,
        s.approver_kind === 'user' ? s.user_id : null);
    });
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
    throw e;
  }
}

function flowRows() {
  return wf.DOC_TYPES.map(function (type) {
    const def = db.prepare('SELECT * FROM wf_def WHERE doc_type=? ORDER BY id LIMIT 1').get(type);
    const steps = def ? db.prepare('SELECT * FROM wf_step WHERE def_id=? ORDER BY seq').all(def.id) : [];
    return { type: type, label: TYPE_LABEL[type], def: def || null, steps: steps };
  });
}

module.exports = function register(route) {
  route('GET', '/api/flows', async (req, res) => { ok(res, flowRows()); });
  route('PUT', '/api/flows/:type', async (req, res, p) => {
    saveFlow(p.type, await readBody(req));
    ok(res, {});
  });

  route('GET', '/api/wf/todo', async (req, res) => {
    const any = access.allows(req.user.access, 'doc.approve.any');
    const sql = any
      ? `SELECT d.id, d.doc_no, d.type, d.applicant, d.dept, d.status, d.updated_at, t.step_name AS current_step, t.created_at AS task_at
         FROM wf_task t JOIN doc d ON d.id=t.doc_id WHERE t.state='open' AND d.status='pending' ORDER BY t.id DESC`
      : `SELECT d.id, d.doc_no, d.type, d.applicant, d.dept, d.status, d.updated_at, t.step_name AS current_step, t.created_at AS task_at
         FROM wf_task t JOIN wf_task_user u ON u.task_id=t.id AND u.user_id=?
         JOIN doc d ON d.id=t.doc_id WHERE t.state='open' AND d.status='pending' ORDER BY t.id DESC`;
    const rows = any ? db.prepare(sql).all() : db.prepare(sql).all(req.user.id);
    rows.forEach(function (r) { r.type_label = TYPE_LABEL[r.type] || r.type; r.can_review = true; });
    ok(res, rows);
  });

  route('GET', '/api/wf/done', async (req, res) => {
    const any = access.allows(req.user.access, 'doc.approve.any');
    const sql = `SELECT t.step_name, t.action, t.comment, t.acted_at, d.doc_no, d.type, d.applicant, u.display_name AS actor_name
      FROM wf_task t JOIN doc d ON d.id=t.doc_id LEFT JOIN app_user u ON u.id=t.actor_id
      WHERE t.state IN ('done','returned') ` + (any ? '' : 'AND t.actor_id=? ') + 'ORDER BY t.id DESC LIMIT 200';
    const rows = any ? db.prepare(sql).all() : db.prepare(sql).all(req.user.id);
    rows.forEach(function (r) { r.type_label = TYPE_LABEL[r.type] || r.type; });
    ok(res, rows);
  });

  route('POST', '/api/wf/handover', async (req, res) => {
    const b = await readBody(req);
    ok(res, wf.handover(req.user.id, b.to_user_id));
  });
};
