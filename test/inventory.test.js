'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

test('库存、退还与审批在隔离数据库中保持一致', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'materials-test-'));
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const child = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MATERIALS_DATA_DIR: dir, MATERIALS_DEMO: '1' }, stdio: 'ignore' });
  t.after(async () => { child.kill(); await new Promise((resolve) => child.once('exit', resolve)); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = 'http://127.0.0.1:' + port;
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { await fetch(base); ready = true; break; } catch (_) { await new Promise((resolve) => setTimeout(resolve, 50)); }
  }
  assert.ok(ready, '服务器启动');
  let cookie = '';
  async function call(method, url, body) {
    const r = await fetch(base + url, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const setCookie = r.headers.get('set-cookie'); if (setCookie) cookie = setCookie.split(';')[0];
    return { status: r.status, ...(await r.json()) };
  }
  assert.equal((await call('POST', '/api/auth/login', { username: 'admin', password: 'tjmc123456' })).status, 200);
  const rows = (await call('GET', '/api/stock/options')).data;
  const stock = rows.find((r) => r.available === 50);
  assert.ok(stock);
  const page = (await call('GET', '/api/stock?page=1&size=1')).data;
  assert.equal(page.rows.length, 1);
  assert.equal(page.total, 2);
  assert.equal(page.totals.qty, 70, '分页合计覆盖全部匹配行');
  const seedInbound = (await call('GET', '/api/docs?type=inbound&page=1&size=1')).data.rows[0];
  assert.equal(seedInbound.doc_no.slice(0, 2), 'RK', '入库单号以 RK 开头');
  const seedPurchases = (await call('GET', '/api/docs?type=purchase&page=1&size=20')).data.rows;
  assert.ok(seedPurchases.some((r) => r.inbound_done === 1), '已审核入库的采购单标记为已入库');
  assert.equal((await call('GET', '/api/docs?type=purchase&statuses=&page=1')).data.total, 0);
  for (let i = 0; i < 22; i++) assert.equal((await call('POST', '/api/docs', { type: 'purchase' })).status, 200);
  const docPage = (await call('GET', '/api/docs?type=purchase&page=2&size=20')).data;
  assert.equal(docPage.total, 23);
  assert.equal(docPage.rows.length, 3);
  async function makeDoc(type, quantities, extra) {
    const doc = await call('POST', '/api/docs', { type, applicant: '测试', act_time: '2026-01-01', due_date: '2026-12-01' });
    const id = doc.data.id;
    for (const qty of quantities) {
      const r = await call('POST', '/api/docs/' + id + '/items', { item_id: stock.item_id, qty, ...(extra || {}) });
      assert.equal(r.status, 200, r.error);
    }
    const submit = await call('POST', '/api/docs/' + id + '/submit');
    assert.equal(submit.status, 200, submit.error);
    return id;
  }
  const tooMany = await makeDoc('lend', [30, 30], { stock_id: stock.stock_id });
  assert.equal((await call('POST', '/api/docs/' + tooMany + '/review', { action: 'approve', comment: '   ' })).error, '请填写审批意见');
  assert.equal((await call('POST', '/api/docs/' + tooMany + '/review', { action: 'approve', comment: '同意' })).status, 400);
  let current = (await call('GET', '/api/stock')).data.rows.find((r) => r.id === stock.stock_id);
  assert.equal(current.qty, 50, '失败时库存回滚');
  const lend = await makeDoc('lend', [3], { stock_id: stock.stock_id });
  const approvals = await Promise.all([call('POST', '/api/docs/' + lend + '/review', { action: 'approve', comment: '同意' }), call('POST', '/api/docs/' + lend + '/review', { action: 'approve', comment: '同意' })]);
  assert.deepEqual(approvals.map((r) => r.status).sort(), [200, 400]);
  current = (await call('GET', '/api/stock')).data.rows.find((r) => r.id === stock.stock_id);
  assert.equal(current.qty, 47);
  assert.equal(current.amount, 47 * current.unit_price);
  const source = (await call('GET', '/api/docs/' + lend)).data.items[0];
  const returned = await makeDoc('return', [2], { origin_item_id: source.id, unit_price: source.unit_price });
  assert.equal((await call('POST', '/api/docs/' + returned + '/review', { action: 'approve', comment: '同意' })).status, 200);
  current = (await call('GET', '/api/stock')).data.rows.find((r) => r.id === stock.stock_id);
  assert.equal(current.qty, 49);
  assert.equal(current.amount, 49 * current.unit_price);
  const excess = await call('POST', '/api/docs', { type: 'return', act_time: '2026-01-01' });
  await call('POST', '/api/docs/' + excess.data.id + '/items', { item_id: stock.item_id, origin_item_id: source.id, qty: 2 });
  assert.equal((await call('POST', '/api/docs/' + excess.data.id + '/submit')).status, 400);
  const invalid = await call('POST', '/api/docs', { type: 'return', act_time: '2026-01-01' });
  await call('POST', '/api/docs/' + invalid.data.id + '/items', { item_id: stock.item_id, origin_item_id: 999999, qty: 1 });
  assert.equal((await call('POST', '/api/docs/' + invalid.data.id + '/submit')).status, 400);
  const blockedOrigin = await fetch(base + '/api/auth/logout', { method: 'POST', headers: { cookie, origin: 'https://attacker.example' } });
  assert.equal(blockedOrigin.status, 403);
  const malformed = await fetch(base + '/api/auth/me', { headers: { cookie: 'mtoken=%' } });
  assert.equal(malformed.status, 400);
  const me = await call('GET', '/api/auth/me');
  assert.equal(me.status, 200, '异常请求后服务仍可用');
  const flowSaved = await call('PUT', '/api/flows/purchase', { name: '两级审批', enabled: true, steps: [
    { name: '部门审批', approver_kind: 'creator_dept' },
    { name: '终审', approver_kind: 'user', user_id: me.data.id }
  ] });
  assert.equal(flowSaved.status, 200, flowSaved.error);
  const purchase = await makeDoc('purchase', [1]);
  assert.equal((await call('POST', '/api/docs/' + purchase + '/review', { action: 'approve', comment: '同意' })).status, 200);
  assert.equal((await call('GET', '/api/docs/' + purchase)).data.doc.status, 'pending', '第一步通过后仍待审');
  const finish = await call('POST', '/api/docs/' + purchase + '/review', { action: 'approve', comment: '同意' });
  assert.equal(finish.status, 200, finish.error);
  assert.equal(finish.data.status, 'approved');
  const purchaseNo = (await call('GET', '/api/docs/' + purchase)).data.doc.doc_no;
  const listed = await call('GET', '/api/purchasable?keyword=' + encodeURIComponent(purchaseNo));
  const hit = listed.data.find((r) => r.doc_no === purchaseNo);
  assert.ok(hit && hit.items && hit.items[0] && hit.items[0].item_name, '提取列表能看到货物名称');
  assert.ok(Object.prototype.hasOwnProperty.call(hit.items[0], 'spec'), '提取列表包含规格');
  const inbound = await call('POST', '/api/docs', { type: 'inbound' });
  assert.equal(inbound.status, 200, inbound.error);
  const extracted = await call('POST', '/api/docs/' + inbound.data.id + '/extract', { source_doc_no: purchaseNo });
  assert.equal(extracted.status, 200, extracted.error);
  assert.equal((await call('POST', '/api/docs/' + inbound.data.id + '/extract', { source_doc_no: purchaseNo })).status, 400, '同一采购单不能重复提取');
  const purchase2 = await makeDoc('purchase', [2]);
  assert.equal((await call('POST', '/api/docs/' + purchase2 + '/review', { action: 'approve', comment: '同意' })).status, 200);
  const finish2 = await call('POST', '/api/docs/' + purchase2 + '/review', { action: 'approve', comment: '同意' });
  assert.equal(finish2.data.status, 'approved');
  const purchaseNo2 = (await call('GET', '/api/docs/' + purchase2)).data.doc.doc_no;
  const second = await call('POST', '/api/docs/' + inbound.data.id + '/extract', { source_doc_no: purchaseNo2 });
  assert.equal(second.status, 200, second.error || '同一入库单应能提取另一张采购单');
  assert.equal((await call('POST', '/api/docs/' + inbound.data.id + '/extract', { source_doc_no: purchaseNo2 })).status, 400);
  const both = (await call('GET', '/api/docs/' + inbound.data.id)).data.items;
  assert.equal(both.length, 2, '两张采购单的明细都在入库单里');
  for (const line of both) {
    if (line.origin_doc_no === purchaseNo) assert.equal((await call('DELETE', '/api/doc-items/' + line.id)).status, 200);
  }
  const again = await call('POST', '/api/docs/' + inbound.data.id + '/extract', { source_doc_no: purchaseNo });
  assert.equal(again.status, 200, again.error || '删掉该采购单明细后应能再次提取');
  assert.equal((await call('POST', '/api/docs/' + inbound.data.id + '/extract', { source_doc_no: purchaseNo2 })).status, 400, '未删除的采购单仍不能重复提取');
  assert.equal((await call('DELETE', '/api/docs/' + inbound.data.id)).status, 200);
  const depts = (await call('GET', '/api/departments')).data;
  const office = depts.find((d) => d.name === '办公室');
  const assets = depts.find((d) => d.name === '资产处');
  assert.equal(office && office.code, '001001');
  const createdDept = await call('POST', '/api/departments', { name: '档案室', parent_id: assets.id, category: 'use' });
  assert.equal(createdDept.status, 200, createdDept.error);
  assert.equal(createdDept.data.code, '001002');
  const adminPurchases = await call('GET', '/api/docs?type=purchase&page=1&size=1');
  await call('POST', '/api/auth/login', { username: 'zhangsan', password: 'tjmc123456' });
  const ownPurchases = await call('GET', '/api/docs?type=purchase&page=1&size=20');
  assert.equal(ownPurchases.data.total, 0, '普通用户只看自己提交的采购计划');
  assert.equal((await call('GET', '/api/docs/' + purchase)).status, 403);
  const ownDraft = await call('POST', '/api/docs', { type: 'purchase' });
  assert.equal(ownDraft.status, 200, ownDraft.error);
  const ownDoc = await call('GET', '/api/docs/' + ownDraft.data.id);
  const jwc = (await call('GET', '/api/departments')).data.find((d) => d.name === '教务处');
  assert.equal(ownDoc.data.doc.dept, '教务处', '新建单据默认使用本人部门');
  assert.equal(ownDoc.data.doc.use_dept_id, jwc.id);
  const kept = await call('PUT', '/api/docs/' + ownDraft.data.id, { use_dept_id: assets.id, dept: '资产处', applicant: '张三' });
  assert.equal(kept.status, 200, kept.error);
  const after = await call('GET', '/api/docs/' + ownDraft.data.id);
  assert.equal(after.data.doc.dept, '教务处', '不能把所属部门改成其他部门');
  assert.equal(after.data.doc.use_dept_id, jwc.id);
  assert.equal((await call('GET', '/api/docs?type=inbound&page=1&size=1')).data.total, 0, '普通用户看不到别人的入库单');
  assert.equal((await call('GET', '/api/stock?page=1&size=1')).data.total, 0, '普通用户看不到别人的库存');
  assert.equal((await call('GET', '/api/ledger?type=inbound')).data.length, 0);
  assert.equal((await call('GET', '/api/returnables')).data.length, 0);
  await call('POST', '/api/auth/login', { username: 'manager', password: 'tjmc123456' });
  const deptPurchases = await call('GET', '/api/docs?type=purchase&page=1&size=1');
  assert.equal(deptPurchases.data.total, adminPurchases.data.total, '部门管理员看本部门采购计划');
  assert.equal((await call('GET', '/api/docs?type=inbound&page=1&size=1')).data.total, 1, '部门管理员看本部门入库单');
  assert.equal((await call('GET', '/api/stock?page=1&size=1')).data.total, 2, '部门管理员看本部门库存');
  await call('POST', '/api/auth/login', { username: 'viewer', password: 'tjmc123456' });
  assert.equal((await call('POST', '/api/docs', { type: 'purchase' })).status, 403, '只读账号不能创建单据');
  const sdb = new DatabaseSync(path.join(dir, 'materials.db'));
  sdb.prepare("UPDATE app_session SET last_seen_at=? WHERE user_id=(SELECT id FROM app_user WHERE username='viewer')")
    .run(new Date(Date.now() - 31 * 60 * 1000).toISOString());
  sdb.close();
  assert.equal((await call('GET', '/api/auth/me')).status, 401, '30 分钟无操作后需要重新登录');
});
