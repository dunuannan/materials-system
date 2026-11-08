'use strict';
/* 通用表格组件：分页 + 可选列 + 合计透出 */
(function () {
  window.makeTable = function (cfg) {
    const state = { page: 1, size: cfg.pageSize || 20, query: {}, data: [], total: 0, totals: null, checked: new Set() };
    const thead = h('thead', {}, h('tr', {},
      (cfg.selectable ? [h('th', { style: 'width:34px;' }, '')] : []).concat(
        cfg.columns.map(function (c) { return h('th', { style: c.width ? 'width:' + c.width + 'px' : '' }, c.label); }))));
    const tbody = h('tbody');
    const table = h('table', { class: 'tbl' }, thead, tbody);
    const info = h('span');
    const pageBox = h('span', { class: 'pager' });
    const root = h('div', {},
      h('div', { class: 'tbl-wrap' }, table),
      h('div', { class: 'tbl-foot' }, info, h('span', { class: 'spacer' }), pageBox));

    function pageData() {
      if (cfg.serverPaging) return state.data;
      const start = (state.page - 1) * state.size;
      return state.data.slice(start, start + state.size);
    }

    function renderBody() {
      tbody.innerHTML = '';
      state.checked.clear();
      const rows = pageData();
      if (!rows.length) {
        tbody.appendChild(h('tr', {}, h('td', { colspan: cfg.columns.length + (cfg.selectable ? 1 : 0) },
          h('div', { class: 'empty' }, '暂无数据'))));
      } else {
        rows.forEach(function (row, i) {
          const tds = [];
          if (cfg.selectable) {
            const cb = h('input', { type: 'checkbox', onchange: function () {
              if (cb.checked) state.checked.add(row.id); else state.checked.delete(row.id);
              if (cfg.onSelectionChange) cfg.onSelectionChange(Array.from(state.checked));
            } });
            tds.push(h('td', {}, cb));
          }
          cfg.columns.forEach(function (c) {
            const v = c.render ? c.render(row, (state.page - 1) * state.size + i + 1)
              : (row[c.key] === null || row[c.key] === undefined ? '' : row[c.key]);
            let cls = c.cls || '';
            if (c.label === '操作' && cls.indexOf('ops') < 0) cls = (cls + ' ops').trim();
            tds.push(h('td', { class: cls }, v));
          });
          tbody.appendChild(h('tr', {}, tds));
        });
      }
      renderFoot();
    }

    function renderFoot() {
      const total = cfg.serverPaging ? state.total : state.data.length;
      const pages = Math.max(1, Math.ceil(total / state.size));
      if (state.page > pages) state.page = pages;
      info.textContent = '共有 ' + total + ' 条数据';
      pageBox.innerHTML = '';
      pageBox.appendChild(h('button', { disabled: state.page <= 1,
        onclick: function () { state.page--; if (cfg.serverPaging) refresh(); else renderBody(); } }, '<'));
      const startP = Math.max(1, Math.min(state.page - 2, pages - 4));
      for (let p = startP; p <= Math.min(pages, startP + 4); p++) {
        (function (pp) {
          pageBox.appendChild(h('button', { class: pp === state.page ? 'cur' : '',
            onclick: function () { state.page = pp; if (cfg.serverPaging) refresh(); else renderBody(); } }, String(pp)));
        })(p);
      }
      pageBox.appendChild(h('button', { disabled: state.page >= pages,
        onclick: function () { state.page++; if (cfg.serverPaging) refresh(); else renderBody(); } }, '>'));
    }

    async function refresh() {
      const data = await cfg.fetch(state.query, { page: state.page, size: state.size });
      if (Array.isArray(data)) { state.data = data; state.totals = null; }
      else { state.data = data.rows || []; state.totals = data.totals || null; state.total = data.total || 0; }
      if (cfg.serverPaging && state.page > 1 && state.data.length === 0) { state.page = Math.max(1, Math.ceil(state.total / state.size)); return refresh(); }
      renderBody();
      if (cfg.onLoaded) cfg.onLoaded(state);
    }
    function setQuery(q) { state.query = Object.assign({}, state.query, q); state.page = 1; return refresh(); }
    function getChecked() { return Array.from(state.checked); }
    return { el: root, refresh: refresh, setQuery: setQuery, getChecked: getChecked, state: state };
  };
})();
