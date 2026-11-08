'use strict';
/* 单据模块共用：类型前缀 / 可编辑状态 / 读取 / 重算合计 */
const { db } = require('./db');
const { now } = require('./util');

const TYPE_PREFIX = { purchase: 'CG', inbound: 'RK', lend: 'LY', borrow: 'JY', 'return': 'TH' };
/* 仅这些状态允许编辑单据/明细 */
const EDITABLE = ['draft', 'rejected'];

function getDoc(id) { return db.prepare('SELECT * FROM doc WHERE id=?').get(id); }

/* 根据明细重算单据数量与金额合计 */
function recalc(docId) {
  db.prepare('UPDATE doc SET total_qty=(SELECT COALESCE(SUM(qty),0) FROM doc_item WHERE doc_id=?), ' +
    'total_amount=(SELECT COALESCE(SUM(amount),0) FROM doc_item WHERE doc_id=?), updated_at=? WHERE id=?')
    .run(docId, docId, now(), docId);
}

/* 来源采购单以明细为准：删掉某一张采购单的明细后，这张采购单可以再次提取。 */
function syncInboundSource(docId) {
  const row = db.prepare("SELECT origin_doc_no FROM doc_item WHERE doc_id=? AND COALESCE(origin_doc_no,'')<>'' ORDER BY id LIMIT 1").get(docId);
  db.prepare("UPDATE doc SET source_doc_no=?, updated_at=? WHERE id=? AND type='inbound'").run(row ? row.origin_doc_no : null, now(), docId);
}

module.exports = { TYPE_PREFIX, EDITABLE, getDoc, recalc, syncInboundSource };
