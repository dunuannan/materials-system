'use strict';
/* 库存管理：库存信息 / 库存预警 / 近效期 / 可领用库存 / 可退还明细 */
const { db } = require('./db');
const { ok, like, today } = require('./util');
const { stockScope, docScope } = require('./scope');

module.exports = function register(route) {
  route('GET', '/api/stock', async (req, res, p, q) => {
    let sql = 'SELECT s.*, i.code AS item_code, i.name AS item_name, i.category_id, i.category_name, i.spec, i.model, i.unit, w.name AS warehouse_name ' +
      "FROM stock s JOIN doc ed ON ed.doc_no=s.entry_doc_no AND ed.type='inbound' " +
      'LEFT JOIN item i ON i.id=s.item_id LEFT JOIN warehouse w ON w.id=s.warehouse_id WHERE 1=1';
    const args = [];
    const see = stockScope(req.user);
    sql += see.sql;
    args.push(...see.args);
    const kw = String(q.get('keyword') || '').trim();
    if (kw) { sql += ' AND (i.name LIKE ? OR s.asset_no LIKE ? OR s.entry_doc_no LIKE ?)'; args.push(like(kw), like(kw), like(kw)); }
    const wh = q.get('warehouse_id');
    if (wh) { sql += ' AND s.warehouse_id=?'; args.push(wh); }
    const cat = q.get('category_id');
    if (cat) { sql += ' AND i.category_id=?'; args.push(cat); }
    if (q.has('page')) {
      const aggregate = db.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(qty),0) AS qty, COALESCE(SUM(amount),0) AS amount FROM (' + sql + ')').get(...args);
      const page = Math.max(1, Number.parseInt(q.get('page'), 10) || 1);
      const size = Math.max(1, Math.min(100, Number.parseInt(q.get('size'), 10) || 20));
      const rows = db.prepare(sql + ' ORDER BY s.id DESC LIMIT ? OFFSET ?').all(...args, size, (page - 1) * size);
      return ok(res, { rows, total: aggregate.total, totals: { qty: Math.round(aggregate.qty * 100) / 100, amount: Math.round(aggregate.amount * 100) / 100 } });
    }
    sql += ' ORDER BY s.id DESC';
    const rows = db.prepare(sql).all(...args);
    const totals = { qty: 0, amount: 0 };
    rows.forEach((r) => { totals.qty += r.qty; totals.amount += r.amount; });
    totals.qty = Math.round(totals.qty * 100) / 100;
    totals.amount = Math.round(totals.amount * 100) / 100;
    ok(res, { rows, totals });
  });

  /* 预警：超出上限或低于下限 */
  route('GET', '/api/stock/warnings', async (req, res) => {
    const see = stockScope(req.user);
    const rows = db.prepare(`SELECT i.*, COALESCE((SELECT SUM(s.qty) FROM stock s
      JOIN doc ed ON ed.doc_no=s.entry_doc_no AND ed.type='inbound'
      WHERE s.item_id=i.id` + see.sql + `),0) AS total,
      (SELECT COUNT(*) FROM stock s JOIN doc ed ON ed.doc_no=s.entry_doc_no AND ed.type='inbound'
      WHERE s.item_id=i.id` + see.sql + `) AS stock_rows
      FROM item i WHERE i.upper IS NOT NULL OR i.lower IS NOT NULL ORDER BY i.code`).all(...see.args, ...see.args);
    const out = [];
    rows.forEach((i) => {
      let level = null;
      if (i.upper !== null && i.total > i.upper) level = 'upper';
      else if (i.lower !== null && i.total < i.lower) level = 'lower';
      if (level && i.stock_rows > 0) out.push(Object.assign({}, i, { level }));
    });
    ok(res, out);
  });

  /* 近效期 / 已过期：按生产日期 + 保质期天数计算 */
  route('GET', '/api/stock/expiring', async (req, res, p, q) => {
    const within = Math.max(0, Number.parseInt(q.get('withinDays'), 10) || 30);
    const t = today();
    const see = stockScope(req.user);
    const rows = db.prepare(`SELECT s.*, i.code AS item_code, i.name AS item_name, i.category_name, i.spec, i.model, i.unit,
      w.name AS warehouse_name,
      date(s.product_date, '+' || s.shelf_life || ' days') AS expire_date
      FROM stock s
      JOIN doc ed ON ed.doc_no=s.entry_doc_no AND ed.type='inbound'
      LEFT JOIN item i ON i.id=s.item_id
      LEFT JOIN warehouse w ON w.id=s.warehouse_id
      WHERE s.qty>0 AND COALESCE(s.product_date,'')<>'' AND s.shelf_life IS NOT NULL
        AND date(s.product_date, '+' || s.shelf_life || ' days') <= date(?, '+' || ? || ' days')` + see.sql + `
      ORDER BY expire_date, s.id`).all(t, within, ...see.args);
    const out = rows.map(function (r) {
      const expired = r.expire_date < t;
      return Object.assign({}, r, { expired: expired, level: expired ? 'expired' : 'soon' });
    });
    ok(res, out);
  });

  /* 领用/借用选择库存（qty>0） */
  route('GET', '/api/stock/options', async (req, res, p, q) => {
    let sql = 'SELECT s.id AS stock_id, s.qty AS available, s.asset_no, w.name AS warehouse_name, ' +
      'i.id AS item_id, i.code AS item_code, i.name AS item_name, i.spec, i.model, i.unit ' +
      "FROM stock s JOIN doc ed ON ed.doc_no=s.entry_doc_no AND ed.type='inbound' " +
      'LEFT JOIN item i ON i.id=s.item_id LEFT JOIN warehouse w ON w.id=s.warehouse_id WHERE s.qty>0';
    const args = [];
    const see = stockScope(req.user);
    sql += see.sql;
    args.push(...see.args);
    const kw = String(q.get('keyword') || '').trim();
    if (kw) { sql += ' AND (i.name LIKE ? OR i.code LIKE ? OR s.asset_no LIKE ?)'; args.push(like(kw), like(kw), like(kw)); }
    sql += ' ORDER BY i.name, s.id';
    ok(res, db.prepare(sql).all(...args));
  });

  /* 可退还明细：已审核领用/借用 - 已退/退还在途 */
  route('GET', '/api/returnables', async (req, res) => {
    const see = docScope(req.user);
    const rows = db.prepare(`SELECT di.id, di.doc_id, d.doc_no, d.type, d.applicant AS person, d.dept, d.act_time,
      di.item_id, di.item_name, di.unit, di.qty, di.unit_price, di.due_date,
      COALESCE((SELECT SUM(r.qty) FROM doc_item r JOIN doc rd ON rd.id=r.doc_id
        WHERE r.origin_item_id=di.id AND rd.type='return' AND rd.status IN ('pending','approved')),0) AS returned
      FROM doc_item di JOIN doc d ON d.id=di.doc_id
      WHERE d.type IN ('lend','borrow') AND d.status='approved'` + see.sql + ' ORDER BY d.id DESC, di.id').all(...see.args);
    const out = rows.map((r) => Object.assign({}, r, { outstanding: r.qty - r.returned })).filter((r) => r.outstanding > 0);
    ok(res, out);
  });
};
