'use strict';
/* 基础信息管理（二）：仓库信息 / 销售商信息 */
const { db, nextSeq } = require('./db');
const { ok, readBody, httpError, now, pad, like } = require('./util');

module.exports = function register(route) {
  // ============ 仓库信息 ============
  route('GET', '/api/warehouses', async (req, res, p, q) => {
    let sql = 'SELECT * FROM warehouse WHERE 1=1';
    const args = [];
    const kw = String(q.get('keyword') || '').trim();
    if (kw) { sql += ' AND (name LIKE ? OR code LIKE ? OR address LIKE ?)'; args.push(like(kw), like(kw), like(kw)); }
    sql += ' ORDER BY code';
    ok(res, db.prepare(sql).all(...args));
  });

  route('POST', '/api/warehouses', async (req, res) => {
    const b = await readBody(req);
    if (!b.name || !String(b.name).trim()) throw httpError(400, '仓库名称不能为空');
    const code = String(b.code || '').trim() || pad(nextSeq('wh'), 4);
    try {
      const info = db.prepare('INSERT INTO warehouse(code,name,address,manager,phone,created_at) VALUES(?,?,?,?,?,?)')
        .run(code, String(b.name).trim(), b.address || '', b.manager || '', b.phone || '', now());
      ok(res, { id: Number(info.lastInsertRowid) });
    } catch (e) { throw httpError(400, '保存失败：仓库编号可能已存在'); }
  });

  route('PUT', '/api/warehouses/:id', async (req, res, p) => {
    const b = await readBody(req);
    const old = db.prepare('SELECT * FROM warehouse WHERE id=?').get(p.id);
    if (!old) throw httpError(404, '仓库不存在');
    db.prepare('UPDATE warehouse SET name=?, address=?, manager=?, phone=? WHERE id=?')
      .run(String(b.name || old.name).trim(),
        b.address !== undefined ? b.address : old.address,
        b.manager !== undefined ? b.manager : old.manager,
        b.phone !== undefined ? b.phone : old.phone, p.id);
    ok(res, {});
  });

  route('DELETE', '/api/warehouses/:id', async (req, res, p) => {
    if (db.prepare('SELECT 1 FROM stock WHERE warehouse_id=? LIMIT 1').get(p.id) || db.prepare('SELECT 1 FROM doc WHERE warehouse_id=? LIMIT 1').get(p.id)) throw httpError(400, '仓库已有库存或单据记录，无法删除');
    db.prepare('DELETE FROM warehouse WHERE id=?').run(p.id);
    ok(res, {});
  });

  // ============ 销售商信息 ============
  route('GET', '/api/vendors', async (req, res, p, q) => {
    let sql = 'SELECT * FROM vendor WHERE 1=1';
    const args = [];
    const kw = String(q.get('keyword') || '').trim();
    if (kw) { sql += ' AND (name LIKE ? OR code LIKE ? OR contact LIKE ?)'; args.push(like(kw), like(kw), like(kw)); }
    sql += ' ORDER BY code';
    ok(res, db.prepare(sql).all(...args));
  });

  route('POST', '/api/vendors', async (req, res) => {
    const b = await readBody(req);
    if (!b.name || !String(b.name).trim()) throw httpError(400, '销售商名称不能为空');
    const code = String(b.code || '').trim() || pad(nextSeq('vd'), 4);
    try {
      const info = db.prepare('INSERT INTO vendor(code,name,contact,phone,address,created_at) VALUES(?,?,?,?,?,?)')
        .run(code, String(b.name).trim(), b.contact || '', b.phone || '', b.address || '', now());
      ok(res, { id: Number(info.lastInsertRowid) });
    } catch (e) { throw httpError(400, '保存失败：销售商编号可能已存在'); }
  });

  route('PUT', '/api/vendors/:id', async (req, res, p) => {
    const b = await readBody(req);
    const old = db.prepare('SELECT * FROM vendor WHERE id=?').get(p.id);
    if (!old) throw httpError(404, '销售商不存在');
    db.prepare('UPDATE vendor SET name=?, contact=?, phone=?, address=? WHERE id=?')
      .run(String(b.name || old.name).trim(),
        b.contact !== undefined ? b.contact : old.contact,
        b.phone !== undefined ? b.phone : old.phone,
        b.address !== undefined ? b.address : old.address, p.id);
    ok(res, {});
  });

  route('DELETE', '/api/vendors/:id', async (req, res, p) => {
    if (db.prepare("SELECT 1 FROM doc WHERE vendor_id=? AND status<>'voided' LIMIT 1").get(p.id)) {
      throw httpError(400, '销售商已被未作废单据引用，无法删除');
    }
    db.prepare('DELETE FROM vendor WHERE id=?').run(p.id);
    ok(res, {});
  });
};
