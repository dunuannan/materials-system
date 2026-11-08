'use strict';
/* 单据列表辅助：行操作 / 查看弹窗 / 批量作废 / 导出 */
(function () {

  window.docRowActions = function (row, type, act) {
    const links = [h('a', { class: 'link', onclick: function () { openDocView(row, type); } }, '查看')];
    const own = P.owns(row);
    if (row.can_review) {
      links.push(h('a', { class: 'link', onclick: function () { openReview(row, function () { return act(row, 'reload'); }); } }, '审批'));
    }
    if (P.canCreate() && own) {
      if (row.status === 'draft' || row.status === 'rejected') {
        links.push(h('a', { class: 'link', onclick: function () { location.hash = '#/doc/edit/' + type + '/' + row.id; } }, '编辑'));
        links.push(h('a', { class: 'link', onclick: function () { act(row, 'submit'); } }, '提交'));
      }
      if (row.status === 'pending') {
        links.push(h('a', { class: 'link', onclick: function () { act(row, 'withdraw'); } }, '撤回'));
      }
    }
    if ((own || P.isAdmin()) && (row.status === 'draft' || row.status === 'pending' || row.status === 'rejected')) {
      links.push(h('a', { class: 'link red', onclick: function () { act(row, 'void'); } }, '作废'));
    }
    if ((own || P.isAdmin()) && (row.status === 'draft' || row.status === 'rejected' || row.status === 'voided')) {
      links.push(h('a', { class: 'link red', onclick: function () { act(row, 'del'); } }, '删除'));
    }
    return links;
  };

  window.openDocView = async function (row, type) {
    const c = DOC_CFG[type];
    let data;
    try { data = await apiGet('/api/docs/' + row.id); }
    catch (e) { toast(e.message, 'error'); return; }
    const d = data.doc, items = data.items;
    const info = [
      ['单据编号', d.doc_no], ['审核状态', null],
      [c.applicantLabel, d.applicant || '-'], [c.unitLabel, d.dept || '-'],
      ['联系方式', d.contact || '-'], [c.dateLabel, d.doc_date || '-']
    ];
    if (c.showWarehouse) info.push(['所属仓库', d.warehouse_name || '-']);
    if (c.showVendor) info.push(['销售商', d.vendor_name || '-']);
    if (c.timeLabel) info.push([c.timeLabel, d.act_time || '-']);
    if (d.type === 'borrow') info.push(['应还日期', d.due_date || '-']);
    const sources = [];
    items.forEach(function (di) {
      if (di.origin_doc_no && sources.indexOf(di.origin_doc_no) < 0) sources.push(di.origin_doc_no);
    });
    if (!sources.length && d.source_doc_no) sources.push(d.source_doc_no);
    if (sources.length) info.push(['来源采购单', sources.join('、')]);
    info.push(['备注', d.remark || '-'], ['合计数量', String(d.total_qty)], ['合计金额', '¥' + money(d.total_amount)]);
    const grid = h('div', { class: 'info-grid' }, info.map(function (r2) {
      return h('div', { class: 'form-item' + (r2[0] === '备注' ? ' form-span' : '') }, h('label', { class: 'form-label' }, r2[0]),
        h('div', { class: 'form-ctrl' }, r2[1] === null ? statusTag(d.status) : String(r2[1])));
    }));
    const it = h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, ['行号', '物品分类', '物品名称', '规格', '型号', '单位', '单价', '数量', '金额'].map(function (x) { return h('th', {}, x); }))),
      h('tbody', {}, items.length ? items.map(function (di, i) {
        return h('tr', {}, h('td', {}, String(i + 1)), h('td', {}, di.category_name || ''), h('td', {}, di.item_name || ''),
          h('td', {}, di.spec || ''), h('td', {}, di.model || ''), h('td', {}, di.unit || ''),
          h('td', { class: 'num' }, money(di.unit_price)), h('td', { class: 'num' }, String(di.qty)),
          h('td', { class: 'num' }, money(di.amount)));
      }) : h('tr', {}, h('td', { colspan: 9 }, h('div', { class: 'empty' }, '无明细')))));
    const flow = data.flow || { steps: [], history: [] };
    const stepLine = flow.steps.length
      ? h('div', { class: 'steps', style: 'margin:8px 0 12px;' }, flow.steps.map(function (s, i) {
        return [i ? h('span', { class: 'step-line' }) : null, h('div', { class: 'step ' + (s.state === 'done' ? 'done' : s.state === 'cur' ? 'cur' : '') }, h('span', { class: 'dot' }), s.seq + '.' + s.name)];
      }))
      : null;
    const hist = h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, ['时间', '步骤', '动作', '审批人', '意见'].map(function (x) { return h('th', {}, x); }))),
      h('tbody', {}, (flow.history || []).length ? flow.history.map(function (r) {
        return h('tr', {}, h('td', {}, r.acted_at || ''), h('td', {}, r.step_name || ''),
          h('td', {}, r.action === 'approve' ? '通过' : '退回'), h('td', {}, r.actor_name || ''), h('td', {}, r.comment || ''));
      }) : h('tr', {}, h('td', { colspan: 5 }, h('div', { class: 'empty' }, '还没有审批记录')))));
    openDialog({ title: '查单据 / 查明细 - ' + d.doc_no, width: 720,
      body: h('div', {}, grid, stepLine, h('div', { class: 'card-title', style: 'margin-top:8px;' }, '审批记录'), hist, h('div', { style: 'margin-top:10px;' }, it)) });
  };

  window.openReview = function (row, reload) {
    const comment = h('textarea', { class: 'input', rows: 3, placeholder: '请填写审批意见' });
    const dlg = openDialog({
      title: '审批 - ' + (row.doc_no || ''), width: 460,
      body: h('div', {}, h('div', { class: 'notice' }, '当前步骤：' + (row.current_step || '审批')), comment),
      footer: [
        h('button', { class: 'btn', onclick: function () { dlg.close(); } }, '取消'),
        h('button', { class: 'btn btn-danger-plain', onclick: function () { send('reject'); } }, '退回'),
        h('button', { class: 'btn btn-primary', onclick: function () { send('approve'); } }, '通过')
      ]
    });
    async function send(action) {
      const text = comment.value.trim();
      if (!text) { toast('请填写审批意见', 'error'); comment.focus(); return; }
      try {
        const r = await apiPost('/api/docs/' + row.id + '/review', { action: action, comment: text });
        const msg = r.status === 'approved' ? '审批完成，单据已办结'
          : r.status === 'rejected' ? '已退回起草人'
          : (action === 'approve' ? '已通过，进入「' + (r.step || '下一步') + '」' : '已退回上一步「' + (r.step || '') + '」');
        toast(msg); dlg.close(); if (reload) await reload();
        if (window.refreshTodoBell) window.refreshTodoBell();
      } catch (e) { toast(e.message, 'error'); }
    }
  };

  window.docVoidChecked = async function (tbl, reload) {
    const ids = tbl.getChecked();
    if (!ids.length) { toast('请先勾选要作废的单据', 'error'); return; }
    if (!(await confirmBox('确定作废选中的 ' + ids.length + ' 张单据吗？'))) return;
    let okN = 0, errN = 0, lastErr = '';
    for (const id of ids) {
      try { await apiPost('/api/docs/' + id + '/void'); okN++; } catch (e) { errN++; lastErr = e.message; }
    }
    toast('作废完成：成功 ' + okN + ' 张' + (errN ? '，失败 ' + errN + ' 张（' + lastErr + '）' : ''), errN ? 'error' : undefined);
    await reload();
  };

  window.docExport = function (tbl, type, rows) {
    const c = DOC_CFG[type];
    const headers = [c.noLabel, c.applicantLabel, c.unitLabel, c.dateLabel];
    if (c.timeLabel) headers.push(c.timeLabel);
    if (type === 'borrow') headers.push('应还日期');
    headers.push('合计数量', '合计金额', '审核状态');
    if (type === 'purchase') headers.push('入库');
    headers.push('生成日期');
    downloadCsv(c.title + '.csv', headers,
      (rows || tbl.state.data).map(function (r) {
        const line = [r.doc_no, r.applicant, r.dept, r.doc_date];
        if (c.timeLabel) line.push(r.act_time || '');
        if (type === 'borrow') line.push(r.due_date || '');
        line.push(r.total_qty, r.total_amount, ST_LABEL[r.status] || r.status);
        if (type === 'purchase') line.push(r.inbound_done ? '已入库' : '');
        line.push(r.created_at);
        return line;
      }));
  };
})();
