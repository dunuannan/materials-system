'use strict';
/* 催还管理 / 数据查询（入库·领用·借用·退还）/ 单据查询入口 */
(function () {
  window.Pages = window.Pages || {};

  Pages['report/overdue'] = async function (view) {
    const card = h('div', { class: 'page-card' });
    view.appendChild(card);
    card.appendChild(h('div', { class: 'card-title' }, '催还管理'));
    card.appendChild(h('div', { class: 'notice notice-warn' }, '已审核借用单里，应还日期已过、且仍有未还数量的明细。'));
    const tbl = makeTable({
      columns: [
        { label: '行号', width: 52, render: function (r, i) { return i; } },
        { label: '借用单号', key: 'doc_no', width: 130 },
        { label: '物品名称', key: 'item_name', width: 140 },
        { label: '单位', key: 'unit', width: 56 },
        { label: '借用人', key: 'person', width: 90 },
        { label: '使用单位', key: 'dept', width: 110 },
        { label: '借用时间', key: 'act_time', width: 140 },
        { label: '应还日期', key: 'due_date', width: 100 },
        { label: '未还数量', key: 'outstanding', cls: 'num', width: 90 },
        { label: '逾期天数', width: 90, render: function (r) {
          return h('span', { class: 'tag tag-red' }, r.overdue_days + ' 天');
        } }
      ],
      fetch: function () { return apiGet('/api/overdue'); }
    });
    card.appendChild(tbl.el);
    await tbl.refresh();
  };

  function commonCols() {
    return [
      { label: '物品名称', key: 'item_name', width: 130 },
      { label: '规格', key: 'spec' }, { label: '单位', key: 'unit', width: 52 },
      { label: '数量', key: 'qty', cls: 'num', width: 70 }];
  }
  const TABS = [
    { key: 'inbound', label: '入库', cols: function () {
      return [{ label: '入库单号', key: 'doc_no', width: 130 }, { label: '入库仓库', key: 'warehouse_name', width: 110 },
        { label: '销售商', key: 'vendor_name', width: 110 }, { label: '归属部门', key: 'dept', width: 100 }]
        .concat([{ label: '物品名称', key: 'item_name', width: 130 }, { label: '规格', key: 'spec' }, { label: '单位', key: 'unit', width: 52 },
          { label: '数量', key: 'qty', cls: 'num', width: 70 },
          { label: '单价', cls: 'num', width: 80, render: function (r) { return money(r.unit_price); } },
          { label: '金额', cls: 'num', width: 90, render: function (r) { return money(r.amount); } },
          { label: '入库日期', key: 'doc_date', width: 100 }, { label: '录入人', key: 'applicant', width: 90 }]);
    } },
    { key: 'lend', label: '领用', cols: function () {
      return [{ label: '领用单号', key: 'doc_no', width: 130 }, { label: '领用人', key: 'applicant', width: 90 },
        { label: '使用单位', key: 'dept', width: 110 }].concat(commonCols(),
          [{ label: '领用时间', key: 'act_time', width: 140 }]);
    } },
    { key: 'borrow', label: '借用', cols: function () {
      return [{ label: '借用单号', key: 'doc_no', width: 130 }, { label: '借用人', key: 'applicant', width: 90 },
        { label: '使用单位', key: 'dept', width: 110 }].concat(commonCols(),
          [{ label: '借用时间', key: 'act_time', width: 140 }, { label: '应还日期', key: 'due_date', width: 100 }]);
    } },
    { key: 'return', label: '退还', cols: function () {
      return [{ label: '退还单号', key: 'doc_no', width: 130 }, { label: '退还人', key: 'applicant', width: 90 },
        { label: '退还单位', key: 'dept', width: 110 }].concat(commonCols(),
          [{ label: '退还时间', key: 'act_time', width: 140 }]);
    } }
  ];

  Pages['report/data'] = async function (view) {
    const card = h('div', { class: 'page-card' });
    view.appendChild(card);
    card.appendChild(h('div', { class: 'card-title' }, '数据查询'));
    card.appendChild(h('div', { class: 'notice' }, '按已审核单据的明细查询。超级管理员查看全部部门，资产管理员查看本部门，其他人只看自己提交的。单据本身的审核状态请到「单据查询」。'));
    const tabsBox = h('div', { class: 'tabs' });
    const bodyBox = h('div');
    card.appendChild(tabsBox); card.appendChild(bodyBox);
    let cur = TABS[0].key;
    let tbl = null;
    const kwInput = h('input', { class: 'input', placeholder: '物品名称 / 单号' });
    function colOf(key) {
      const t = TABS.find(function (x) { return x.key === key; });
      return t.cols();
    }
    function renderTab() {
      tabsBox.innerHTML = '';
      TABS.forEach(function (t) {
        tabsBox.appendChild(h('span', { class: 'tab' + (t.key === cur ? ' active' : ''),
          onclick: function () { cur = t.key; renderTab(); } }, t.label));
      });
      bodyBox.innerHTML = '';
      kwInput.placeholder = '物品名称 / 单号';
      function runSearch() { tbl.setQuery({ keyword: kwInput.value.trim() }); }
      kwInput.onkeydown = function (e) { if (e.key === 'Enter') runSearch(); };
      bodyBox.appendChild(h('div', { class: 'search-bar' },
        h('div', { class: 'search-item' }, h('span', { class: 's-label' }, '关键字:'), kwInput),
        h('button', { class: 'btn btn-primary', onclick: runSearch }, '查询')));
      tbl = makeTable({ columns: colOf(cur), fetch: function (q) {
        const p = ['type=' + cur];
        if (q && q.keyword) p.push('keyword=' + encodeURIComponent(q.keyword));
        return apiGet('/api/ledger?' + p.join('&'));
      } });
      bodyBox.appendChild(tbl.el);
      runSearch();
    }
    renderTab();
  };

  const DOC_TYPES = [
    { value: '', label: '全部' },
    { value: 'purchase', label: '购置计划' },
    { value: 'inbound', label: '入库' },
    { value: 'lend', label: '领用' },
    { value: 'borrow', label: '借用' },
    { value: 'return', label: '退还' }
  ];
  function docTypeLabel(t) {
    const hit = DOC_TYPES.find(function (x) { return x.value === t; });
    return hit ? hit.label : t;
  }

  Pages['report/docs'] = async function (view) {
    const card = h('div', { class: 'page-card' });
    view.appendChild(card);
    card.appendChild(h('div', { class: 'card-title' }, '单据查询'));
    card.appendChild(h('div', { class: 'notice' }, '按单据查看各业务单，包含未审核和已作废。明细流水请到「数据查询」。'));
    let curType = '';
    const tabsBox = h('div', { class: 'tabs' });
    const noInput = h('input', { class: 'input', placeholder: '单据编号' });
    const personInput = h('input', { class: 'input', placeholder: '经办人' });
    const statusSel = h('select', { class: 'input' },
      h('option', { value: '' }, '全部状态'),
      ST_ORDER.map(function (s) { return h('option', { value: s }, ST_LABEL[s]); }));
    let tbl = null;
    function paintTabs() {
      tabsBox.innerHTML = '';
      DOC_TYPES.forEach(function (t) {
        tabsBox.appendChild(h('span', { class: 'tab' + (t.value === curType ? ' active' : ''),
          onclick: function () { curType = t.value; paintTabs(); tbl.setQuery({}); } }, t.label));
      });
    }
    function runSearch() {
      tbl.setQuery({ no: noInput.value.trim(), applicant: personInput.value.trim(), status: statusSel.value });
    }
    noInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') runSearch(); });
    personInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') runSearch(); });
    statusSel.addEventListener('change', runSearch);
    card.appendChild(tabsBox);
    card.appendChild(h('div', { class: 'search-bar' },
      h('div', { class: 'search-item' }, h('span', { class: 's-label' }, '单号:'), noInput),
      h('div', { class: 'search-item' }, h('span', { class: 's-label' }, '经办人:'), personInput),
      h('div', { class: 'search-item' }, h('span', { class: 's-label' }, '状态:'), statusSel),
      h('button', { class: 'btn btn-primary', onclick: runSearch }, '查询')));
    tbl = makeTable({
      serverPaging: true,
      columns: [
        { label: '行号', width: 52, render: function (r, i) { return i; } },
        { label: '类型', width: 88, render: function (r) { return docTypeLabel(r.type); } },
        { label: '单据编号', key: 'doc_no', width: 130 },
        { label: '经办人', key: 'applicant', width: 90 },
        { label: '单位/部门', key: 'dept', width: 110 },
        { label: '单据日期', key: 'doc_date', width: 100 },
        { label: '业务时间', key: 'act_time', width: 140 },
        { label: '合计数量', key: 'total_qty', cls: 'num', width: 84 },
        { label: '合计金额', cls: 'num', width: 90, render: function (r) { return money(r.total_amount); } },
        { label: '审核状态', width: 88, render: function (r) { return statusTag(r.status); } },
        { label: '操作', cls: 'ops', width: 70, render: function (r) {
          return h('a', { class: 'link', onclick: function () { openDocView(r, r.type); } }, '查看');
        } }
      ],
      fetch: function (q, paging) {
        const params = [];
        if (curType) params.push('type=' + encodeURIComponent(curType));
        if (q && q.no) params.push('no=' + encodeURIComponent(q.no));
        if (q && q.applicant) params.push('applicant=' + encodeURIComponent(q.applicant));
        if (q && q.status) params.push('status=' + encodeURIComponent(q.status));
        if (paging) params.push('page=' + paging.page, 'size=' + paging.size);
        return apiGet('/api/docs' + (params.length ? '?' + params.join('&') : ''));
      }
    });
    card.appendChild(tbl.el);
    paintTabs();
    await tbl.refresh();
  };
})();
