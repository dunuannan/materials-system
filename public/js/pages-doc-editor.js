'use strict';
/* 单据编辑页 */
(function () {
  window.Pages = window.Pages || {};

  Pages['doc/edit'] = async function (view, params) {
    const type = params.type;
    const hd = EDITOR_HEAD[type];
    const me = P.user();
    let data, doc, items;
    if (params.id === 'new') {
      doc = { id: null, doc_no: '未保存', status: 'draft', type: type,
        applicant: (me && (me.display_name || me.username)) || '',
        creator_dept_name: (me && me.dept && me.dept !== '-') ? me.dept : '未分配部门',
        contact: '', doc_date: todayStr(), remark: '', act_time: '', due_date: '',
        warehouse_id: null, vendor_id: null, total_qty: 0, total_amount: 0, created_by: me && me.id };
      items = [];
      data = { flow: null };
    } else {
      data = await apiGet('/api/docs/' + params.id);
      doc = data.doc;
      items = data.items;
    }
    const editable = (doc.status === 'draft' || doc.status === 'rejected') && P.canCreate() && P.owns(doc);
    const titleEl = h('span', { class: 'title' }, hd.docTitle + '（' + doc.doc_no + '）');

    view.appendChild(h('div', { class: 'doc-head-bar' },
      titleEl,
      h('span', { style: 'margin-left:10px;' }, statusTag(doc.status)),
      h('span', { style: 'margin-left:auto;' },
        h('button', { class: 'btn', onclick: function () { location.hash = '#/doc/' + type; } }, '返回列表'))));

    function step(name, cls) { return h('div', { class: 'step ' + cls }, h('span', { class: 'dot' }), name); }
    const flowSteps = data.flow && data.flow.steps ? data.flow.steps : [];
    let stepBar;
    if (flowSteps.length) {
      const parts = [step('起草', doc.status === 'draft' || doc.status === 'rejected' ? 'cur' : 'done')];
      flowSteps.forEach(function (s) {
        parts.push(h('span', { class: 'step-line' }));
        parts.push(step(s.name, s.state === 'done' ? 'done' : s.state === 'cur' ? 'cur' : ''));
      });
      parts.push(h('span', { class: 'step-line' }));
      parts.push(step(doc.status === 'voided' ? '已作废' : '办结', doc.status === 'approved' ? 'cur done' : (doc.status === 'voided' ? 'bad' : '')));
      stepBar = h('div', { class: 'steps' }, parts);
    } else {
      const stc = { draft: ['cur', '', '', ''], rejected: ['cur', '', '', ''],
        pending: ['done', 'cur', '', ''], approved: ['done', 'done', 'done', 'cur done'],
        voided: ['', '', '', 'bad'] }[doc.status] || ['', '', '', ''];
      stepBar = h('div', { class: 'steps' },
        step('起草', stc[0]), h('span', { class: 'step-line' }),
        step('提交审核', stc[1]), h('span', { class: 'step-line' }),
        step('审批', stc[2]), h('span', { class: 'step-line' }),
        step(doc.status === 'voided' ? '已作废' : '归档', stc[3]));
    }
    view.appendChild(h('div', { class: 'page-card' }, stepBar));

    const warehouses = type === 'inbound' ? await apiGet('/api/warehouses') : [];
    const vendors = (type === 'purchase' || type === 'inbound') ? await apiGet('/api/vendors') : [];
    const fApplicant = formField({ label: hd.applicant, value: doc.applicant || (me && (me.display_name || me.username)) || '' });
    const fDept = formField({ label: hd.dept, value: doc.creator_dept_name || '未分配部门' });
    fDept.input.readOnly = true;
    fDept.input.disabled = true;
    const fContact = formField({ label: '联系方式', value: doc.contact || '' });
    const fDate = formField({ label: hd.date || '申请日期', type: 'date', value: doc.doc_date || todayStr() });
    let fWh = null, fVendor = null, fActTime = null, fDue = null;
    if (type === 'inbound') {
      fWh = formField({ label: '所属仓库', type: 'warehouse', required: true, placeholder: '请选择所属仓库',
        options: warehouses.map(function (w) { return { value: String(w.id), label: w.code + ' - ' + w.name }; }),
        value: doc.warehouse_id ? String(doc.warehouse_id) : '' });
    }
    if (type === 'purchase' || type === 'inbound') {
      fVendor = formField({ label: '销售商', type: 'select', placeholder: '未指定',
        options: vendors.map(function (v) {
          return { value: String(v.id), label: v.code + ' - ' + v.name };
        }),
        value: doc.vendor_id ? String(doc.vendor_id) : '' });
    }
    if (EDITOR_TIME_LABEL[type]) {
      fActTime = formField({ label: EDITOR_TIME_LABEL[type], type: 'datetime-local',
        value: (doc.act_time || '').replace(' ', 'T').slice(0, 16) });
    }
    if (type === 'borrow') fDue = formField({ label: '应还日期', type: 'date', value: doc.due_date || '' });
    const fRemark = formField({ label: '备注', type: 'textarea', value: doc.remark || '' });
    const headFields = [fApplicant, fDept, fContact, fDate];
    if (fWh) headFields.push(fWh);
    if (fVendor) headFields.push(fVendor);
    if (fActTime) headFields.push(fActTime);
    if (fDue) headFields.push(fDue);
    headFields.push(fRemark);
    fRemark.classList.add('form-span');
    if (!editable) headFields.forEach(function (f) { if (f.input) f.input.disabled = true; });
    view.appendChild(h('div', { class: 'page-card' }, h('div', { class: 'card-title' }, '单据信息'),
      h('div', { class: 'form-grid' }, headFields)));

    async function collectHeader() {
      const b = { applicant: fApplicant.getValue(), contact: fContact.getValue(),
        doc_date: fDate.getValue(), remark: fRemark.getValue() };
      if (fWh) b.warehouse_id = fWh.getValue();
      if (fVendor) b.vendor_id = fVendor.getValue() || null;
      if (fActTime) b.act_time = fActTime.getValue().replace('T', ' ');
      if (fDue) b.due_date = fDue.getValue();
      return b;
    }
    function rememberDoc(id, docNo) {
      doc.id = id;
      doc.doc_no = docNo;
      titleEl.textContent = hd.docTitle + '（' + docNo + '）';
      history.replaceState(null, '', location.pathname + location.search + '#/doc/edit/' + type + '/' + id);
    }
    async function saveDoc(silent) {
      try {
        const header = await collectHeader();
        if (!doc.id) {
          const r = await apiPost('/api/docs', Object.assign({ type: type }, header));
          rememberDoc(r.id, r.doc_no);
        } else {
          await apiPut('/api/docs/' + doc.id, header);
        }
        if (!silent) toast('单据已保存');
        return true;
      } catch (e) { toast(e.message, 'error'); return false; }
    }
    async function submitDoc() {
      if (!(await confirmBox('提交后进入审核流程，确定提交审核吗？'))) return;
      if (!(await saveDoc(true))) return;
      try {
        await apiPost('/api/docs/' + doc.id + '/submit');
        toast('已提交审核');
        location.hash = '#/doc/' + type;
      } catch (e) { toast(e.message, 'error'); }
    }

    async function addItem(b) {
      try {
        if (!(await saveDoc(true))) return;
        await apiPost('/api/docs/' + doc.id + '/items', b);
        await reloadItems();
      } catch (e) { toast(e.message, 'error'); }
    }
    const detailOps = [];
    if (type === 'inbound') {
      detailOps.push({ label: '提取采购单', fn: function () {
        openExtractPicker({ onExtract: async function (docNo) {
          try {
            if (!(await saveDoc(true))) return;
            const r2 = await apiPost('/api/docs/' + doc.id + '/extract', { source_doc_no: docNo });
            toast('已提取 ' + r2.count + ' 条明细');
            await reloadItems();
          } catch (e) { toast(e.message, 'error'); }
        } });
      } });
    }
    if (type === 'purchase' || type === 'inbound') {
      detailOps.push({ label: '添加明细', fn: function () {
        openItemPicker({ shelf: type === 'inbound', onAdd: addItem });
      } });
    }
    if (type === 'lend' || type === 'borrow') {
      detailOps.push({ label: '添加明细', fn: function () { openStockPicker({ onAdd: addItem }); } });
    }
    if (type === 'return') {
      detailOps.push({ label: '添加明细', fn: function () { openReturnPicker({ onAdd: addItem }); } });
    }

    const itemsBox = h('div');
    async function reloadItems() {
      const latest = await apiGet('/api/docs/' + doc.id);
      doc.total_qty = latest.doc.total_qty;
      doc.total_amount = latest.doc.total_amount;
      doc.source_doc_no = latest.doc.source_doc_no;
      items.splice(0, items.length);
      latest.items.forEach(function (it) { items.push(it); });
      docEditorItems(itemsBox, { doc: doc, items: items, type: type, editable: editable });
    }
    docEditorItems(itemsBox, { doc: doc, items: items, type: type, editable: editable });

    view.appendChild(h('div', { class: 'page-card' },
      h('div', { class: 'card-title' }, '单据明细', editable ? dropdownBtn('操作明细', detailOps) : null),
      itemsBox,
      h('div', { style: 'margin-top:12px;' },
        editable ? dropdownBtn('操作单据', [
          { label: '保存单据', fn: function () { saveDoc(); } },
          { label: '提交审核', fn: submitDoc },
          { label: '返回列表', fn: function () { location.hash = '#/doc/' + type; } }
        ]) : h('span', { class: 's-label' }, '单据已提交，只有撤回或退回后才能修改。'),
        editable ? h('button', { class: 'btn btn-primary', style: 'margin-left:10px;', onclick: submitDoc }, '提交审核') : null)));
  };
})();
