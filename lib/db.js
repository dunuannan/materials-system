'use strict';
/* SQLite 数据库初始化（node:sqlite 内置模块） */
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.MATERIALS_DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

/* 数据目录写锁：正式部署只允许一个写入进程；崩溃留下的锁文件会在 PID 已不存在时回收。 */
(function acquireWriteLock() {
  if (process.env.MATERIALS_SKIP_WRITE_LOCK === '1') return;
  const lockPath = path.join(DATA_DIR, 'materials.write.lock');
  function stale() {
    try {
      const pid = Number(String(fs.readFileSync(lockPath, 'utf8') || '').trim());
      if (!Number.isFinite(pid) || pid <= 0) return true;
      try { process.kill(pid, 0); return false; }
      catch (e) { return e && e.code === 'ESRCH'; }
    } catch (e) { return true; }
  }
  for (let i = 0; i < 2; i++) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      fs.writeFileSync(fd, String(process.pid));
      fs.closeSync(fd);
      const release = function () { try { fs.unlinkSync(lockPath); } catch (e) { /* ignore */ } };
      process.on('exit', release);
      ['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(function (sig) {
        try {
          process.on(sig, function () { release(); process.exit(sig === 'SIGINT' ? 130 : 143); });
        } catch (e) { /* 平台可能不支持该信号 */ }
      });
      return;
    } catch (e) {
      if (!e || e.code !== 'EEXIST') throw e;
      if (stale()) { try { fs.unlinkSync(lockPath); } catch (err) { /* ignore */ } continue; }
      throw new Error('另一个材料管理系统进程已在使用该数据目录，请只保留一个写入进程');
    }
  }
  throw new Error('无法获取数据目录写锁');
})();

