'use strict';
/* 库存信息（3.2）/ 库存信息预警（3.3） */
(function () {
  window.Pages = window.Pages || {};

  Pages['stock/info'] = async function (view) {
    const categories = await apiGet('/api/categories');
    const wrap = h('div', { class: 'split' });
    view.appendChild(wrap);

    const treePanel = h('div', { class: 'tree-panel' });
    treePanel.appendChild(h('div', { class: 'tree-root' }, '基础分类'));
    const rootNode = h('div', { class: 'tree-node active', onclick: function () { selectCat(null, this); } }, '全部分类');
    treePanel.appendChild(rootNode);
    categories.forEach(function (ct) {
      treePanel.appendChild(h('div', { class: 'tree-node', onclick: function () { selectCat(ct.id, this); } },
        ct.code + ' - ' + ct.name));
    });
    wrap.appendChild(treePanel);

    const card = h('div', { class: 'page-card', style: 'flex:1;min-width:0;' });
    wrap.appendChild(card);

    function selectCat(id, node) {
      curCat = id;
      const nodes = treePanel.querySelectorAll('.tree-node');
      for (const n of nodes) n.classList.remove('active');
      if (node) node.classList.add('active');
      tbl.setQuery({});
    }
    let curCat = null;

    const kw = h('input', { class: 'input', placeholder: '入库单号 / 资产编号 / 物品名称' });
    function runSearch() { tbl.setQuery({ keyword: kw.value.trim() }); }
    kw.addEventListener('keydown', function (e) { if (e.key === 'Enter') runSearch(); });
    card.appendChild(h('div', { class: 'search-bar' },
      h('div', { class: 'search-item' }, h('span', { class: 's-label' }, '关键字:'), kw),
      h('button', { class: 'btn btn-primary', onclick: runSearch }, '查询'),
      h('button', { class: 'btn', onclick: function () { doExport(); } }, '导出')));

    const sumQty = h('span', { class: 'sum-chip' }, '数量: -');
    const sumAmt = h('span', { class: 'sum-chip' }, '总金额: -');

    const tbl = makeTable({
      serverPaging: true,
      columns: [
        { label: '行号', width: 52, render: function (r, i) { return i; } },
        { label: '入库单号', key: 'entry_doc_no', width: 120 },
        { label: '所属仓库', key: 'warehouse_name', width: 110 },
        { label: '资产编号', key: 'asset_no', width: 150 },
        { label: '物品名称', key: 'item_name', width: 120 },
        { label: '规格', key: 'spec' },
        { label: '单位', key: 'unit', width: 52 },
        { label: '生产日期', key: 'product_date', width: 96 },
        { label: '保质期(天)', key: 'shelf_life', cls: 'num', width: 90 },
        { label: '数量', key: 'qty', cls: 'num', width: 70 },
        { label: '单价', cls: 'num', width: 80, render: function (r) { return money(r.unit_price); } },
        { label: '金额', cls: 'num', width: 90, render: function (r) { return money(r.amount); } },
        { label: '操作', width: 70, render: function (r) {
          return h('a', { class: 'link', onclick: function () { openDetail(r); } }, '详情');
        } }
      ],
      fetch: async function (q, paging) {
        const params = [];
        if (q && q.keyword) params.push('keyword=' + encodeURIComponent(q.keyword));
        if (curCat) params.push('category_id=' + curCat);
        if (paging) params.push('page=' + paging.page, 'size=' + paging.size);
        const d = await apiGet('/api/stock' + (params.length ? '?' + params.join('&') : ''));
        sumQty.textContent = '数量: ' + d.totals.qty;
        sumAmt.textContent = '总金额: ¥' + money(d.totals.amount);
        return d;
      }
    });
    card.appendChild(h('div', { class: 'sum-bar' }, sumQty, sumAmt));
    card.appendChild(tbl.el);
    await tbl.refresh();

    function openDetail(r) {
      const info = [
        ['入库单号', r.entry_doc_no || '-'], ['所属仓库', r.warehouse_name || '-'],
        ['资产编号', r.asset_no || '-'], ['物品分类', r.category_name || '-'],
        ['物品名称', r.item_name || '-'], ['规格', r.spec || '-'], ['型号', r.model || '-'],
        ['单位', r.unit || '-'], ['生产日期', r.product_date || '-'],
        ['保质期', r.shelf_life === null || r.shelf_life === undefined ? '-' : r.shelf_life + ' 天'],
        ['数量', String(r.qty)], ['单价', '¥' + money(r.unit_price)], ['金额', '¥' + money(r.amount)]
      ];
      openDialog({ title: '库存详情', width: 460, body: h('div', {}, info.map(function (x) {
        return h('div', { class: 'form-item' }, h('label', { class: 'form-label' }, x[0]),
          h('div', { class: 'form-ctrl', style: 'color:#303133;' }, String(x[1])));
      })) });
    }

    async function doExport() {
      const params = [];
      if (tbl.state.query.keyword) params.push('keyword=' + encodeURIComponent(tbl.state.query.keyword));
      if (curCat) params.push('category_id=' + curCat);
      let data;
      try { data = await apiGet('/api/stock' + (params.length ? '?' + params.join('&') : '')); }
      catch (e) { toast(e.message, 'error'); return; }
      downloadCsv('库存信息.csv', ['入库单号', '所属仓库', '资产编号', '物品分类', '物品名称', '规格', '单位', '生产日期', '保质期(天)', '数量', '单价', '金额'],
        data.rows.map(function (r) {
          return [r.entry_doc_no, r.warehouse_name, r.asset_no, r.category_name, r.item_name, r.spec, r.unit, r.product_date, r.shelf_life, r.qty, r.unit_price, r.amount];
        }));
    }
  };

  Pages['stock/warning'] = async function (view) {
    const card = h('div', { class: 'page-card' });
    view.appendChild(card);
    card.appendChild(h('div', { class: 'card-title' }, '库存信息预警'));
    const tabs = h('div', { class: 'tabs' });
    const body = h('div');
    card.appendChild(tabs);
    card.appendChild(body);
    let cur = 'limits';
    let tbl = null;
    const daysInput = h('input', { class: 'input', type: 'number', min: '0', value: '30', style: 'width:88px;' });
    function paintTabs() {
      tabs.replaceChildren(
        h('span', { class: 'tab' + (cur === 'limits' ? ' active' : ''), onclick: function () { cur = 'limits'; render(); } }, '上下限'),
        h('span', { class: 'tab' + (cur === 'expiring' ? ' active' : ''), onclick: function () { cur = 'expiring'; render(); } }, '近效期')
      );
    }
    async function render() {
      paintTabs();
      body.replaceChildren();
      if (cur === 'limits') {
        body.appendChild(h('div', { class: 'notice notice-warn' }, '当前库存高于上限，或低于下限的物品。'));
        tbl = makeTable({
          columns: [
            { label: '行号', width: 52, render: function (r, i) { return i; } },
            { label: '物品编号', key: 'code', width: 90 },
            { label: '物品分类', key: 'category_name', width: 100 },
            { label: '物品名称', key: 'name', width: 140 },
            { label: '单位', key: 'unit', width: 56 },
            { label: '当前库存', key: 'total', cls: 'num', width: 90 },
            { label: '上限', key: 'upper', cls: 'num', width: 70 },
            { label: '下限', key: 'lower', cls: 'num', width: 70 },
            { label: '预警级别', width: 100, render: function (r) {
              return r.level === 'upper' ? h('span', { class: 'tag tag-red' }, '超出上限')
                : h('span', { class: 'tag tag-orange' }, '低于下限');
            } }
          ],
          fetch: function () { return apiGet('/api/stock/warnings'); }
        });
      } else {
        body.appendChild(h('div', { class: 'notice notice-warn' }, '按生产日期和保质期计算到期日；已过期和即将到期的库存批次会显示在这里。'));
        body.appendChild(h('div', { class: 'search-bar' },
          h('div', { class: 'search-item' }, h('span', { class: 's-label' }, '近效天数:'), daysInput),
          h('button', { class: 'btn btn-primary', onclick: function () { tbl.refresh(); } }, '查询')));
        tbl = makeTable({
          columns: [
            { label: '行号', width: 52, render: function (r, i) { return i; } },
            { label: '入库单号', key: 'entry_doc_no', width: 120 },
            { label: '所属仓库', key: 'warehouse_name', width: 110 },
            { label: '资产编号', key: 'asset_no', width: 140 },
            { label: '物品名称', key: 'item_name', width: 130 },
            { label: '数量', key: 'qty', cls: 'num', width: 70 },
            { label: '生产日期', key: 'product_date', width: 100 },
            { label: '保质期(天)', key: 'shelf_life', cls: 'num', width: 90 },
            { label: '到期日', key: 'expire_date', width: 100 },
            { label: '状态', width: 90, render: function (r) {
              return r.expired ? h('span', { class: 'tag tag-red' }, '已过期')
                : h('span', { class: 'tag tag-orange' }, '近效期');
            } }
          ],
          fetch: function () {
            const days = Math.max(0, Number.parseInt(daysInput.value, 10) || 30);
            return apiGet('/api/stock/expiring?withinDays=' + days);
          }
        });
      }
      body.appendChild(tbl.el);
      await tbl.refresh();
    }
    await render();
  };
})();
