'use strict';
/* 单据明细选择对话框：物品 / 库存 / 可退明细 / 采购单提取 */
(function () {

  function qtyInput(max) {
    const inp = h('input', { class: 'input', type: 'number', min: '1', value: '1', style: 'width:70px;' });
    if (max !== undefined && max !== null) inp.dataset.max = String(max);
    return inp;
  }

  function pickerList(dlg, loadFn, columns, rowRender) {
    const kw = h('input', { class: 'input', style: 'width:200px;', placeholder: '输入关键字' });
    const listBox = h('div', { class: 'tbl-wrap picker-list' });
    dlg.body.appendChild(h('div', { class: 'search-bar' }, kw,
      h('button', { class: 'btn btn-primary', onclick: function () { load(kw.value); } }, '查询')));
    dlg.body.appendChild(listBox);
    async function load(kwv) {
      const rows = await loadFn(kwv || '');
      listBox.innerHTML = '';
      const tb = h('tbody');
      if (!rows.length) tb.appendChild(h('tr', {}, h('td', { colspan: columns.length }, h('div', { class: 'empty' }, '暂无数据'))));
      rows.forEach(function (r) { tb.appendChild(rowRender(r)); });
      listBox.appendChild(h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, columns.map(function (x) { return h('th', {}, x); }))), tb));
    }
    load('');
    return { reload: function () { return load(kw.value); } };
  }

  /* 添加物品明细（购置计划 / 入库直填，shelf=是否填生产日期与保质期） */
  window.openItemPicker = function (opts) {
    const dlg = openDialog({ title: '添加明细 - 选择物品', width: 740, body: h('div') });
    pickerList(dlg,
      function (kw) { return apiGet('/api/items?keyword=' + encodeURIComponent(kw)); },
      opts.shelf ? ['物品编号', '物品分类', '物品名称', '规格', '单位', '单价', '数量', '生产日期', '保质期(天)', '']
                 : ['物品编号', '物品分类', '物品名称', '规格', '单位', '单价', '数量', ''],
      function (r) {
        const q = qtyInput();
        const row = [h('td', {}, r.code), h('td', {}, r.category_name || ''), h('td', {}, r.name),
          h('td', {}, r.spec || ''), h('td', {}, r.unit || ''), h('td', { class: 'num' }, money(r.price)), h('td', {}, q)];
        if (opts.shelf) {
          const pd = h('input', { class: 'input', type: 'date', style: 'width:130px;' });
          const sl = h('input', { class: 'input', type: 'number', style: 'width:70px;', placeholder: '天' });
          row.push(h('td', {}, pd), h('td', {}, sl));
          row.push(h('td', {}, h('a', { class: 'link', onclick: async function () {
            try { await opts.onAdd({ item_id: r.id, qty: q.value, product_date: pd.value, shelf_life: sl.value }); toast('已添加：' + r.name); }
            catch (e) { toast(e.message, 'error'); }
          } }, '添加')));
        } else {
          row.push(h('td', {}, h('a', { class: 'link', onclick: async function () {
            try { await opts.onAdd({ item_id: r.id, qty: q.value }); toast('已添加：' + r.name); }
            catch (e) { toast(e.message, 'error'); }
          } }, '添加')));
        }
        return h('tr', {}, row);
      });
  };

  /* 领用/借用：从库存选择（限可用量） */
  window.openStockPicker = function (opts) {
    const dlg = openDialog({ title: '添加明细 - 选择库存物品', width: 760, body: h('div') });
    pickerList(dlg,
      function (kw) { return apiGet('/api/stock/options?keyword=' + encodeURIComponent(kw)); },
      ['物品编号', '物品名称', '规格', '仓库', '可用量', '数量', ''],
      function (r) {
        const q = qtyInput(r.available);
        return h('tr', {}, h('td', {}, r.item_code || ''), h('td', {}, r.item_name || ''), h('td', {}, r.spec || ''),
          h('td', {}, r.warehouse_name || ''), h('td', { class: 'num' }, String(r.available)), h('td', {}, q),
          h('td', {}, h('a', { class: 'link', onclick: async function () {
            try {
              if (Number(q.value) > r.available) { toast('数量不能超过可用量 ' + r.available, 'error'); return; }
              await opts.onAdd({ item_id: r.item_id, stock_id: r.stock_id, qty: q.value });
              toast('已添加：' + r.item_name);
            } catch (e) { toast(e.message, 'error'); }
          } }, '添加')));
      });
  };

  /* 退还：从已领用/借用明细选择 */
  window.openReturnPicker = function (opts) {
    const dlg = openDialog({ title: '添加明细 - 选择需退还的物品', width: 800, body: h('div') });
    pickerList(dlg,
      function () { return apiGet('/api/returnables'); },
      ['来源单号', '类型', '物品名称', '领用/借用人', '使用单位', '数量', '已退/在途', '可退量', '本次退还', ''],
      function (r) {
        const q = qtyInput(r.outstanding);
        return h('tr', {}, h('td', {}, r.doc_no),
          h('td', {}, r.type === 'lend' ? '领用' : '借用'),
          h('td', {}, r.item_name || ''), h('td', {}, r.person || ''), h('td', {}, r.dept || ''),
          h('td', { class: 'num' }, String(r.qty)), h('td', { class: 'num' }, String(r.returned)),
          h('td', { class: 'num' }, String(r.outstanding)), h('td', {}, q),
          h('td', {}, h('a', { class: 'link', onclick: async function () {
            try {
              if (Number(q.value) > r.outstanding) { toast('退还数量不能超过可退量 ' + r.outstanding, 'error'); return; }
              await opts.onAdd({ origin_item_id: r.id, item_id: r.item_id, qty: q.value, unit_price: r.unit_price, origin_doc_no: r.doc_no });
              toast('已添加：' + r.item_name);
            } catch (e) { toast(e.message, 'error'); }
          } }, '添加')));
      });
  };

  function goodsLines(items, pick) {
    const list = items && items.length ? items : [{ item_name: '', spec: '', qty: '' }];
    return h('td', { style: 'white-space:normal;' }, list.map(function (it) {
      const text = pick(it);
      return h('div', {}, text === undefined || text === null || text === '' ? '-' : String(text));
    }));
  }

  /* 入库：提取采购单。可连续提取多张，已提取的会从列表中去掉。 */
  window.openExtractPicker = function (opts) {
    const dlg = openDialog({ title: '提取采购单', body: h('div') });
    dlg.panel.style.width = 'min(1120px, calc(100vw - 48px))';
    dlg.panel.style.maxWidth = 'calc(100vw - 48px)';
    const list = pickerList(dlg,
      function (kw) { return apiGet('/api/purchasable?keyword=' + encodeURIComponent(kw || '')); },
      ['采购单号', '货物名称', '规格', '数量', '申购人', '申购单位', '申购日期', '合计金额', ''],
      function (r) {
        const goods = r.items || [];
        return h('tr', {}, h('td', {}, r.doc_no),
          goodsLines(goods, function (it) { return it.item_name; }),
          goodsLines(goods, function (it) { return it.spec; }),
          goodsLines(goods, function (it) { return it.qty; }),
          h('td', {}, r.applicant || ''), h('td', {}, r.dept || ''), h('td', {}, r.doc_date || ''),
          h('td', { class: 'num' }, money(r.total_amount)),
          h('td', {}, h('a', { class: 'link', onclick: async function () {
            try { await opts.onExtract(r.doc_no); await list.reload(); }
            catch (e) { toast(e.message, 'error'); }
          } }, '提取')));
      });
  };
})();