const db = new DatabaseSync(path.join(DATA_DIR, 'materials.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 3000;');

db.exec(`
CREATE TABLE IF NOT EXISTS category(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS item(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  category_id INTEGER,
  category_name TEXT,
  name TEXT NOT NULL,
  spec TEXT, model TEXT, unit TEXT,
  price REAL DEFAULT 0,
  upper REAL, lower REAL,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS warehouse(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  address TEXT, manager TEXT, phone TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS vendor(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  contact TEXT, phone TEXT, address TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS doc(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_no TEXT UNIQUE NOT NULL,
  type TEXT NOT NULL,            -- purchase/inbound/lend/borrow/return
  status TEXT NOT NULL,          -- draft/pending/approved/rejected/voided
  applicant TEXT, dept TEXT, contact TEXT, doc_date TEXT,
  warehouse_id INTEGER,
  act_time TEXT, due_date TEXT,
  remark TEXT,
  total_qty REAL DEFAULT 0, total_amount REAL DEFAULT 0,
  source_doc_no TEXT,
  vendor_id INTEGER,
  created_by INTEGER, created_by_dept INTEGER,
  created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS doc_item(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id INTEGER NOT NULL,
  item_id INTEGER, item_code TEXT, item_name TEXT, category_name TEXT,
  spec TEXT, model TEXT, unit TEXT,
  unit_price REAL DEFAULT 0, qty REAL DEFAULT 1, amount REAL DEFAULT 0,
  product_date TEXT, shelf_life INTEGER,
  origin_item_id INTEGER, origin_doc_no TEXT,
  due_date TEXT
);
CREATE TABLE IF NOT EXISTS stock(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_doc_no TEXT, warehouse_id INTEGER, item_id INTEGER, asset_no TEXT,
  qty REAL DEFAULT 0, unit_price REAL DEFAULT 0, amount REAL DEFAULT 0,
  product_date TEXT, shelf_life INTEGER, created_at TEXT
);
CREATE TABLE IF NOT EXISTS app_seq(name TEXT PRIMARY KEY, val INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS app_user(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,          -- scrypt: salt:hash
  display_name TEXT, dept TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS app_session(
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT, expires_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_doc_item_doc ON doc_item(doc_id);
CREATE INDEX IF NOT EXISTS idx_stock_item ON stock(item_id);
CREATE INDEX IF NOT EXISTS idx_doc_type_status ON doc(type,status,id);
CREATE INDEX IF NOT EXISTS idx_doc_item_origin ON doc_item(origin_item_id);
CREATE TABLE IF NOT EXISTS stock_movement(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_item_id INTEGER NOT NULL, stock_id INTEGER NOT NULL,
  origin_item_id INTEGER, kind TEXT NOT NULL, qty REAL NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_movement_origin ON stock_movement(origin_item_id, stock_id);
CREATE TABLE IF NOT EXISTS audit_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, doc_id INTEGER,
  action TEXT NOT NULL, detail TEXT, created_at TEXT NOT NULL
);
`);

/* 轻量迁移：老库自动补列/补表 */
(function migrate() {
  const diCols = db.prepare('PRAGMA table_info(doc_item)').all().map(function (c) { return c.name; });
  if (diCols.indexOf('due_date') < 0) db.exec('ALTER TABLE doc_item ADD COLUMN due_date TEXT');
  if (diCols.indexOf('stock_id') < 0) db.exec('ALTER TABLE doc_item ADD COLUMN stock_id INTEGER');
  const docCols = db.prepare('PRAGMA table_info(doc)').all().map(function (c) { return c.name; });
  if (docCols.indexOf('created_by') < 0) db.exec('ALTER TABLE doc ADD COLUMN created_by INTEGER');
  if (docCols.indexOf('created_by_dept') < 0) db.exec('ALTER TABLE doc ADD COLUMN created_by_dept INTEGER');
  db.exec(`CREATE TABLE IF NOT EXISTS department(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT
  )`);
  const sessCols = db.prepare('PRAGMA table_info(app_session)').all().map(function (c) { return c.name; });
  if (sessCols.indexOf('last_seen_at') < 0) db.exec('ALTER TABLE app_session ADD COLUMN last_seen_at TEXT');
  db.prepare("DELETE FROM app_session WHERE last_seen_at IS NULL OR last_seen_at=''").run();
  const userCols = db.prepare('PRAGMA table_info(app_user)').all().map(function (c) { return c.name; });
  if (userCols.indexOf('dept_id') < 0) db.exec('ALTER TABLE app_user ADD COLUMN dept_id INTEGER');
  const depCols = db.prepare('PRAGMA table_info(department)').all().map(function (c) { return c.name; });
  if (depCols.indexOf('parent_id') < 0) db.exec('ALTER TABLE department ADD COLUMN parent_id INTEGER');
  if (depCols.indexOf('category') < 0) db.exec("ALTER TABLE department ADD COLUMN category TEXT DEFAULT 'use'");
  if (docCols.indexOf('use_dept_id') < 0) db.exec('ALTER TABLE doc ADD COLUMN use_dept_id INTEGER');
  if (docCols.indexOf('vendor_id') < 0) db.exec('ALTER TABLE doc ADD COLUMN vendor_id INTEGER');
  db.prepare('SELECT id, code FROM department').all().forEach(function (r) {
    if (/^0\d{3}$/.test(r.code)) {
      const next = r.code.slice(1);
      if (!db.prepare('SELECT id FROM department WHERE code=? AND id<>?').get(next, r.id)) {
        db.prepare('UPDATE department SET code=? WHERE id=?').run(next, r.id);
      }
    }
  });
  db.prepare("UPDATE department SET category='manage' WHERE category IS NULL AND name='资产处'").run();
  db.prepare("UPDATE department SET category='use' WHERE category IS NULL").run();
  /* 入库单号前缀由 KR 改为 RK，并接上原来的流水，避免新单号与已有单号重复。 */
  db.prepare("UPDATE doc SET doc_no='RK' || substr(doc_no, 3) WHERE type='inbound' AND doc_no LIKE 'KR%'").run();
  db.prepare("UPDATE stock SET entry_doc_no='RK' || substr(entry_doc_no, 3) WHERE entry_doc_no LIKE 'KR%'").run();
  db.prepare("UPDATE doc_item SET origin_doc_no='RK' || substr(origin_doc_no, 3) WHERE origin_doc_no LIKE 'KR%'").run();
  /* 已提取的入库明细记下采购单号，一张入库单才能按明细区分多张采购单。 */
  db.prepare(`UPDATE doc_item SET origin_doc_no=(SELECT source_doc_no FROM doc WHERE doc.id=doc_item.doc_id)
    WHERE COALESCE(origin_doc_no,'')=''
    AND EXISTS(SELECT 1 FROM doc WHERE doc.id=doc_item.doc_id AND doc.type='inbound' AND COALESCE(doc.source_doc_no,'')<>'')`).run();
  /* 只打开过新建页、没有明细也没有再保存的空草稿，不留在列表里。 */
  db.prepare(`DELETE FROM doc WHERE status='draft' AND COALESCE(remark,'')='' AND COALESCE(contact,'')=''
    AND updated_at=created_at AND NOT EXISTS(SELECT 1 FROM doc_item WHERE doc_id=doc.id)`).run();
  /* 明细已删光的入库单不再占用采购单，否则无法再次提取。 */
  db.prepare("UPDATE doc SET source_doc_no=NULL WHERE type='inbound' AND COALESCE(source_doc_no,'')<>'' AND NOT EXISTS(SELECT 1 FROM doc_item WHERE doc_id=doc.id)").run();
  db.prepare("SELECT name, val FROM app_seq WHERE name LIKE 'docno_KR_%'").all().forEach(function (row) {
    const name = row.name.replace('docno_KR_', 'docno_RK_');
    const exist = db.prepare('SELECT val FROM app_seq WHERE name=?').get(name);
    if (!exist) db.prepare('UPDATE app_seq SET name=? WHERE name=?').run(name, row.name);
    else {
      db.prepare('UPDATE app_seq SET val=? WHERE name=?').run(Math.max(exist.val, row.val), name);
      db.prepare('DELETE FROM app_seq WHERE name=?').run(row.name);
    }
  });
})();

function nextSeq(name) {
  const row = db.prepare('SELECT val FROM app_seq WHERE name=?').get(name);
  const v = (row ? row.val : 0) + 1;
  if (row) db.prepare('UPDATE app_seq SET val=? WHERE name=?').run(v, name);
  else db.prepare('INSERT INTO app_seq(name,val) VALUES(?,?)').run(name, v);
  return v;
}

/* 单据编号：前缀 + 年份 + 4位流水，如 CG20260001 */
function genDocNo(prefix) {
  const y = String(new Date().getFullYear());
  return prefix + y + String(nextSeq('docno_' + prefix + '_' + y)).padStart(4, '0');
}

/* 资产编号：ZC + yyyymmdd + 3位流水 */
function genAssetNo() {
  const d = new Date();
  const ymd = '' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  return 'ZC' + ymd + String(nextSeq('asset_' + ymd)).padStart(3, '0');
}

module.exports = { db, nextSeq, genDocNo, genAssetNo };
