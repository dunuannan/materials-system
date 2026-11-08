'use strict';
/* 通用工具函数 */

function sendJson(res, code, obj) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0',
    'Pragma': 'no-cache'
  });
  res.end(JSON.stringify(obj));
}
function ok(res, data) { sendJson(res, 200, { ok: true, data: data === undefined ? null : data }); }

function httpError(status, message) {
  const e = new Error(message);
  e.httpStatus = status;
  return e;
}

function isDbBusy(err) {
  const msg = String(err && err.message || err || '');
  return /database is locked|SQLITE_BUSY|SQLITE_LOCKED/i.test(msg);
}

/* 把库锁等底层错误转成可识别的 HTTP 错误，避免一律变成“请求无效”。 */
function mapRequestError(err) {
  if (!err) return httpError(500, '服务器内部错误');
  if (err.httpStatus) return err;
  if (isDbBusy(err)) {
    return httpError(503, '数据库忙，请稍后重试。本系统只支持单写入进程，请勿多实例共用同一数据目录。');
  }
  return httpError(500, '服务器内部错误');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 5 * 1024 * 1024) { reject(httpError(413, '请求体过大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(httpError(400, '请求体不是合法 JSON')); }
    });
    req.on('error', reject);
  });
}

function pad(n, w) { let s = String(n); while (s.length < w) s = '0' + s; return s; }

function today(d) {
  const t = d || new Date();
  return t.getFullYear() + '-' + pad(t.getMonth() + 1, 2) + '-' + pad(t.getDate(), 2);
}
function now() {
  const t = new Date();
  return today(t) + ' ' + pad(t.getHours(), 2) + ':' + pad(t.getMinutes(), 2) + ':' + pad(t.getSeconds(), 2);
}

/* 数值转换：空值返回 null，非法返回 NaN 前先兜底 */
function numOrNull(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function numOr0(v) { const n = numOrNull(v); return n === null ? 0 : n; }

/* LIKE 转义（本系统输入可信，简单处理即可） */
function like(v) { return '%' + String(v == null ? '' : v).trim() + '%'; }

module.exports = { sendJson, ok, httpError, isDbBusy, mapRequestError, readBody, pad, today, now, numOrNull, numOr0, like };
