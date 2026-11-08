'use strict';
/* 报表查询：数据查询（入库/领用/借用/退还流水）与催还管理 */
const { db } = require('./db');
const { ok, httpError, like, today } = require('./util');
const { docScope } = require('./scope');

module.exports = function register(route) {
  route('GET', '/api/ledger', async (req, res, p, q) => {
    const type = q.get('type');
    if (!['inbound', 'lend', 'borrow', 'return'].includes(type)) throw httpError(400, '无效查询类型');
    let sql = `SELECT d.doc_no, d.applicant, d.dept, d.doc_date, d.act_time, d.updated_at, w.name AS warehouse_name, v.name AS vendor_name,
      di.item_name, di.spec, di.model, di.unit, di.qty, di.unit_price, di.amount, di.due_date
      FROM doc d JOIN doc_item di ON di.doc_id=d.id
      LEFT JOIN warehouse w ON w.id=d.warehouse_id
      LEFT JOIN vendor v ON v.id=d.vendor_id
      WHERE d.type=? AND d.status='approved'`;
    const args = [type];
    const see = docScope(req.user);
    sql += see.sql;
    args.push(...see.args);
    const kw = String(q.get('keyword') || '').trim();
    if (kw) { sql += ' AND (di.item_name LIKE ? OR d.doc_no LIKE ?)'; args.push(like(kw), like(kw)); }
    sql += ' ORDER BY d.id DESC, di.id';
    ok(res, db.prepare(sql).all(...args));
  });

  /* 催还：借用已审核且应还日期已过、仍有未还数量 */
  route('GET', '/api/overdue', async (req, res) => {
    const t = today();
    const see = docScope(req.user);
    const rows = db.prepare(`SELECT d.doc_no, d.applicant AS person, d.dept, d.act_time,
      di.id, di.item_name, di.unit, di.qty, di.due_date,
      COALESCE((SELECT SUM(r.qty) FROM doc_item r JOIN doc rd ON rd.id=r.doc_id
        WHERE r.origin_item_id=di.id AND rd.type='return' AND rd.status='approved'),0) AS returned
      FROM doc_item di JOIN doc d ON d.id=di.doc_id
      WHERE d.type='borrow' AND d.status='approved' AND di.due_date IS NOT NULL AND di.due_date < ?` + see.sql).all(t, ...see.args);
    const DAY = 24 * 3600 * 1000;
    const nowMs = new Date(t + 'T00:00:00Z').getTime();
    const out = rows.map((r) => {
      const dueMs = new Date(r.due_date + 'T00:00:00Z').getTime();
      const days = Math.max(1, Math.floor((nowMs - dueMs) / DAY));
      return Object.assign({}, r, { outstanding: r.qty - r.returned, overdue_days: days });
    }).filter((r) => r.outstanding > 0);
    ok(res, out);
  });
};
