'use strict';
/* 单据流程：提交审核 / 撤回 / 作废 / 审批（创建人或管理员可操作，审批另有角色限制） */
const { db } = require('./db');
const { ok, readBody, httpError, now } = require('./util');
const { getDoc } = require('./doc-common');
const auth = require('./auth');
const effects = require('./doc-effects');
const wf = require('./workflow');

function validateForSubmit(doc) {
  const n = db.prepare('SELECT COUNT(*) AS c FROM doc_item WHERE doc_id=?').get(doc.id).c;
  if (n === 0) throw httpError(400, '单据至少需要一条明细');
  if (doc.type === 'inbound' && !doc.warehouse_id) throw httpError(400, '请选择所属仓库');
  if (doc.type === 'inbound' && !db.prepare('SELECT id FROM warehouse WHERE id=?').get(doc.warehouse_id)) throw httpError(400, '所选仓库不存在');
  if (doc.type === 'lend' || doc.type === 'borrow') {
    if (!doc.applicant) throw httpError(400, '请填写领用/借用人');
    if (!doc.act_time) throw httpError(400, '请填写领用/借用时间');
  }
  if (doc.type === 'borrow') {
    if (!doc.due_date) throw httpError(400, '请填写应还日期');
    db.prepare('UPDATE doc_item SET due_date=? WHERE doc_id=? AND due_date IS NULL').run(doc.due_date, doc.id);
  }
  if (doc.type === 'return' && !doc.act_time) throw httpError(400, '请填写退还时间');
  if (doc.type === 'return') effects.validateReturnBatches(doc);
}

module.exports = function register(route) {
  route('POST', '/api/docs/:id/submit', async (req, res, p) => {
    const doc = getDoc(p.id);
    if (!doc) throw httpError(404, '单据不存在');
    auth.requireDocOwner(req.user, doc);
    if (!['draft', 'rejected'].includes(doc.status)) throw httpError(400, '只有撤回或退回的单据可以提交审核');
    validateForSubmit(doc);
    wf.start(doc);
    ok(res, { status: 'pending' });
  });

  route('POST', '/api/docs/:id/withdraw', async (req, res, p) => {
    const doc = getDoc(p.id);
    if (!doc) throw httpError(404, '单据不存在');
    auth.requireDocOwner(req.user, doc);
    if (doc.status !== 'pending') throw httpError(400, '只有待审核的单据可以撤回');
    wf.cancel(p.id);
    db.prepare("UPDATE doc SET status='draft', updated_at=? WHERE id=?").run(now(), p.id);
    ok(res, { status: 'draft' });
  });

  route('POST', '/api/docs/:id/void', async (req, res, p) => {
    const doc = getDoc(p.id);
    if (!doc) throw httpError(404, '单据不存在');
    auth.requireDocOwner(req.user, doc);
    if (!['draft', 'pending', 'rejected'].includes(doc.status)) throw httpError(400, '当前状态不允许作废');
    wf.cancel(p.id);
    db.prepare("UPDATE doc SET status='voided', updated_at=? WHERE id=?").run(now(), p.id);
    ok(res, { status: 'voided' });
  });

  /* 审批：通过进入下一步，退回上一步；最后一步通过后才改库存 */
  route('POST', '/api/docs/:id/review', async (req, res, p) => {
    const b = await readBody(req);
    const doc = getDoc(p.id);
    if (!doc) throw httpError(404, '单据不存在');
    ok(res, wf.act(doc, req.user, b.action, b.comment));
  });
};
