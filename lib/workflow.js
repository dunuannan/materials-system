'use strict';
/* 顺序审批：通过进入下一步，退回上一步；第一步退回起草人。最后一步通过后才改库存。 */
const { db } = require('./db');
const { httpError, now } = require('./util');
const access = require('./access');
const effects = require('./doc-effects');

const DOC_TYPES = ['purchase', 'inbound', 'lend', 'borrow', 'return'];

function userIdsWith(func, deptId) {
  const users = deptId
    ? db.prepare('SELECT id FROM app_user WHERE enabled=1 AND dept_id=?').all(deptId)
    : db.prepare('SELECT id FROM app_user WHERE enabled=1').all();
  return users.filter(function (u) { return access.allows(access.loadAccess(u.id), func); }).map(function (u) { return u.id; });
}

function resolveCandidates(step, doc) {
  if (step.approver_kind === 'user') {
    const u = db.prepare('SELECT id FROM app_user WHERE id=? AND enabled=1').get(step.user_id);
    return u ? [u.id] : [];
  }
  const deptId = step.approver_kind === 'creator_dept' ? doc.created_by_dept : step.dept_id;
  const ids = userIdsWith('doc.approve', deptId);
  if (ids.length) return ids;
  return userIdsWith('doc.approve.any');
}

function openStep(instId, doc, step) {
  const ids = resolveCandidates(step, doc);
  if (!ids.length) throw httpError(400, '步骤「' + step.name + '」没有可审批的人，请先指定审批部门、审批人，或给相应角色开通审批权限');
  const info = db.prepare('INSERT INTO wf_task(inst_id,doc_id,seq,step_name,state,created_at) VALUES(?,?,?,?,?,?)')
    .run(instId, doc.id, step.seq, step.name, 'open', now());
  const ins = db.prepare('INSERT INTO wf_task_user(task_id,user_id) VALUES(?,?)');
  ids.forEach(function (id) { ins.run(Number(info.lastInsertRowid), id); });
  db.prepare('UPDATE wf_inst SET current_seq=?, status=?, updated_at=? WHERE id=?').run(step.seq, 'running', now(), instId);
}

function stepsOf(defId) {
  return db.prepare('SELECT * FROM wf_step WHERE def_id=? ORDER BY seq').all(defId);
}

function start(doc) {
  const def = db.prepare('SELECT * FROM wf_def WHERE doc_type=? AND enabled=1 ORDER BY id LIMIT 1').get(doc.type);
  if (!def) throw httpError(400, '该单据还没有启用的审批流程');
  const steps = stepsOf(def.id);
  if (!steps.length) throw httpError(400, '审批流程还没有步骤');
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare("UPDATE wf_task SET state='cancelled' WHERE doc_id=? AND state='open'").run(doc.id);
    db.prepare('DELETE FROM wf_inst WHERE doc_id=?').run(doc.id);
    const info = db.prepare('INSERT INTO wf_inst(doc_id,def_id,status,current_seq,updated_at) VALUES(?,?,?,?,?)')
      .run(doc.id, def.id, 'running', steps[0].seq, now());
    openStep(Number(info.lastInsertRowid), doc, steps[0]);
    db.prepare("UPDATE doc SET status='pending', updated_at=? WHERE id=?").run(now(), doc.id);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
    throw e;
  }
}

function cancel(docId) {
  db.prepare("UPDATE wf_task SET state='cancelled' WHERE doc_id=? AND state='open'").run(docId);
  db.prepare("UPDATE wf_inst SET status='cancelled', updated_at=? WHERE doc_id=? AND status='running'").run(now(), docId);
}

