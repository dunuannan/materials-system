'use strict';
const { db, genDocNo } = require('./db');
const { ok, readBody, httpError, now, today, like } = require('./util');
const { TYPE_PREFIX, EDITABLE, getDoc, recalc, syncInboundSource } = require('./doc-common');
const auth = require('./auth');
const wf = require('./workflow');
const scope = require('./scope');

/* 所属部门就是录入人的归属部门，不接受表单另选。 */
db.prepare(`UPDATE doc SET created_by_dept=(SELECT dept_id FROM app_user WHERE app_user.id=doc.created_by)
  WHERE created_by_dept IS NULL AND created_by IS NOT NULL
  AND EXISTS (SELECT 1 FROM app_user WHERE app_user.id=doc.created_by AND dept_id IS NOT NULL)`).run();
db.prepare(`UPDATE doc SET use_dept_id=created_by_dept,
  dept=(SELECT name FROM department WHERE department.id=doc.created_by_dept)
  WHERE created_by_dept IS NOT NULL
  AND EXISTS (SELECT 1 FROM department WHERE department.id=doc.created_by_dept)`).run();

function ownerDept(doc) {
  const id = doc && doc.created_by_dept;
  return id ? db.prepare('SELECT id, name FROM department WHERE id=?').get(id) : null;
}
function resolveVendorId(type, value, fallback) {
  if (type !== 'purchase' && type !== 'inbound') return null;
  if (value === undefined) return fallback === undefined ? null : fallback;
  if (value === null || value === '') return null;
  const row = db.prepare('SELECT id FROM vendor WHERE id=?').get(value);
  if (!row) throw httpError(400, '所选销售商不存在');
  return row.id;
}

