'use strict';
/* 统一 API 调用封装：统一解析 {ok,data,error} */
window.api = async function (method, url, body) {
  const opt = { method: method, headers: {} };
  if (body !== undefined) {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  const r = await fetch(url, opt);
  let j = null;
  try { j = await r.json(); } catch (e) { throw new Error('HTTP ' + r.status); }
  if (r.status === 401 && typeof window.onUnauthorized === 'function') {
    window.onUnauthorized();
    throw new Error('未登录或登录已过期');
  }
  if (!j.ok) throw new Error(j.error || ('HTTP ' + r.status));
  return j.data;
};
window.apiGet = function (u) { return api('GET', u); };
window.apiPost = function (u, b) { return api('POST', u, b || {}); };
window.apiPut = function (u, b) { return api('PUT', u, b || {}); };
window.apiDel = function (u) { return api('DELETE', u); };
