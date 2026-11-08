'use strict';
/* 单据编辑器辅助：明细表格渲染 / 下拉操作按钮 */
(function () {

  if (!window.__ddBound) {
    window.__ddBound = true;
    document.addEventListener('click', function () {
      document.querySelectorAll('.dd-menu.open').forEach(function (m) { m.classList.remove('open'); });
    });
  }
  window.dropdownBtn = function (label, ops) {
    const menu = h('div', { class: 'dd-menu' }, ops.map(function (x) {
      return h('div', { class: 'dd-item', onclick: function () { menu.classList.remove('open'); x.fn(); } }, x.label);
    }));
    return h('span', { class: 'dd' },
      h('button', { class: 'btn btn-primary', onclick: function (e) {
        e.stopPropagation(); menu.classList.toggle('open');
      } }, label + ' ▾'), menu);
  };

  /* 同一输入框的保存按顺序排队，避免连点时后发的请求先写入 */
  function bindCellSave(inp, r, key, onSaved) {
    let chain = Promise.resolve();
    inp.addEventListener('change', function () {
      const value = inp.value;
      chain = chain.then(async function () {
        const b = {}; b[key] = value;
        try {
          await apiPut('/api/doc-items/' + r.id, b);
          if (onSaved) onSaved(r, key, value);
        } catch (e) { toast(e.message, 'error'); }
      });
    });
  }

  function cellNum(r, key, isMoney, editable, onSaved) {
    if (!editable) return h('td', { class: 'num' }, isMoney ? money(r[key]) : String(r[key] === null || r[key] === undefined ? '' : r[key]));
    const inp = h('input', { class: 'input', type: 'number', style: 'width:80px;',
      value: r[key] === null || r[key] === undefined ? '' : String(r[key]) });
    bindCellSave(inp, r, key, onSaved);
    return h('td', {}, inp);
  }

  function cellDate(r, key, editable, onSaved) {
    if (!editable) return h('td', {}, r[key] || '');
    const inp = h('input', { class: 'input', type: 'date', style: 'width:130px;', value: r[key] || '' });
    bindCellSave(inp, r, key, onSaved);
    return h('td', {}, inp);
  }

  /* 渲染明细表到 box */
  window.docEditorItems = function (box, ctx) {
    const doc = ctx.doc, items = ctx.items, type = ctx.type, editable = ctx.editable;
    box.innerHTML = '';
    const head = (type === 'return' ? ['来源单号'] : []).concat(
      ['行号', '物品分类', '物品名称', '规格', '型号', '单位']);
    if (type === 'purchase' || type === 'inbound') head.push('单价');
    head.push('数量');
    if (type === 'inbound') { head.push('生产日期'); head.push('保质期(天)'); }
    if (type === 'borrow') head.push('应还日期');
    head.push('金额');
    if (editable) head.push('操作');
    const headTr = h('tr', {}, head.map(function (x) { return h('th', {}, x); }));
    const amountCell = {};
    const sumQty = h('span', { class: 'sum-chip' }, '');
    const sumAmt = h('span', { class: 'sum-chip' }, '');
    function writeSums() {
      sumQty.textContent = '合计数量: ' + doc.total_qty;
      sumAmt.textContent = '合计金额: ¥' + money(doc.total_amount);
    }
    writeSums();
    /* 改单元格只更新本行金额和合计，不重绘整页 */
    function onSaved(r, key, raw) {
      if (key === 'qty') r.qty = Number(raw);
      else if (key === 'unit_price') { if (raw !== '') r.unit_price = Number(raw); }
      else if (key === 'shelf_life') { r.shelf_life = raw === '' ? null : Number(raw); return; }
      else if (key === 'product_date') { r.product_date = raw || ''; return; }
      else return;
      r.amount = Math.round(Number(r.unit_price) * Number(r.qty) * 100) / 100;
      if (amountCell[r.id]) amountCell[r.id].textContent = money(r.amount);
      let qty = 0, amt = 0;
      items.forEach(function (it) {
        qty += Number(it.qty) || 0;
        amt += Number(it.amount) || 0;
      });
      doc.total_qty = qty;
      doc.total_amount = Math.round(amt * 100) / 100;
      writeSums();
    }
    const trs = items.map(function (r, i) {
      const tds = [];
      const amtTd = h('td', { class: 'num' }, money(r.amount));
      amountCell[r.id] = amtTd;
      if (type === 'return') tds.push(h('td', {}, r.origin_doc_no || '-'));
      tds.push(h('td', {}, String(i + 1)), h('td', {}, r.category_name || ''), h('td', {}, r.item_name || ''),
        h('td', {}, r.spec || ''), h('td', {}, r.model || ''), h('td', {}, r.unit || ''));
      if (type === 'purchase' || type === 'inbound') tds.push(cellNum(r, 'unit_price', true, editable, onSaved));
      tds.push(cellNum(r, 'qty', false, editable, onSaved));
      if (type === 'inbound') { tds.push(cellDate(r, 'product_date', editable, onSaved), cellNum(r, 'shelf_life', false, editable, onSaved)); }
      if (type === 'borrow') tds.push(h('td', {}, r.due_date || doc.due_date || '-'));
      tds.push(amtTd);
      if (editable) tds.push(h('td', {}, h('a', { class: 'link red', onclick: async function () {
        if (!(await confirmBox('删除明细「' + (r.item_name || '') + '」？'))) return;
        try { await apiDel('/api/doc-items/' + r.id); window.appRender(); }
        catch (e) { toast(e.message, 'error'); }
      } }, '删除')));
      return h('tr', {}, tds);
    });
    box.appendChild(h('div', { class: 'tbl-wrap' },
      h('table', { class: 'tbl' }, h('thead', {}, headTr), h('tbody', {}, trs))));
    if (!items.length) box.appendChild(h('div', { class: 'empty' }, '暂无明细，请通过【操作明细】添加'));
    box.appendChild(h('div', { class: 'tbl-foot' }, sumQty, sumAmt));
  };
})();