module.exports = function register(route) {
  /* 状态计数（注意：必须先于 /api/docs/:id 注册） */
  route('GET', '/api/docs/counts', async (req, res, p, q) => {
    const type = q.get('type');
    if (!TYPE_PREFIX[type]) throw httpError(400, '无效单据类型');
    let countSql = 'SELECT status, COUNT(*) AS c FROM doc d WHERE d.type=?';
    const countArgs = [type];
    const countScope = scope.docScope(req.user);
    countSql += countScope.sql;
    countArgs.push(...countScope.args);
    const rows = db.prepare(countSql + ' GROUP BY status').all(...countArgs);
    const m = { draft: 0, pending: 0, approved: 0, rejected: 0, voided: 0 };
    rows.forEach((r) => { m[r.status] = r.c; });
    ok(res, m);
  });

  route('GET', '/api/docs', async (req, res, p, q) => {
    const type = q.get('type');
    const inboundDone = type === 'purchase'
      ? `(CASE WHEN EXISTS(SELECT 1 FROM doc x WHERE x.type='inbound' AND x.status='approved' AND (
          x.source_doc_no=d.doc_no OR EXISTS(SELECT 1 FROM doc_item di WHERE di.doc_id=x.id AND di.origin_doc_no=d.doc_no)
        )) THEN 1 ELSE 0 END) AS inbound_done, `
      : '';
    let sql = 'SELECT d.*, w.name AS warehouse_name, dep.name AS creator_dept_name, v.name AS vendor_name, ' + inboundDone +
      "(SELECT t.step_name FROM wf_task t WHERE t.doc_id=d.id AND t.state='open' ORDER BY t.id DESC LIMIT 1) AS current_step, " +
      '(SELECT COUNT(*) FROM doc_item di WHERE di.doc_id=d.id) AS item_count ' +
      'FROM doc d LEFT JOIN warehouse w ON w.id=d.warehouse_id ' +
      'LEFT JOIN department dep ON dep.id=d.created_by_dept ' +
      'LEFT JOIN vendor v ON v.id=d.vendor_id WHERE 1=1';
    const args = [];
    if (type) { sql += ' AND d.type=?'; args.push(type); }
    const status = q.get('status');
    if (status) { sql += ' AND d.status=?'; args.push(status); }
    if (q.has('statuses')) {
      const statuses = q.get('statuses').split(',').filter((s) => ['draft', 'pending', 'approved', 'rejected', 'voided'].includes(s));
      if (statuses.length) { sql += ' AND d.status IN (' + statuses.map(() => '?').join(',') + ')'; args.push(...statuses); }
      else sql += ' AND 0';
    }
    const no = String(q.get('no') || '').trim();
    if (no) { sql += ' AND d.doc_no LIKE ?'; args.push('%' + no + '%'); }
    const applicant = String(q.get('applicant') || '').trim();
    if (applicant) { sql += ' AND d.applicant LIKE ?'; args.push('%' + applicant + '%'); }
    const listScope = scope.docScope(req.user);
    sql += listScope.sql;
    args.push(...listScope.args);
    const total = q.has('page') ? db.prepare('SELECT COUNT(*) AS n FROM (' + sql + ')').get(...args).n : null;
    sql += ' ORDER BY d.id DESC';
    function mark(rows) {
      rows.forEach(function (r) { r.can_review = r.status === 'pending' && wf.canReview(r.id, req.user); });
      return rows;
    }
    if (total !== null) {
      const page = Math.max(1, Number.parseInt(q.get('page'), 10) || 1);
      const size = Math.max(1, Math.min(100, Number.parseInt(q.get('size'), 10) || 20));
      return ok(res, { rows: mark(db.prepare(sql + ' LIMIT ? OFFSET ?').all(...args, size, (page - 1) * size)), total });
    }
    ok(res, mark(db.prepare(sql).all(...args)));
  });

  route('POST', '/api/docs', async (req, res) => {
    const b = await readBody(req);
    const type = b.type;
    if (!TYPE_PREFIX[type]) throw httpError(400, '无效单据类型');
    const ownDept = req.user.dept_id ? db.prepare('SELECT id, name FROM department WHERE id=?').get(req.user.dept_id) : null;
    const docNo = genDocNo(TYPE_PREFIX[type]);
    const vendorId = resolveVendorId(type, b.vendor_id, null);
    const info = db.prepare('INSERT INTO doc(doc_no,type,status,applicant,dept,use_dept_id,contact,doc_date,warehouse_id,vendor_id,remark,act_time,due_date,created_by,created_by_dept,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(docNo, type, 'draft',
        b.applicant || req.user.display_name || '超级管理员',
        ownDept ? ownDept.name : (req.user.dept || ''),
        ownDept ? ownDept.id : null,
        b.contact || '',
        b.doc_date || today(),
        b.warehouse_id || null,
        vendorId,
        b.remark || '', b.act_time || '', b.due_date || '',
        req.user.id, req.user.dept_id, now(), now());
    ok(res, { id: Number(info.lastInsertRowid), doc_no: docNo });
  });

  route('GET', '/api/docs/:id', async (req, res, p) => {
    const doc = db.prepare('SELECT d.*, w.name AS warehouse_name, dep.name AS creator_dept_name, v.name AS vendor_name FROM doc d ' +
      'LEFT JOIN warehouse w ON w.id=d.warehouse_id LEFT JOIN department dep ON dep.id=d.created_by_dept ' +
      'LEFT JOIN vendor v ON v.id=d.vendor_id WHERE d.id=?').get(p.id);
    if (!doc) throw httpError(404, '单据不存在');
    if (!scope.canSeeDoc(req.user, doc) && !wf.canReview(doc.id, req.user)) throw httpError(403, '无权查看该单据');
    const items = db.prepare('SELECT * FROM doc_item WHERE doc_id=? ORDER BY id').all(p.id);
    ok(res, { doc, items, flow: wf.summary(p.id) });
  });

  route('PUT', '/api/docs/:id', async (req, res, p) => {
    const b = await readBody(req);
    const doc = getDoc(p.id);
    auth.requireDocOwner(req.user, doc);
    if (!EDITABLE.includes(doc.status)) throw httpError(400, '单据已提交，只有撤回或退回后才能修改');
    const own = ownerDept(doc);
    const vendorId = resolveVendorId(doc.type, b.vendor_id, doc.vendor_id);
    db.prepare('UPDATE doc SET applicant=?, dept=?, use_dept_id=?, contact=?, doc_date=?, warehouse_id=?, vendor_id=?, act_time=?, due_date=?, remark=?, updated_at=? WHERE id=?')
      .run(b.applicant !== undefined ? b.applicant : doc.applicant, own ? own.name : '', own ? own.id : null,
        b.contact !== undefined ? b.contact : doc.contact,
        b.doc_date !== undefined ? b.doc_date : doc.doc_date,
        b.warehouse_id !== undefined ? (b.warehouse_id || null) : doc.warehouse_id,
        vendorId,
        b.act_time !== undefined ? b.act_time : doc.act_time,
        b.due_date !== undefined ? b.due_date : doc.due_date,
        b.remark !== undefined ? b.remark : doc.remark, now(), p.id);
    ok(res, {});
  });

  route('DELETE', '/api/docs/:id', async (req, res, p) => {
    const doc = getDoc(p.id);
    auth.requireDocOwner(req.user, doc);
    if (!EDITABLE.includes(doc.status) && doc.status !== 'voided') {
      throw httpError(400, '仅临时保存、已退回或已作废的单据可以删除');
    }
    db.prepare('DELETE FROM doc_item WHERE doc_id=?').run(p.id);
    db.prepare('DELETE FROM doc WHERE id=?').run(p.id);
    ok(res, {});
  });

  /* 可提取的采购单：已审核，且没有被其他未作废入库单的明细占用 */
  route('GET', '/api/purchasable', async (req, res, p, q) => {
    const see = scope.docScope(req.user);
    const kw = (q.get('keyword') || '').trim();
    let sql = `SELECT d.id, d.doc_no, d.applicant, d.dept, d.doc_date, d.total_qty, d.total_amount
      FROM doc d WHERE d.type='purchase' AND d.status='approved'
      AND NOT EXISTS(SELECT 1 FROM doc_item di JOIN doc x ON x.id=di.doc_id
        WHERE x.type='inbound' AND x.status<>'voided' AND di.origin_doc_no=d.doc_no)`;
    const args = [];
    if (kw) {
      const pattern = like(kw);
      sql += ` AND (d.doc_no LIKE ? OR IFNULL(d.applicant,'') LIKE ? OR IFNULL(d.dept,'') LIKE ?
        OR EXISTS(SELECT 1 FROM doc_item i WHERE i.doc_id=d.id
          AND (IFNULL(i.item_name,'') LIKE ? OR IFNULL(i.spec,'') LIKE ? OR IFNULL(i.model,'') LIKE ?)))`;
      args.push(pattern, pattern, pattern, pattern, pattern, pattern);
    }
    sql += see.sql + ' ORDER BY d.id DESC';
    args.push(...see.args);
    const rows = db.prepare(sql).all(...args);
    const itemStmt = db.prepare('SELECT item_name, spec, model, unit, qty FROM doc_item WHERE doc_id=? ORDER BY id');
    rows.forEach((row) => { row.items = itemStmt.all(row.id); });
    ok(res, rows);
  });

  /* 提取采购单到入库申请。一张入库单可以提取多张采购单，同一张不能重复提取。 */
  route('POST', '/api/docs/:id/extract', async (req, res, p) => {
    const b = await readBody(req);
    const doc = getDoc(p.id);
    auth.requireDocOwner(req.user, doc);
    if (doc.type !== 'inbound') throw httpError(400, '仅入库申请可以提取采购单');
    if (!EDITABLE.includes(doc.status)) throw httpError(400, '当前状态不允许提取采购单');
    const src = db.prepare("SELECT * FROM doc WHERE doc_no=? AND type='purchase' AND status='approved'").get(b.source_doc_no);
    if (!src) throw httpError(400, '采购单不存在或未审核通过');
    if (!scope.canSeeDoc(req.user, src)) throw httpError(403, '无权提取该采购计划');
    const own = db.prepare('SELECT COUNT(*) AS c FROM doc_item WHERE doc_id=? AND origin_doc_no=?').get(p.id, b.source_doc_no).c;
    if (own > 0) throw httpError(400, '该采购单已在本入库单中，不能重复提取');
    const used = db.prepare(`SELECT COUNT(*) AS c FROM doc_item di JOIN doc x ON x.id=di.doc_id
      WHERE x.type='inbound' AND x.status<>'voided' AND x.id<>? AND di.origin_doc_no=?`).get(p.id, b.source_doc_no).c;
    if (used > 0) throw httpError(400, '该采购单已被提取入库');
    const srcItems = db.prepare('SELECT * FROM doc_item WHERE doc_id=? ORDER BY id').all(src.id);
    if (!srcItems.length) throw httpError(400, '该采购单没有明细');
    db.exec('BEGIN IMMEDIATE');
    try {
      const ins = db.prepare('INSERT INTO doc_item(doc_id,item_id,item_code,item_name,category_name,spec,model,unit,unit_price,qty,amount,product_date,shelf_life,origin_doc_no) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
      srcItems.forEach((di) => ins.run(p.id, di.item_id, di.item_code, di.item_name, di.category_name, di.spec, di.model, di.unit, di.unit_price, di.qty, di.amount, di.product_date, di.shelf_life, b.source_doc_no));
      if (!doc.vendor_id && src.vendor_id) {
        db.prepare('UPDATE doc SET vendor_id=?, updated_at=? WHERE id=?').run(src.vendor_id, now(), p.id);
      }
      recalc(p.id);
      syncInboundSource(p.id);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    ok(res, { count: srcItems.length });
  });
};
