'use strict';
/* 基础信息管理（一）：基础分类 / 物品信息 */
const { db, nextSeq } = require('./db');
const { ok, readBody, httpError, now, pad, numOrNull, numOr0, like } = require('./util');

module.exports = function register(route) {
  // ============ 基础分类 ============
  route('GET', '/api/categories', async (req, res) => {
    ok(res, db.prepare('SELECT * FROM category ORDER BY code').all());
  });

  route('POST', '/api/categories', async (req, res) => {
    const b = await readBody(req);
    if (!b.name || !String(b.name).trim()) throw httpError(400, '分类名称不能为空');
    const code = String(b.code || '').trim() || pad(nextSeq('cat'), 4);
    try {
      const info = db.prepare('INSERT INTO category(code,name,created_at) VALUES(?,?,?)').run(code, String(b.name).trim(), now());
      ok(res, { id: Number(info.lastInsertRowid) });
    } catch (e) { throw httpError(400, '保存失败：分类代码可能已存在'); }
  });

  route('PUT', '/api/categories/:id', async (req, res, p) => {
    const b = await readBody(req);
    if (!b.name || !String(b.name).trim()) throw httpError(400, '分类名称不能为空');
    db.prepare('UPDATE category SET name=? WHERE id=?').run(String(b.name).trim(), p.id);
    const cat = db.prepare('SELECT * FROM category WHERE id=?').get(p.id);
    if (cat) db.prepare('UPDATE item SET category_name=? WHERE category_id=?').run(cat.name, p.id);
    ok(res, {});
  });

  route('DELETE', '/api/categories/:id', async (req, res, p) => {
    const used = db.prepare('SELECT COUNT(*) AS c FROM item WHERE category_id=?').get(p.id).c;
    if (used > 0) throw httpError(400, '该分类下存在物品信息，无法删除');
    db.prepare('DELETE FROM category WHERE id=?').run(p.id);
    ok(res, {});
  });

  // ============ 物品信息 ============
  route('GET', '/api/items', async (req, res, p, q) => {
    let sql = 'SELECT * FROM item WHERE 1=1';
    const args = [];
    const kw = String(q.get('keyword') || '').trim();
    if (kw) { sql += ' AND (name LIKE ? OR code LIKE ? OR spec LIKE ?)'; args.push(like(kw), like(kw), like(kw)); }
    const cat = q.get('category_id');
    if (cat) { sql += ' AND category_id=?'; args.push(cat); }
    sql += ' ORDER BY code';
    ok(res, db.prepare(sql).all(...args));
  });

  route('POST', '/api/items', async (req, res) => {
    const b = await readBody(req);
    if (!b.name || !String(b.name).trim()) throw httpError(400, '物品名称不能为空');
    const code = String(b.code || '').trim() || pad(nextSeq('item'), 3);
    const cat = b.category_id ? db.prepare('SELECT * FROM category WHERE id=?').get(b.category_id) : null;
    try {
      const info = db.prepare('INSERT INTO item(code,category_id,category_name,name,spec,model,unit,price,upper,lower,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .run(code, cat ? cat.id : null, cat ? cat.name : '', String(b.name).trim(),
          b.spec || '', b.model || '', b.unit || '', numOr0(b.price), numOrNull(b.upper), numOrNull(b.lower), now());
      ok(res, { id: Number(info.lastInsertRowid) });
    } catch (e) { throw httpError(400, '保存失败：物品编号可能已存在'); }
  });

  route('PUT', '/api/items/:id', async (req, res, p) => {
    const b = await readBody(req);
    const old = db.prepare('SELECT * FROM item WHERE id=?').get(p.id);
    if (!old) throw httpError(404, '物品不存在');
    const cat = b.category_id ? db.prepare('SELECT * FROM category WHERE id=?').get(b.category_id) : null;
    db.prepare('UPDATE item SET category_id=?, category_name=?, name=?, spec=?, model=?, unit=?, price=?, upper=?, lower=? WHERE id=?')
      .run(cat ? cat.id : null, cat ? cat.name : '',
        String(b.name || old.name).trim(), b.spec || '', b.model || '', b.unit || '',
        numOr0(b.price !== undefined ? b.price : old.price),
        b.upper !== undefined ? numOrNull(b.upper) : old.upper,
        b.lower !== undefined ? numOrNull(b.lower) : old.lower,
        p.id);
    ok(res, {});
  });

  route('DELETE', '/api/items/:id', async (req, res, p) => {
    if (db.prepare('SELECT 1 FROM stock WHERE item_id=? LIMIT 1').get(p.id) || db.prepare('SELECT 1 FROM doc_item WHERE item_id=? LIMIT 1').get(p.id)) throw httpError(400, '物品已有库存或单据记录，无法删除');
    db.prepare('DELETE FROM item WHERE id=?').run(p.id);
    ok(res, {});
  });
};
