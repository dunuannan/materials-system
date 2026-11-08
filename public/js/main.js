'use strict';
/* 应用外壳：登录引导 + 按角色的侧边菜单 + 顶栏 + hash 路由 */
(function () {
  const MENU = [
    { title: '基础信息管理', children: [
      { title: '基础分类', route: 'basic/category' },
      { title: '物品信息', route: 'basic/item' },
      { title: '仓库信息', route: 'basic/warehouse' },
      { title: '销售商信息', route: 'basic/vendor' }] },
    { title: '购置计划管理', route: 'doc/purchase' },
    { title: '库存管理', children: [
      { title: '入库申请', route: 'doc/inbound' },
      { title: '库存信息', route: 'stock/info' },
      { title: '库存信息预警', route: 'stock/warning' }] },
    { title: '领用/借用管理', children: [
      { title: '领用申请', route: 'doc/lend' },
      { title: '借用申请', route: 'doc/borrow' }] },
    { title: '退还管理', route: 'doc/return' },
    { title: '催还管理', route: 'report/overdue' },
    { title: '数据查询', route: 'report/data' },
    { title: '单据查询', route: 'report/docs' },
    { title: '流程审批', children: [
      { title: '待我审批', route: 'wf/todo' },
      { title: '审批记录', route: 'wf/done' }] },
    { title: '系统设置', children: [
      { title: '个人中心', route: 'sys/profile' },
      { title: '角色权限', route: 'sys/roles' },
      { title: '用户管理', route: 'sys/users' },
      { title: '部门管理', route: 'sys/depts' },
      { title: '流程设置', route: 'sys/flows' }] }
  ];

  function currentRoute() {
    let hh = location.hash || '#/doc/purchase';
    if (hh.indexOf('#/') === 0) hh = hh.slice(2);
    return hh;
  }
  function allowedMenu(list) {
    const out = [];
    list.forEach(function (g) {
      if (g.children) {
        const kids = g.children.filter(function (c) { return P.canMenu(c.route); });
        if (kids.length) out.push(Object.assign({}, g, { children: kids }));
      } else if (P.canMenu(g.route)) out.push(g);
    });
    return out;
  }
  function firstRoute(list) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].route) return list[i].route;
      if (list[i].children && list[i].children.length) return list[i].children[0].route;
    }
    return 'sys/profile';
  }
  function routeAllowed(route) {
    if (route.indexOf('doc/edit/') === 0) return P.canMenu('doc/' + route.split('/')[2]);
    return P.canMenu(route);
  }
  function findTitle(route) {
    if (route.indexOf('doc/edit/') === 0) {
      const cfg = window.DOC_CFG && DOC_CFG[route.split('/')[2]];
      return cfg ? cfg.title + ' / 编辑单据' : '编辑单据';
    }
    let group = '', title = '';
    MENU.forEach(function (g) {
      if (g.route === route) title = g.title;
      (g.children || []).forEach(function (c) {
        if (c.route === route) { group = g.title; title = c.title; }
      });
    });
    if (!title) return '材料管理系统';
    return group ? group + ' / ' + title : title;
  }
  function menuItem(c) {
    return h('div', { class: 'menu-item' + (currentRoute() === c.route ? ' active' : ''),
      onclick: function () { location.hash = '#/' + c.route; } }, h('span', { class: 'menu-dot' }), c.title);
  }
  function renderGroup(g, gi, menuEl, openGroups) {
    const isOpen = openGroups.indexOf(gi) >= 0;
    const arrow = h('span', { class: 'arrow' + (isOpen ? ' open' : '') }, '▶');
    const sub = h('div', { class: 'menu-sub' + (isOpen ? ' open' : '') }, g.children.map(menuItem));
    menuEl.appendChild(h('div', { class: 'menu-group-title', onclick: function () {
      const nowOpen = !sub.classList.contains('open');
      sub.classList.toggle('open', nowOpen);
      arrow.classList.toggle('open', nowOpen);
      const set = JSON.parse(sessionStorage.getItem('openGroups') || '[]');
      const idx = set.indexOf(gi);
      if (nowOpen && idx < 0) set.push(gi);
      if (!nowOpen && idx >= 0) set.splice(idx, 1);
      sessionStorage.setItem('openGroups', JSON.stringify(set));
    } }, h('span', { class: 'menu-dot' }), g.title, arrow));
    menuEl.appendChild(sub);
  }
  let bellToken = 0;
  function paintTodoBell(host, n) {
    host.replaceChildren();
    if (!n) return;
    const label = n > 99 ? '99+' : String(n);
    const tip = '有 ' + n + ' 条单据待你审核，点击进入待我审批';
    const btn = h('button', { class: 'todo-bell', type: 'button', 'aria-label': tip, onclick: function () {
      if (location.hash !== '#/wf/todo') location.hash = '#/wf/todo';
    } });
    btn.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9a6 6 0 1 1 12 0c0 7 2 7 2 9H4c0-2 2-2 2-9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 19a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>');
    btn.appendChild(h('span', { class: 'todo-bell-n' }, label));
    btn.appendChild(h('span', { class: 'todo-bell-tip' }, tip));
    host.appendChild(btn);
  }
  async function refreshTodoBell() {
    const host = document.querySelector('.todo-bell-host');
    if (!host || !window.CURRENT_USER || !P.canMenu('wf/todo')) {
      if (host) host.replaceChildren();
      return;
    }
    const token = ++bellToken;
    try {
      const rows = await apiGet('/api/wf/todo');
      if (token !== bellToken || !host.isConnected) return;
      paintTodoBell(host, Array.isArray(rows) ? rows.length : 0);
    } catch (e) {
      if (token === bellToken && host.isConnected) host.replaceChildren();
    }
  }
  window.refreshTodoBell = refreshTodoBell;
  function render() {
    const route = currentRoute();
    const menuList = allowedMenu(MENU);
    if (!routeAllowed(route)) {
      location.hash = '#/' + firstRoute(menuList);
      return;
    }
    const pageTitle = findTitle(route);
    document.title = pageTitle === '材料管理系统' ? pageTitle : pageTitle + ' - 材料管理系统';
    const app = document.getElementById('app');
    const prevMenu = app.querySelector('.menu');
    const menuScroll = prevMenu ? prevMenu.scrollTop : 0;
    app.innerHTML = '';
    const openGroups = JSON.parse(sessionStorage.getItem('openGroups') || '[0,2]');
    const menuEl = h('div', { class: 'menu' });
    menuList.forEach(function (g, gi) {
      if (g.children) renderGroup(g, gi, menuEl, openGroups);
      else menuEl.appendChild(menuItem(g));
    });
    const u = P.user();
    const sidebar = h('div', { class: 'sidebar' + (window.innerWidth <= 760 ? ' hide' : '') },
      h('div', { class: 'logo' }, h('span', { class: 'logo-ico' }, '材'), '材料管理系统',
        h('button', { class: 'sidebar-close', 'aria-label': '关闭菜单', onclick: function () { sidebar.classList.add('hide'); } }, '×')),
      h('div', { class: 'user-card' },
        h('div', { class: 'avatar' }, (u.display_name || u.username || '?').charAt(0)),
        h('div', { class: 'user-meta' }, h('div', { class: 'user-name' }, u.display_name || u.username),
          h('div', { class: 'user-dept' }, (u.dept && u.dept !== '-') ? u.dept : '未分配部门')),
        h('span', { class: 'user-tag' }, P.roles().map(function (r) { return r.name; }).join('、') || P.roleLabel(u.role))),
      menuEl,
      h('div', { class: 'sidebar-foot', onclick: function () {
        apiPost('/api/auth/logout').then(function () {
          window.CURRENT_USER = null;
          sessionStorage.removeItem('appVisit');
          sessionStorage.removeItem('openGroups');
          location.replace(location.pathname + location.search);
          window.location.reload();
        });
      } }, '⎋ 退出登录'));
    const view = h('div', { class: 'view' });
    const main = h('div', { class: 'main' },
      h('div', { class: 'topbar' },
        h('span', { class: 'collapse-btn', onclick: function () { sidebar.classList.toggle('hide'); } }, '☰'),
        h('span', { class: 'topbar-title' }, pageTitle),
        h('div', { class: 'topbar-right' },
          h('span', { class: 'todo-bell-host' }),
          h('button', { class: 'topbar-user', type: 'button', 'aria-label': (u.display_name || u.username) + '，进入个人中心',
            onclick: function () { if (location.hash !== '#/sys/profile') location.hash = '#/sys/profile'; } },
            u.display_name || u.username,
            h('span', { class: 'topbar-user-tip' }, '进入个人中心')))),
      view);
    app.appendChild(h('div', { class: 'layout' }, sidebar, main));
    if (menuScroll) menuEl.scrollTop = menuScroll;
    refreshTodoBell();
    const parts = route.split('/');
    try {
      if (parts[0] === 'doc' && parts[1] === 'edit') {
        Pages['doc/edit'](view, { type: parts[2], id: parts[3] });
      } else if (Pages[route]) {
        Pages[route](view);
      } else {
        view.appendChild(h('div', { class: 'page-card' }, h('div', { class: 'empty' }, '页面不存在：' + route)));
      }
    } catch (e) {
      view.appendChild(h('div', { class: 'page-card' }, h('div', { class: 'empty' }, '页面加载出错：' + e.message)));
    }
  }
  function homeRoute(list) {
    if (routeAllowed('doc/purchase')) return 'doc/purchase';
    return firstRoute(list);
  }
  async function boot() {
    try {
      window.CURRENT_USER = await apiGet('/api/auth/me');
    } catch (e) { return; }
    const fresh = sessionStorage.getItem('appVisit') !== '1';
    sessionStorage.setItem('appVisit', '1');
    if (fresh) {
      sessionStorage.removeItem('openGroups');
      const home = '#/' + homeRoute(allowedMenu(MENU));
      if (location.hash !== home) {
        location.replace(location.pathname + location.search + home);
        return;
      }
    }
    render();
  }
  window.addEventListener('hashchange', function () { if (window.CURRENT_USER) render(); });
  window.appRender = function () { if (window.CURRENT_USER) render(); };
  boot();
})();
