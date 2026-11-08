'use strict';
// Read-only by default. Review and back up before explicitly applying corrections.
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const file = path.join(process.env.MATERIALS_DATA_DIR || path.join(__dirname, '..', 'data'), 'materials.db');
const apply = process.argv.includes('--apply');
const db = new DatabaseSync(file, { readOnly: !apply });
try {
  const rows = db.prepare('SELECT id, asset_no, qty, unit_price, amount, ROUND(qty*unit_price,2) AS expected FROM stock WHERE ABS(amount-ROUND(qty*unit_price,2))>0.001').all();
  console.log(JSON.stringify(rows, null, 2));
  console.log('金额不一致的库存行：' + rows.length);
  if (apply && rows.length) {
    db.exec('BEGIN IMMEDIATE');
    try { db.exec('UPDATE stock SET amount=ROUND(qty*unit_price,2) WHERE ABS(amount-ROUND(qty*unit_price,2))>0.001'); db.exec('COMMIT'); }
    catch (e) { db.exec('ROLLBACK'); throw e; }
    console.log('已按当前数量与单价修正金额。');
  } else if (!apply) console.log('仅检查，未修改数据；确认并备份后可加 --apply 修正。');
} finally { db.close(); }
