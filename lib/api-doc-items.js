'use strict';
/* 单据明细：添加 / 修改 / 删除（自动重算合计 + 归属校验） */
const { db } = require('./db');
const { ok, readBody, httpError, numOr0 } = require('./util');
const { EDITABLE, recalc, syncInboundSource } = require('./doc-common');
const auth = require('./auth');
const scope = require('./scope');

function getItem(id) { return db.prepare('SELECT * FROM item WHERE id=?').get(id); }

module.exports = function register(route) {
  route('POST', '/api/docs/:id/items', async (req, res, p) => {
    const b = await readBody(req);
    const doc = db.prepare('SELECT * FROM doc WHERE id=?').get(p.id);
    if (!doc) throw httpError(404, '单据不存在');
    auth.requireDocOwner(req.user, doc);
    if (!EDITABLE.includes(doc.status)) throw httpError(400, '单据已提交，只有撤回或退回后才能修改明细');
    const qty = numOr0(b.qty);
    if (qty <= 0) throw httpError(400, '数量必须大于 0');
    const item = b.item_id ? getItem(b.item_id) : null;
    const price = (b.unit_price !== undefined && b.unit_price !== '') ? numOr0(b.unit_price) : (item ? item.price : 0);
    if (!item) throw httpError(400, '请选择有效物品');
    if (price < 0) throw httpError(400, '单价不能为负数');
    if (b.stock_id && !db.prepare('SELECT id FROM stock WHERE id=? AND item_id=?').get(b.stock_id, item.id)) throw httpError(400, '所选库存与物品不匹配');
    if (b.stock_id && !scope.canSeeStock(req.user, b.stock_id)) throw httpError(403, '所选库存不在你的查看范围内');
    if (b.origin_item_id && !scope.canSeeOrigin(req.user, b.origin_item_id)) throw httpError(400, '退还来源无效或不在你的查看范围内');
    const info = db.prepare('INSERT INTO doc_item(doc_id,item_id,item_code,item_name,category_name,spec,model,unit,unit_price,qty,amount,product_date,shelf_life,origin_item_id,origin_doc_no,stock_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(p.id, item ? item.id : null, item ? item.code : '', item ? item.name : (b.item_name || ''),
        item ? item.category_name : '', item ? item.spec : '', item ? item.model : '', item ? item.unit : '',
        price, qty, Math.round(price * qty * 100) / 100,
        b.product_date !== undefined ? (b.product_date || '') : '',
        (b.shelf_life !== undefined && b.shelf_life !== '') ? numOr0(b.shelf_life) : null,
        b.origin_item_id || null, b.origin_doc_no || '', b.stock_id || null);
    recalc(p.id);
    ok(res, { id: Number(info.lastInsertRowid) });
  });

  route('PUT', '/api/doc-items/:id', async (req, res, p) => {
    const b = await readBody(req);
    const di = db.prepare('SELECT di.*, d.status AS doc_status, d.created_by AS doc_created_by FROM doc_item di JOIN doc d ON d.id=di.doc_id WHERE di.id=?').get(p.id);
    if (!di) throw httpError(404, '明细不存在');
    auth.requireDocOwner(req.user, { created_by: di.doc_created_by });
    if (!EDITABLE.includes(di.doc_status)) throw httpError(400, '单据已提交，只有撤回或退回后才能修改明细');
    const qty = b.qty !== undefined ? numOr0(b.qty) : di.qty;
    if (qty <= 0) throw httpError(400, '数量必须大于 0');
    const price = (b.unit_price !== undefined && b.unit_price !== '') ? numOr0(b.unit_price) : di.unit_price;
    if (price < 0) throw httpError(400, '单价不能为负数');
    db.prepare('UPDATE doc_item SET qty=?, unit_price=?, amount=?, product_date=?, shelf_life=? WHERE id=?')
      .run(qty, price, Math.round(price * qty * 100) / 100,
        b.product_date !== undefined ? (b.product_date || '') : di.product_date,
        b.shelf_life !== undefined ? ((b.shelf_life === '' || b.shelf_life === null) ? null : numOr0(b.shelf_life)) : di.shelf_life,
        p.id);
    recalc(di.doc_id);
    ok(res, {});
  });

  route('DELETE', '/api/doc-items/:id', async (req, res, p) => {
    const di = db.prepare('SELECT di.*, d.status AS doc_status, d.created_by AS doc_created_by FROM doc_item di JOIN doc d ON d.id=di.doc_id WHERE di.id=?').get(p.id);
    if (!di) throw httpError(404, '明细不存在');
    auth.requireDocOwner(req.user, { created_by: di.doc_created_by });
    if (!EDITABLE.includes(di.doc_status)) throw httpError(400, '单据已提交，只有撤回或退回后才能删除明细');
    db.prepare('DELETE FROM doc_item WHERE id=?').run(p.id);
    recalc(di.doc_id);
    syncInboundSource(di.doc_id);
    ok(res, {});
  });
};