function act(doc, user, action, comment) {
  if (doc.status !== 'pending') throw httpError(400, '只有待审核的单据可以审批');
  if (action !== 'approve' && action !== 'reject') throw httpError(400, '无效审批动作');
  const note = String(comment || '').trim();
  if (!note) throw httpError(400, '请填写审批意见');
  const gate = access.loadAccess(user.id);
  const inst = db.prepare("SELECT * FROM wf_inst WHERE doc_id=? AND status='running'").get(doc.id);
  if (!inst) throw httpError(400, '单据没有进行中的审批');
  const task = db.prepare("SELECT * FROM wf_task WHERE inst_id=? AND state='open'").get(inst.id);
  if (!task) throw httpError(400, '没有待处理的审批步骤');
  const mine = db.prepare('SELECT 1 FROM wf_task_user WHERE task_id=? AND user_id=?').get(task.id, user.id);
  if (!mine && !access.allows(gate, 'doc.approve.any')) throw httpError(403, '这张单据当前不是由你审批');
  const steps = stepsOf(inst.def_id);
  const idx = steps.findIndex(function (s) { return s.seq === task.seq; });
  db.exec('BEGIN IMMEDIATE');
  try {
    const changed = db.prepare("UPDATE wf_task SET state=?, action=?, actor_id=?, comment=?, acted_at=? WHERE id=? AND state='open'")
      .run(action === 'approve' ? 'done' : 'returned', action, user.id, note.slice(0, 1000), now(), task.id);
    if (changed.changes !== 1) throw httpError(400, '单据状态已变化，请刷新');
    let status = 'pending';
    let stepName = '';
    if (action === 'approve') {
      const next = idx >= 0 ? steps[idx + 1] : null;
      if (next) {
        openStep(inst.id, doc, next);
        stepName = next.name;
      } else {
        if (db.prepare("UPDATE doc SET status='approved', updated_at=? WHERE id=? AND status='pending'").run(now(), doc.id).changes !== 1) {
          throw httpError(400, '单据状态已变化，请刷新');
        }
        if (doc.type === 'inbound') effects.applyInbound(doc);
        else if (doc.type === 'lend' || doc.type === 'borrow') effects.applyLendBorrow(doc);
        else if (doc.type === 'return') effects.applyReturn(doc);
        db.prepare("UPDATE wf_inst SET status='done', updated_at=? WHERE id=?").run(now(), inst.id);
        status = 'approved';
        stepName = '办结';
      }
    } else if (idx > 0) {
      openStep(inst.id, doc, steps[idx - 1]);
      stepName = steps[idx - 1].name;
    } else {
      db.prepare("UPDATE doc SET status='rejected', updated_at=? WHERE id=?").run(now(), doc.id);
      db.prepare("UPDATE wf_inst SET status='returned', current_seq=0, updated_at=? WHERE id=?").run(now(), inst.id);
      status = 'rejected';
      stepName = '起草';
    }
    db.prepare('INSERT INTO audit_log(user_id,doc_id,action,detail,created_at) VALUES(?,?,?,?,?)')
      .run(user.id, doc.id, action, note.slice(0, 1000), now());
    db.exec('COMMIT');
    return { status: status, step: stepName };
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
    throw e;
  }
}

function summary(docId) {
  const inst = db.prepare('SELECT * FROM wf_inst WHERE doc_id=?').get(docId);
  const history = db.prepare(`SELECT t.step_name, t.action, t.comment, t.acted_at, u.display_name AS actor_name
    FROM wf_task t LEFT JOIN app_user u ON u.id=t.actor_id
    WHERE t.doc_id=? AND t.state IN ('done','returned') ORDER BY t.id`).all(docId);
  if (!inst) return { steps: [], history: history, current_step: '' };
  const defs = db.prepare('SELECT seq, name FROM wf_step WHERE def_id=? ORDER BY seq').all(inst.def_id);
  const steps = defs.map(function (s) {
    let state = 'wait';
    if (inst.status === 'done' || s.seq < inst.current_seq) state = 'done';
    else if (s.seq === inst.current_seq && inst.status === 'running') state = 'cur';
    return { seq: s.seq, name: s.name, state: state };
  });
  const cur = defs.find(function (s) { return s.seq === inst.current_seq; });
  return { steps: steps, history: history, current_step: inst.status === 'running' && cur ? cur.name : (inst.status === 'done' ? '办结' : '') };
}

