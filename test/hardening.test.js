'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

async function freePort() {
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function waitReady(base) {
  for (let i = 0; i < 100; i++) {
    try { await fetch(base); return true; }
    catch (_) { await new Promise((resolve) => setTimeout(resolve, 50)); }
  }
  return false;
}

function startServer(dir, port, extraEnv) {
  const env = Object.assign({}, process.env, {
    HOST: '127.0.0.1',
    PORT: String(port),
    MATERIALS_DATA_DIR: dir,
    MATERIALS_DEMO: '1'
  }, extraEnv || {});
  delete env.MATERIALS_SKIP_WRITE_LOCK;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const logs = [];
  child.stdout.on('data', (chunk) => logs.push(String(chunk)));
  child.stderr.on('data', (chunk) => logs.push(String(chunk)));
  return { child, logs };
}

test('权限、交接、历史退还、销售商、近效期与单写锁', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'materials-hard-'));
  const port = await freePort();
  const { child, logs } = startServer(dir, port);
  t.after(async () => {
    child.kill();
    await new Promise((resolve) => child.once('exit', resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + port;
  assert.ok(await waitReady(base), '服务器启动');
  let cookie = '';
  async function call(method, url, body) {
    const response = await fetch(base + url, {
      method,
      headers: Object.assign({}, cookie ? { cookie } : {}, body ? { 'content-type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    return { status: response.status, ...(await response.json()) };
  }

  assert.equal((await call('POST', '/api/auth/login', { username: 'admin', password: 'tjmc123456' })).status, 200);
  const roles = (await call('GET', '/api/roles')).data;
  const custom = await call('POST', '/api/roles', { name: '仅库存', menus: ['stock/info'], funcs: [] });
  assert.equal(custom.status, 200, custom.error);
  const depts = (await call('GET', '/api/departments')).data;
  const assets = depts.find((d) => d.name === '资产处');
  const created = await call('POST', '/api/users', {
    username: 'stockonly', password: 'tjmc1234567', display_name: '仅库存',
    dept_id: assets.id, role_ids: [custom.data.id]
  });
  assert.equal(created.status, 200, created.error);
  await call('POST', '/api/auth/login', { username: 'stockonly', password: 'tjmc1234567' });
  assert.equal((await call('GET', '/api/categories')).status, 200);
  assert.equal((await call('GET', '/api/stock?page=1&size=1')).status, 200);
  assert.equal((await call('GET', '/api/items')).status, 403);
  assert.equal((await call('POST', '/api/docs', { type: 'purchase' })).status, 403);

  await call('POST', '/api/auth/login', { username: 'admin', password: 'tjmc123456' });
  const vendor = await call('POST', '/api/vendors', { name: '硬化销售商', contact: '测' });
  assert.equal(vendor.status, 200, vendor.error);
  const item = (await call('GET', '/api/items')).data[0];
  const warehouse = (await call('GET', '/api/warehouses')).data[0];
  const purchase = await call('POST', '/api/docs', { type: 'purchase', vendor_id: vendor.data.id });
  assert.equal(purchase.status, 200, purchase.error);
  assert.equal((await call('POST', '/api/docs/' + purchase.data.id + '/items', { item_id: item.id, qty: 2 })).status, 200);
  assert.equal((await call('POST', '/api/docs/' + purchase.data.id + '/submit')).status, 200);
  assert.equal((await call('POST', '/api/docs/' + purchase.data.id + '/review', { action: 'approve', comment: '同意' })).status, 200);
  const purchaseDoc = await call('GET', '/api/docs/' + purchase.data.id);
  assert.equal(purchaseDoc.data.doc.vendor_id, vendor.data.id);
  assert.equal(purchaseDoc.data.doc.vendor_name, '硬化销售商');

  const inbound = await call('POST', '/api/docs', { type: 'inbound', warehouse_id: warehouse.id });
  assert.equal(inbound.status, 200, inbound.error);
  assert.equal((await call('POST', '/api/docs/' + inbound.data.id + '/extract', { source_doc_no: purchaseDoc.data.doc.doc_no })).status, 200);
  const inboundDoc = await call('GET', '/api/docs/' + inbound.data.id);
  assert.equal(inboundDoc.data.doc.vendor_id, vendor.data.id, '入库提取后继承销售商');
  assert.equal((await call('PUT', '/api/docs/' + inbound.data.id, { warehouse_id: warehouse.id, vendor_id: vendor.data.id })).status, 200);
  assert.equal((await call('POST', '/api/docs/' + inbound.data.id + '/submit')).status, 200);
  assert.equal((await call('POST', '/api/docs/' + inbound.data.id + '/review', { action: 'approve', comment: '同意' })).status, 200);

  const short = await call('POST', '/api/docs', { type: 'inbound', warehouse_id: warehouse.id, vendor_id: vendor.data.id });
  assert.equal((await call('POST', '/api/docs/' + short.data.id + '/items', {
    item_id: item.id, qty: 1, unit_price: 1, product_date: '2020-01-01', shelf_life: 1
  })).status, 200);
  assert.equal((await call('POST', '/api/docs/' + short.data.id + '/submit')).status, 200);
  assert.equal((await call('POST', '/api/docs/' + short.data.id + '/review', { action: 'approve', comment: '同意' })).status, 200);
  const expiring = await call('GET', '/api/stock/expiring?withinDays=30');
  assert.equal(expiring.status, 200, expiring.error);
  assert.ok(expiring.data.some((row) => row.expired && row.product_date === '2020-01-01'));

  await call('POST', '/api/auth/login', { username: 'manager', password: 'tjmc123456' });
  const viewer = (await call('GET', '/api/users/simple')).data.find((u) => u.username === 'viewer');
  const handBad = await call('POST', '/api/wf/handover', { to_user_id: viewer.id });
  assert.equal(handBad.status, 400, '不能交接给无审批权限用户');
  assert.match(handBad.error || '', /审批权限/);

  await call('POST', '/api/auth/login', { username: 'viewer', password: 'tjmc123456' });
  assert.equal((await call('POST', '/api/wf/handover', { to_user_id: viewer.id })).status, 403);

  await call('POST', '/api/auth/login', { username: 'admin', password: 'tjmc123456' });
  const stock = (await call('GET', '/api/stock/options')).data.find((row) => row.available > 0);
  assert.ok(stock);
  const lend = await call('POST', '/api/docs', { type: 'lend', applicant: '测', act_time: '2026-11-08' });
  assert.equal((await call('POST', '/api/docs/' + lend.data.id + '/items', {
    item_id: stock.item_id, qty: 1, stock_id: stock.stock_id
  })).status, 200);
  assert.equal((await call('POST', '/api/docs/' + lend.data.id + '/submit')).status, 200);
  assert.equal((await call('POST', '/api/docs/' + lend.data.id + '/review', { action: 'approve', comment: '同意' })).status, 200);
  const lendItem = (await call('GET', '/api/docs/' + lend.data.id)).data.items[0];
  const db = new DatabaseSync(path.join(dir, 'materials.db'));
  db.prepare('DELETE FROM stock_movement WHERE doc_item_id=?').run(lendItem.id);
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
  const ret = await call('POST', '/api/docs', { type: 'return', applicant: '测', act_time: '2026-11-08' });
  assert.equal((await call('POST', '/api/docs/' + ret.data.id + '/items', {
    item_id: stock.item_id, qty: 1, origin_item_id: lendItem.id, unit_price: stock.unit_price || 1
  })).status, 200);
  const submit = await call('POST', '/api/docs/' + ret.data.id + '/submit');
  assert.equal(submit.status, 400, '无批次流水时提交即失败');
  assert.match(submit.error || '', /批次记录/);
  const after = await call('GET', '/api/docs/' + ret.data.id);
  assert.equal(after.data.doc.status, 'draft');

  const blocked = await call('DELETE', '/api/vendors/' + vendor.data.id);
  assert.equal(blocked.status, 400, '被单据引用的销售商不能删');

  const peerPort = await freePort();
  const peer = startServer(dir, peerPort);
  const exited = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve('timeout'), 3000);
    peer.child.once('exit', (code) => { clearTimeout(timer); resolve(code); });
  });
  peer.child.kill();
  assert.notEqual(exited, 'timeout', '第二进程应迅速退出');
  assert.notEqual(exited, 0, '第二进程不能成功常驻');
  assert.match(peer.logs.join(''), /写锁|写入进程/);
  assert.ok(logs.join('').includes('127.0.0.1:' + port));
});
