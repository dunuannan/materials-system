'use strict';
/* 单据列表页：购置计划/入库/领用/借用/退还 */
(function () {
  window.Pages = window.Pages || {};

  function docListPage(type) {
    const c = DOC_CFG[type];
    return async function (view) {
      const chips = {};
      ST_ORDER.forEach(function (s) { chips[s] = { on: true, cnt: 0 }; });
      const card1 = h('div', { class: 'page-card' });
      const card2 = h('div', { class: 'page-card' });
      view.appendChild(card1); view.appendChild(card2);

      async function act(row, action) {
        try {
          if (action === 'submit') {
            if (!(await confirmBox('确定提交「' + row.doc_no + '」进入审核流程吗？'))) return;
            await apiPost('/api/docs/' + row.id + '/submit'); toast('已提交审核');
          } else if (action === 'withdraw') {
            if (!(await confirmBox('确定撤回「' + row.doc_no + '」吗？撤回后可修改重新提交。'))) return;
            await apiPost('/api/docs/' + row.id + '/withdraw'); toast('已撤回');
          } else if (action === 'void') {
            if (!(await confirmBox('确定作废「' + row.doc_no + '」吗？作废后不可恢复。'))) return;
            await apiPost('/api/docs/' + row.id + '/void'); toast('已作废');
          } else if (action === 'del') {
            if (!(await confirmBox('确定删除「' + row.doc_no + '」吗？'))) return;
            await apiDel('/api/docs/' + row.id); toast('已删除');
          } else if (action !== 'reload') {
            await apiPost('/api/docs/' + row.id + '/review', { action: action });
            toast(action === 'approve' ? '审批通过' : '已退回');
          }
          await reload();
        } catch (e) { toast(e.message, 'error'); }
      }

      const columns = [
        { label: '行号', width: 52, render: function (r, i) { return i; } },
        { label: c.noLabel, key: 'doc_no', width: 128 },
        { label: c.applicantLabel, key: 'applicant', width: 84 }
      ];
      if (c.showContact) columns.push({ label: '联系方式', key: 'contact', width: 108 });
      columns.push({ label: c.unitLabel, key: 'dept', width: 108 });
      if (c.showWarehouse) columns.push({ label: '所属仓库', key: 'warehouse_name', width: 118 });
      if (c.showVendor) columns.push({ label: '销售商', key: 'vendor_name', width: 118 });
      columns.push({ label: '归属部门', key: 'creator_dept_name', width: 96 });
      columns.push({ label: c.dateLabel, key: 'doc_date', width: 96 });
      if (c.timeLabel) columns.push({ label: c.timeLabel, key: 'act_time', width: 148 });
      if (type === 'borrow') columns.push({ label: '应还日期', key: 'due_date', width: 100 });
      columns.push(
        { label: '合计数量', key: 'total_qty', cls: 'num', width: 84 },
        { label: '合计金额', cls: 'num', width: 90, render: function (r) { return money(r.total_amount); } },
        { label: '生成日期', key: 'created_at', width: 150 },
        { label: '审核状态', width: 88, render: function (r) { return statusTag(r.status); } },
        { label: '当前步骤', width: 100, render: function (r) {
          if (r.status === 'approved') return '办结';
          return r.current_step || '-';
        } });
      if (type === 'purchase') columns.push({ label: '入库', width: 84, render: function (r) {
        return r.inbound_done ? h('span', { class: 'tag tag-blue' }, '已入库') : '-';
      } });
      columns.push({ label: '操作', cls: 'ops', render: function (row) { return docRowActions(row, type, act); } });

      const tbl = makeTable({ selectable: true, serverPaging: true, columns: columns, fetch: fetchRows });
      card2.appendChild(h('div', { class: 'card-title' }, c.listTitle));
      card2.appendChild(tbl.el);

      const searchNo = h('input', { class: 'input', placeholder: c.noLabel });
      const searchApp = h('input', { class: 'input', placeholder: c.applicantLabel });
      function runSearch() { tbl.setQuery({ no: searchNo.value.trim(), applicant: searchApp.value.trim() }); }
      searchNo.addEventListener('keydown', function (e) { if (e.key === 'Enter') runSearch(); });
      searchApp.addEventListener('keydown', function (e) { if (e.key === 'Enter') runSearch(); });
      card1.appendChild(h('div', { class: 'search-bar' },
        h('div', { class: 'search-item' }, h('span', { class: 's-label' }, c.noLabel + ':'), searchNo),
        h('div', { class: 'search-item' }, h('span', { class: 's-label' }, c.applicantLabel + ':'), searchApp),
        h('button', { class: 'btn btn-primary', onclick: runSearch }, '查询')));
      const chipsBox = h('div', { class: 'chips' });
      card1.appendChild(chipsBox);
      card1.appendChild(h('div', { class: 'toolbar' },
        P.canCreate() ? h('button', { class: 'btn btn-primary', onclick: function () { location.hash = '#/doc/edit/' + type + '/new'; } }, '⊕ ' + c.newLabel) : null,
        P.canCreate() ? h('button', { class: 'btn btn-danger-plain', onclick: function () { docVoidChecked(tbl, reload); } }, '作废') : null,
        h('button', { class: 'btn', onclick: async function () {
          try { docExport(tbl, type, await fetchRows(tbl.state.query)); } catch (e) { toast(e.message, 'error'); }
        } }, '导出')));
      card1.appendChild(h('div', { class: 'notice' }, c.note));

      async function fetchRows(q, paging) {
        const params = ['type=' + type];
        if (q && q.no) params.push('no=' + encodeURIComponent(q.no));
        if (q && q.applicant) params.push('applicant=' + encodeURIComponent(q.applicant));
        const on = ST_ORDER.filter(function (s) { return chips[s].on; });
        params.push('statuses=' + encodeURIComponent(on.join(',')));
        if (paging) params.push('page=' + paging.page, 'size=' + paging.size);
        return apiGet('/api/docs?' + params.join('&'));
      }
      async function reload() { await Promise.all([tbl.refresh(), loadCounts()]); }
      async function loadCounts() {
        const m = await apiGet('/api/docs/counts?type=' + type);
        ST_ORDER.forEach(function (s) { chips[s].cnt = m[s] || 0; });
        renderChips();
      }
      function renderChips() {
        chipsBox.innerHTML = '';
        chipsBox.appendChild(h('span', { class: 's-label' }, '审核状态:'));
        chipsBox.appendChild(h('span', { class: 'chip-hint' }, '数字为你能查看的单据，勾选后筛选列表'));
        ST_ORDER.forEach(function (s) {
          const cb = h('input', { type: 'checkbox', checked: chips[s].on, onchange: function () {
            chips[s].on = cb.checked; tbl.setQuery({});
          } });
          chipsBox.appendChild(h('label', { class: 'chip' + (chips[s].on ? ' on' : '') }, cb, ST_LABEL[s],
            h('span', { class: 'cnt cnt-' + s + (chips[s].cnt ? '' : ' zero') }, String(chips[s].cnt))));
        });
      }
      await reload();
    };
  }

  ['purchase', 'inbound', 'lend', 'borrow', 'return'].forEach(function (t) {
    Pages['doc/' + t] = docListPage(t);
  });
})();