function canReview(docId, user) {
  const gate = user.access || access.loadAccess(user.id);
  if (access.allows(gate, 'doc.approve.any')) {
    return !!db.prepare("SELECT 1 FROM wf_task WHERE doc_id=? AND state='open'").get(docId);
  }
  return !!db.prepare(`SELECT 1 FROM wf_task t JOIN wf_task_user u ON u.task_id=t.id
    WHERE t.doc_id=? AND t.state='open' AND u.user_id=?`).get(docId, user.id);
}

function ensure() {
  db.exec(`CREATE TABLE IF NOT EXISTS wf_def(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_type TEXT NOT NULL,
    name TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT
  );
  CREATE TABLE IF NOT EXISTS wf_step(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    def_id INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    name TEXT NOT NULL,
    approver_kind TEXT NOT NULL,
    dept_id INTEGER,
    user_id INTEGER
  );
  CREATE TABLE IF NOT EXISTS wf_inst(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id INTEGER NOT NULL UNIQUE,
    def_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    current_seq INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT
  );
  CREATE TABLE IF NOT EXISTS wf_task(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inst_id INTEGER NOT NULL,
    doc_id INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    step_name TEXT,
    state TEXT NOT NULL,
    action TEXT,
    actor_id INTEGER,
    comment TEXT,
    created_at TEXT,
    acted_at TEXT
  );
  CREATE TABLE IF NOT EXISTS wf_task_user(
    task_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    PRIMARY KEY(task_id, user_id)
  );`);
  const ts = now();
  DOC_TYPES.forEach(function (type) {
    if (db.prepare('SELECT 1 FROM wf_def WHERE doc_type=?').get(type)) return;
    const info = db.prepare('INSERT INTO wf_def(doc_type,name,enabled,created_at) VALUES(?,?,1,?)').run(type, '默认审批', ts);
    db.prepare('INSERT INTO wf_step(def_id,seq,name,approver_kind,dept_id,user_id) VALUES(?,?,?,?,NULL,NULL)')
      .run(Number(info.lastInsertRowid), 1, '部门审批', 'creator_dept');
  });
  const pending = db.prepare("SELECT * FROM doc WHERE status='pending' AND id NOT IN (SELECT doc_id FROM wf_inst)").all();
  pending.forEach(function (doc) {
    try { start(doc); } catch (e) { console.error('[workflow] 未能补建进行中的审批', doc.id, e.message); }
  });
}

function canApproveUser(userId) {
  const gate = access.loadAccess(userId);
  return access.allows(gate, 'doc.approve') || access.allows(gate, 'doc.approve.any');
}

function handover(fromId, toId) {
  if (Number(fromId) === Number(toId)) throw httpError(400, '不能把单据交接给自己');
  if (!canApproveUser(fromId)) throw httpError(403, '没有审批权限，不能交接待办');
  const target = db.prepare('SELECT * FROM app_user WHERE id=? AND enabled=1').get(toId);
  if (!target) throw httpError(400, '交接人不存在或已停用');
  if (!canApproveUser(target.id)) throw httpError(400, '接收人没有审批权限，不能交接');
  const tasks = db.prepare(`SELECT t.id FROM wf_task t JOIN wf_task_user u ON u.task_id=t.id
    WHERE t.state='open' AND u.user_id=?`).all(fromId);
  const ins = db.prepare('INSERT OR IGNORE INTO wf_task_user(task_id,user_id) VALUES(?,?)');
  const del = db.prepare('DELETE FROM wf_task_user WHERE task_id=? AND user_id=?');
  tasks.forEach(function (t) { ins.run(t.id, target.id); del.run(t.id, fromId); });
  db.prepare('INSERT INTO audit_log(user_id,doc_id,action,detail,created_at) VALUES(?,?,?,?,?)')
    .run(fromId, null, 'handover', '交接给用户#' + target.id + '，共 ' + tasks.length + ' 条', now());
  return { count: tasks.length };
}

module.exports = { DOC_TYPES, ensure, start, cancel, act, summary, canReview, handover };
