'use strict';
/*
 * 材料（耗材）管理系统 - 后端入口
 * 零依赖：Node.js 原生 http + node:sqlite（内置）
 * 启动：node server.js   （默认端口 3000，可用环境变量 PORT 覆盖）
 */
const http = require('http');
const path = require('path');
const fs = require('fs');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');

// 演示数据必须显式启用；生产环境通过环境变量初始化首个管理员。
const auth = require('./lib/auth');
const { mapRequestError } = require('./lib/util');
const { db } = require('./lib/db');
if (process.env.MATERIALS_DEMO === '1') {
  require('./lib/seed').seedIfEmpty();
  require('./lib/seed').seedDepartmentsIfEmpty();
  require('./lib/seed').seedUsersIfEmpty();
  require('./lib/seed').seedDeptExtras();
} else if (!db.prepare('SELECT COUNT(*) AS c FROM app_user').get().c) {
  const username = process.env.MATERIALS_ADMIN_USER;
  const password = process.env.MATERIALS_ADMIN_PASSWORD;
  if (!username || !password || password.length < 10) throw new Error('首次启动请设置 MATERIALS_ADMIN_USER 和至少 10 位的 MATERIALS_ADMIN_PASSWORD');
  db.prepare("INSERT INTO app_user(username,password,display_name,dept,role,enabled,created_at) VALUES(?,?,?,'','admin',1,?)")
    .run(username, auth.hashPassword(password), username, require('./lib/util').now());
}
require('./lib/access').ensure();
require('./lib/workflow').ensure();

// ---- 路由注册 ----
const routes = [];
function route(method, pattern, fn) {
  const regex = new RegExp(
    '^' + pattern.replace(/:[A-Za-z_]+/g, (s) => '(?<' + s.slice(1) + '>[^/]+)') + '$'
  );
  routes.push({ method, regex, fn });
}
require('./lib/api-auth')(route);
require('./lib/api-departments')(route);
require('./lib/api-users')(route);
require('./lib/api-roles')(route);
require('./lib/api-wf')(route);
require('./lib/api-basic')(route);
require('./lib/api-master2')(route);
require('./lib/api-docs')(route);
require('./lib/api-doc-items')(route);
require('./lib/api-docs-flow')(route);
require('./lib/api-stock')(route);
require('./lib/api-reports')(route);

// ---- 静态文件 ----
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function assetVersion(urlPath) {
  const file = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return '';
  try { return String(Math.floor(fs.statSync(file).mtimeMs)); }
  catch (e) { return ''; }
}

/* 给首页里的样式和脚本加上文件修改时间，避免浏览器继续使用旧地址。 */
function versionedHtml(buf) {
  return Buffer.from(String(buf).replace(/(href|src)="(\/(?:css|js)\/[^"?]+)"/g, function (_m, attr, url) {
    const v = assetVersion(url);
    return attr + '="' + url + (v ? '?v=' + v : '') + '"';
  }));
}

function serveStatic(res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const isHtml = path.extname(file).toLowerCase() === '.html';
    const body = isHtml ? versionedHtml(buf) : buf;
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store, max-age=0',
      'Pragma': 'no-cache',
      'Expires': '0'
    });
    res.end(body);
  });
}

const server = http.createServer(async (req, res) => {
  try {
  let pathname;
  let searchParams;
  try {
    const u = new URL(req.url, 'http://localhost');
    pathname = u.pathname;
    searchParams = u.searchParams;
  } catch (e) {
    res.writeHead(400); res.end('Bad Request'); return;
  }

  if (pathname.startsWith('/api/')) {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin) {
      const allowedOrigin = process.env.PUBLIC_ORIGIN || ('http://' + req.headers.host);
      if (req.headers.origin !== allowedOrigin) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '请求来源不被允许' }));
        return;
      }
    }
    try {
      req.user = auth.resolveRequest(req);
    } catch (e) {
      const mapped = mapRequestError(e);
      res.writeHead(mapped.httpStatus, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: mapped.message }));
      console.error('[api]', req.method, pathname, '->', mapped.httpStatus, mapped.message);
      return;
    }
    const isPublic = (req.method === 'POST' && pathname === '/api/auth/login');
    if (!isPublic) {
      if (!req.user) {
        res.setHeader('Set-Cookie', 'mtoken=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax');
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '未登录或登录已过期' }));
        return;
      }
      try { auth.enforce(req.user, req.method, pathname); }
      catch (e) {
        const mapped = mapRequestError(e);
        res.writeHead(mapped.httpStatus || 403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: mapped.message }));
        return;
      }
    }
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.regex.exec(pathname);
      if (!m) continue;
      try {
        await r.fn(req, res, m.groups || {}, searchParams);
      } catch (e) {
        const mapped = mapRequestError(e);
        const code = mapped.httpStatus || 500;
        if (!res.headersSent) {
          res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
        }
        res.end(JSON.stringify({ ok: false, error: code >= 500 && code !== 503 ? '服务器内部错误' : mapped.message }));
        console.error('[api]', req.method, pathname, '->', code, mapped.message);
      }
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: '接口不存在: ' + req.method + ' ' + pathname }));
    return;
  }
  serveStatic(res, pathname);
  } catch (e) {
    const mapped = mapRequestError(e);
    console.error('[request]', e && e.message ? e.message : mapped.message);
    const code = mapped.httpStatus || 500;
    if (!res.headersSent) res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    if (!res.writableEnded) {
      const msg = code === 503 ? mapped.message : (code < 500 ? mapped.message : '服务器内部错误');
      res.end(JSON.stringify({ ok: false, error: msg }));
    }
  }
});

const HOST = process.env.HOST || '127.0.0.1';
server.listen(PORT, HOST, () => {
  console.log('==============================================');
  console.log('  材料（耗材）管理系统已启动');
  console.log('  监听地址: ' + HOST + ':' + PORT);
  console.log('==============================================');
});
