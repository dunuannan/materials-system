'use strict';
/* 首次运行时写入演示数据（与说明书截图场景一致） */
const { db, genDocNo, genAssetNo } = require('./db');
const { now, today } = require('./util');
const auth = require('./auth');

function seedIfEmpty() {
  const c = db.prepare('SELECT COUNT(*) AS c FROM category').get().c;
  if (c > 0) return;

  const ts = now();
  const insCat = db.prepare('INSERT INTO category(code,name,created_at) VALUES(?,?,?)');
  [['0001', '防护用品'], ['0002', '维修用品'], ['0003', '办公耗材']].forEach(([code, name]) => insCat.run(code, name, ts));
  db.prepare('INSERT OR REPLACE INTO app_seq(name,val) VALUES(?,?)').run('cat', 3);

  const catId = (name) => db.prepare('SELECT id FROM category WHERE name=?').get(name).id;
  const insItem = db.prepare('INSERT INTO item(code,category_id,category_name,name,spec,model,unit,price,upper,lower,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
  const items = [
    ['001', '办公耗材', 'A4打印纸', '70g/500张', 'A4', '包', 120, 100, 10],
    ['002', '办公耗材', '打印机墨盒', 'HP-88A', '88A', '个', 85, 50, 5],
    ['003', '办公耗材', '签字笔', '0.5mm 黑色', 'GP1008', '支', 2.5, 200, 50],
    ['004', '防护用品', '安全帽', 'ABS 材质', 'V-Type', '顶', 35, 60, 10],
    ['005', '防护用品', '劳保手套', '棉纱', '均码', '副', 8.5, 200, 20],
    ['006', '维修用品', '数字万用表', 'CAT III', 'UT61E', '台', 260, 10, 2],
    ['007', '维修用品', '螺丝刀套装', '32件', 'SDY-32', '套', 68, 20, 5]
  ];
  items.forEach(([code, cat, name, spec, model, unit, price, up, low]) =>
    insItem.run(code, catId(cat), cat, name, spec, model, unit, price, up, low, ts));
  db.prepare('INSERT OR REPLACE INTO app_seq(name,val) VALUES(?,?)').run('item', 7);

  const insWh = db.prepare('INSERT INTO warehouse(code,name,address,manager,phone,created_at) VALUES(?,?,?,?,?,?)');
  insWh.run('0001', '资产处仓库', '行政楼 1 层', '肖昕', '13800000001', ts);
  insWh.run('0002', '后勤仓库', '后勤楼 2 层', '管理员', '13800000002', ts);
  db.prepare('INSERT OR REPLACE INTO app_seq(name,val) VALUES(?,?)').run('wh', 2);

  const insVd = db.prepare('INSERT INTO vendor(code,name,contact,phone,address,created_at) VALUES(?,?,?,?,?,?)');
  insVd.run('0001', '曲飞科技公司', '王经理', '13900000001', '高新区科技大道 88 号', ts);
  db.prepare('INSERT OR REPLACE INTO app_seq(name,val) VALUES(?,?)').run('vd', 1);

  // 演示单据：已审核采购单 + 已审核入库单（生成库存台账）
  const cgNo = genDocNo('CG');
  const cg = db.prepare('INSERT INTO doc(doc_no,type,status,applicant,dept,contact,doc_date,remark,total_qty,total_amount,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(cgNo, 'purchase', 'approved', '肖昕', '资产处', '13800000001', today(), '演示数据', 70, 6700, ts, ts);
  const cgId = Number(cg.lastInsertRowid);

  const insDi = db.prepare('INSERT INTO doc_item(doc_id,item_id,item_code,item_name,category_name,spec,model,unit,unit_price,qty,amount,product_date,shelf_life) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const item = (code) => db.prepare('SELECT * FROM item WHERE code=?').get(code);
  const paper = item('001');
  const helmet = item('004');
  insDi.run(cgId, paper.id, paper.code, paper.name, paper.category_name, paper.spec, paper.model, paper.unit, 120, 50, 6000, '', 180);
  insDi.run(cgId, helmet.id, helmet.code, helmet.name, helmet.category_name, helmet.spec, helmet.model, helmet.unit, 35, 20, 700, null);

  const rkNo = genDocNo('RK');
  const wh = db.prepare("SELECT * FROM warehouse WHERE code='0001'").get();
  const rk = db.prepare('INSERT INTO doc(doc_no,type,status,applicant,dept,contact,doc_date,warehouse_id,source_doc_no,remark,total_qty,total_amount,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(rkNo, 'inbound', 'approved', '肖昕', '资产处', '13800000001', today(), wh.id, cgNo, '演示数据', 70, 6700, ts, ts);
  const rkId = Number(rk.lastInsertRowid);
  insDi.run(rkId, paper.id, paper.code, paper.name, paper.category_name, paper.spec, paper.model, paper.unit, 120, 50, 6000, '', 180);
  insDi.run(rkId, helmet.id, helmet.code, helmet.name, helmet.category_name, helmet.spec, helmet.model, helmet.unit, 35, 20, 700, null);
  db.prepare('UPDATE doc_item SET origin_doc_no=? WHERE doc_id=?').run(cgNo, rkId);

  const insStock = db.prepare('INSERT INTO stock(entry_doc_no,warehouse_id,item_id,asset_no,qty,unit_price,amount,product_date,shelf_life,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)');
  insStock.run(rkNo, wh.id, paper.id, genAssetNo(), 50, 120, 6000, today(), 180, ts);
  insStock.run(rkNo, wh.id, helmet.id, genAssetNo(), 20, 35, 700, today(), null, ts);

  console.log('[seed] 已写入演示基础数据与单据（采购单 ' + cgNo + ' / 入库单 ' + rkNo + '）');
}

/* 演示部门（独立种子） */
function seedDepartmentsIfEmpty() {
  const c = db.prepare('SELECT COUNT(*) AS c FROM department').get().c;
  if (c > 0) return;
  const ins = db.prepare('INSERT INTO department(code,name,parent_id,category,enabled,created_at) VALUES(?,?,?,?,1,?)');
  const root = ins.run('001', '资产处', null, 'manage', ts0());
  ins.run('002', '教务处', null, 'use', ts0());
  ins.run('003', '后勤处', null, 'use', ts0());
  ins.run('001001', '办公室', Number(root.lastInsertRowid), 'use', ts0());
  db.prepare("INSERT OR REPLACE INTO app_seq(name,val) VALUES('dep',3)").run();
  console.log('[seed] 已创建演示部门：资产处 / 教务处 / 后勤处');
}
function deptIdByName(name) {
  const r = db.prepare('SELECT id FROM department WHERE name=?').get(name);
  return r ? r.id : null;
}

/* 演示账号（独立于基础数据种子，老库也能补建） */
function seedUsersIfEmpty() {
  const c = db.prepare('SELECT COUNT(*) AS c FROM app_user').get().c;
  if (c > 0) return;
  const ins = db.prepare('INSERT INTO app_user(username,password,display_name,dept,dept_id,role,enabled,created_at) VALUES(?,?,?,?,?,?,1,?)');
  const mk = function (u, pw, name, dept, role) {
    return Number(ins.run(u, auth.hashPassword(pw), name, dept, deptIdByName(dept), role, ts0()).lastInsertRowid);
  };
  const adminId = mk('admin', 'tjmc123456', '肖昕', '资产处', 'admin');
  mk('manager', 'tjmc123456', '李管理', '资产处', 'manager');
  mk('zhangsan', 'tjmc123456', '张三', '教务处', 'user');
  mk('viewer', 'tjmc123456', '访客', '-', 'viewer');
  // 归属历史单据到管理员
  db.prepare('UPDATE doc SET created_by=? WHERE created_by IS NULL').run(adminId);
  console.log('[seed] 已创建演示账号：admin / manager / zhangsan / viewer（密码均为 tjmc123456）');
}

/* 老库/增量修复（幂等）：确保演示部门存在、演示账号归属部门、补建教务处管理员、对齐代码流水 */
function seedDeptExtras() {
  const ensureDept = function (code, name, category) {
    let d = db.prepare('SELECT * FROM department WHERE name=?').get(name);
    if (!d) {
      try {
        const info = db.prepare('INSERT INTO department(code,name,parent_id,category,enabled,created_at) VALUES(?,?,NULL,?,1,?)').run(code, name, category, ts0());
        d = { id: Number(info.lastInsertRowid) };
      } catch (e) {
        d = db.prepare('SELECT * FROM department WHERE name=?').get(name);
      }
    }
    return d.id;
  };
  const zcc = ensureDept('001', '资产处', 'manage');
  const jwc = ensureDept('002', '教务处', 'use');
  ensureDept('003', '后勤处', 'use');
  /* 演示账号强制归属（修复历史数据） */
  const fix = function (username, deptId, deptName) {
    db.prepare('UPDATE app_user SET dept=?, dept_id=? WHERE username=? AND (dept_id IS NULL OR dept_id<>?)')
      .run(deptName, deptId, username, deptId);
  };
  fix('admin', zcc, '资产处');
  fix('manager', zcc, '资产处');
  fix('zhangsan', jwc, '教务处');
  fix('liunan', jwc, '教务处');
  if (!db.prepare('SELECT id FROM app_user WHERE username=?').get('liunan')) {
    db.prepare('INSERT INTO app_user(username,password,display_name,dept,dept_id,role,enabled,created_at) VALUES(?,?,?,?,?,?,1,?)')
      .run('liunan', auth.hashPassword('tjmc123456'), '刘南', '教务处', jwc, 'manager', ts0());
    console.log('[seed] 已创建演示账号：liunan（教务处·资产管理员，密码 tjmc123456）');
  }
  db.prepare("UPDATE app_user SET display_name='肖昕' WHERE display_name='肖断'").run();
  db.prepare("UPDATE doc SET applicant='肖昕' WHERE applicant='肖断'").run();
  db.prepare("UPDATE warehouse SET manager='肖昕' WHERE manager='肖断'").run();
  const oldPw = ['admin', 'manager', 'zhangsan', 'viewer', 'liunan'].map(function (username) {
    return db.prepare('SELECT id, password FROM app_user WHERE username=?').get(username);
  }).filter(function (u) { return u && auth.verifyPassword('123456', u.password); });
  if (oldPw.length) {
    const nextPw = auth.hashPassword('tjmc123456');
    oldPw.forEach(function (u) { db.prepare('UPDATE app_user SET password=? WHERE id=?').run(nextPw, u.id); });
  }
  db.prepare('UPDATE app_user SET dept_id=(SELECT id FROM department WHERE department.name=app_user.dept) WHERE dept_id IS NULL').run();
  db.prepare('UPDATE doc SET created_by_dept=(SELECT dept_id FROM app_user WHERE app_user.id=doc.created_by) WHERE created_by_dept IS NULL AND created_by IS NOT NULL').run();
  /* 部门代码流水与现有数据对齐，避免新建冲突 */
  const mx = db.prepare("SELECT COALESCE(MAX(CAST(code AS INTEGER)),0) AS m FROM department").get().m;
  db.prepare('INSERT OR REPLACE INTO app_seq(name,val) VALUES(?,?)').run('dep', Math.max(3, mx));
}

function ts0() { return require('./util').now(); }

module.exports = { seedIfEmpty, seedDepartmentsIfEmpty, seedUsersIfEmpty, seedDeptExtras };
