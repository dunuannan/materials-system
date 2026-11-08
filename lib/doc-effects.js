'use strict';
const { db, genAssetNo } = require('./db');
const { httpError, now } = require('./util');
const scope = require('./scope');

function itemsOf(id) { return db.prepare('SELECT * FROM doc_item WHERE doc_id=? ORDER BY id').all(id); }
function movement(di, stockId, kind, qty, origin) {
  db.prepare('INSERT INTO stock_movement(doc_item_id,stock_id,origin_item_id,kind,qty,created_at) VALUES(?,?,?,?,?,?)')
    .run(di.id, stockId, origin || null, kind, qty, now());
}
function applyInbound(doc) {
  const ins = db.prepare('INSERT INTO stock(entry_doc_no,warehouse_id,item_id,asset_no,qty,unit_price,amount,product_date,shelf_life,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)');
  for (const di of itemsOf(doc.id)) {
    if (!di.item_id || !db.prepare('SELECT id FROM item WHERE id=?').get(di.item_id)) throw httpError(400, '入库明细的物品不存在');
    const row = ins.run(doc.doc_no, doc.warehouse_id, di.item_id, genAssetNo(), di.qty, di.unit_price, di.amount, di.product_date, di.shelf_life, now());
    movement(di, Number(row.lastInsertRowid), 'inbound', di.qty);
  }
}
function applyLendBorrow(doc) {
  const dec = db.prepare('UPDATE stock SET qty=qty-?, amount=ROUND((qty-?)*unit_price,2) WHERE id=? AND qty>=?');
  for (const di of itemsOf(doc.id)) {
    if (!di.item_id) throw httpError(400, '明细缺少物品信息');
    let remain = di.qty;
    const creator = scope.actorOf(doc.created_by);
    let rows;
    if (di.stock_id) {
      if (!creator || !scope.canSeeStock(creator, di.stock_id)) throw httpError(400, '所选库存不在单据提交人的查看范围内');
      rows = db.prepare('SELECT * FROM stock WHERE id=? AND item_id=? AND qty>0').all(di.stock_id, di.item_id);
    } else {
      rows = db.prepare(`SELECT s.*, ed.created_by, ed.created_by_dept FROM stock s
        JOIN doc ed ON ed.doc_no=s.entry_doc_no AND ed.type='inbound'
        WHERE s.item_id=? AND s.qty>0 ORDER BY s.id`).all(di.item_id)
        .filter(function (row) { return creator && scope.canSeeDoc(creator, row); });
    }
    for (const row of rows) {
      if (remain <= 1e-9) break;
      const take = Math.min(remain, row.qty);
      if (dec.run(take, take, row.id, take).changes !== 1) throw httpError(400, '库存已变化，请重新提交');
      movement(di, row.id, 'outbound', take);
      remain -= take;
    }
    if (remain > 1e-9) throw httpError(400, '库存不足：' + (di.item_name || '物品'));
  }
}
// 按来源汇总本单数量，并计入其他待审和已审核退还单。
function validateReturn(doc) {
  const groups = db.prepare('SELECT origin_item_id, item_id, SUM(qty) AS qty FROM doc_item WHERE doc_id=? GROUP BY origin_item_id,item_id').all(doc.id);
  for (const g of groups) {
    const source = db.prepare("SELECT di.* FROM doc_item di JOIN doc d ON d.id=di.doc_id WHERE di.id=? AND d.type IN ('lend','borrow') AND d.status='approved'").get(g.origin_item_id);
    if (!source || !g.item_id || source.item_id !== g.item_id) throw httpError(400, '退还来源无效或物品不匹配');
    const creator = scope.actorOf(doc.created_by);
    if (!creator || !scope.canSeeOrigin(creator, g.origin_item_id)) throw httpError(400, '退还来源不在单据提交人的查看范围内');
    const reserved = db.prepare("SELECT COALESCE(SUM(r.qty),0) AS qty FROM doc_item r JOIN doc d ON d.id=r.doc_id WHERE r.origin_item_id=? AND d.type='return' AND d.status IN ('pending','approved') AND d.id<>?").get(source.id, doc.id).qty;
    const own = db.prepare('SELECT COALESCE(SUM(qty),0) AS qty FROM doc_item WHERE doc_id=? AND origin_item_id=?').get(doc.id, source.id).qty;
    if (own + reserved > source.qty + 1e-9) throw httpError(400, '退还数量超过可退数量');
  }
}
/* 提交前也检查批次流水，避免无批次的历史单进入待审。 */
function validateReturnBatches(doc) {
  validateReturn(doc);
  for (const di of itemsOf(doc.id)) {
    let remain = di.qty;
    const allocations = db.prepare("SELECT stock_id, SUM(qty) AS qty FROM stock_movement WHERE doc_item_id=? AND kind='outbound' GROUP BY stock_id ORDER BY MIN(id)").all(di.origin_item_id);
    if (!allocations.length) throw httpError(400, '历史来源单缺少库存批次记录，请先进行库存核对');
    for (const row of allocations) {
      const returned = db.prepare("SELECT COALESCE(SUM(qty),0) AS qty FROM stock_movement WHERE origin_item_id=? AND stock_id=? AND kind='return'").get(di.origin_item_id, row.stock_id).qty;
      remain -= Math.min(remain, Math.max(0, row.qty - returned));
    }
    if (remain > 1e-9) throw httpError(400, '退还数量超过可追溯的库存批次数量');
  }
}
function applyReturn(doc) {
  validateReturnBatches(doc);
  const add = db.prepare('UPDATE stock SET qty=qty+?, amount=ROUND((qty+?)*unit_price,2) WHERE id=?');
  for (const di of itemsOf(doc.id)) {
    let remain = di.qty;
    const allocations = db.prepare("SELECT stock_id, SUM(qty) AS qty FROM stock_movement WHERE doc_item_id=? AND kind='outbound' GROUP BY stock_id ORDER BY MIN(id)").all(di.origin_item_id);
    for (const row of allocations) {
      const returned = db.prepare("SELECT COALESCE(SUM(qty),0) AS qty FROM stock_movement WHERE origin_item_id=? AND stock_id=? AND kind='return'").get(di.origin_item_id, row.stock_id).qty;
      const take = Math.min(remain, Math.max(0, row.qty - returned));
      if (take > 0) {
        if (add.run(take, take, row.stock_id).changes !== 1) throw httpError(400, '退还对应的库存批次不存在');
        movement(di, row.stock_id, 'return', take, di.origin_item_id);
        remain -= take;
      }
    }
    if (remain > 1e-9) throw httpError(400, '退还数量超过可追溯的库存批次数量');
  }
}
module.exports = { applyInbound, applyLendBorrow, applyReturn, validateReturn, validateReturnBatches };
