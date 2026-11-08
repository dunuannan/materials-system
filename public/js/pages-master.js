'use strict';
/* 物品信息 / 仓库信息 / 销售商信息（配置见 master-page.js 工厂） */
(function () {
  window.Pages = window.Pages || {};

  Pages['basic/item'] = masterPage({
    title: '物品信息', api: '/api/items', needCategory: true,
    search: [{ key: 'keyword', label: '关键字', placeholder: '编号 / 名称 / 规格' }, { key: 'category_id', label: '物品分类', type: 'category' }],
    columns: [
      { label: '行号', width: 56, render: function (r, i) { return i; } },
      { label: '物品编号', key: 'code', width: 90 },
      { label: '物品分类', key: 'category_name', width: 100 },
      { label: '物品名称', key: 'name', width: 130 },
      { label: '规格', key: 'spec' }, { label: '型号', key: 'model' }, { label: '单位', key: 'unit', width: 56 },
      { label: '单价', key: 'price', cls: 'num', render: function (r) { return money(r.price); } },
      { label: '上限', key: 'upper', cls: 'num' }, { label: '下限', key: 'lower', cls: 'num' }
    ],
    form: [
      { key: 'name', label: '物品名称', required: true },
      { key: 'code', label: '物品编号', placeholder: '留空自动编号' },
      { key: 'category_id', label: '物品分类', type: 'category' },
      { key: 'spec', label: '规格' }, { key: 'model', label: '型号' }, { key: 'unit', label: '单位' },
      { key: 'price', label: '单价', type: 'number' },
      { key: 'upper', label: '上限', type: 'number' }, { key: 'lower', label: '下限', type: 'number' }
    ],
    importFields: ['name', 'category_name', 'spec', 'model', 'unit', 'price', 'upper', 'lower'],
    importHint: '每行：物品名称,物品分类,规格,型号,单位,单价,上限,下限\n例如：打印纸,办公耗材,A4,70g,包,120,100,10',
    beforeSave: async function (b) {
      if (b.category_name && !b.category_id) {
        const cats = await apiGet('/api/categories');
        const c = cats.find(function (x) { return x.name === b.category_name; });
        b.category_id = c ? String(c.id) : '';
        delete b.category_name;
      }
    },
    exportHeaders: ['物品编号', '物品分类', '物品名称', '规格', '型号', '单位', '单价', '上限', '下限'],
    exportKeys: ['code', 'category_name', 'name', 'spec', 'model', 'unit', 'price', 'upper', 'lower']
  });

  Pages['basic/warehouse'] = masterPage({
    title: '仓库信息', api: '/api/warehouses',
    search: [{ key: 'keyword', label: '关键字' }],
    columns: [
      { label: '行号', width: 56, render: function (r, i) { return i; } },
      { label: '代码', key: 'code', width: 90 },
      { label: '名称', key: 'name', width: 150 },
      { label: '地址', key: 'address' },
      { label: '管理员', key: 'manager', width: 100 },
      { label: '联系电话', key: 'phone', width: 120 }
    ],
    form: [
      { key: 'name', label: '仓库名称', required: true },
      { key: 'code', label: '仓库编号', placeholder: '留空自动编号' },
      { key: 'address', label: '仓库地址' }, { key: 'manager', label: '管理员' }, { key: 'phone', label: '联系电话' }
    ],
    importFields: ['name', 'address', 'manager', 'phone'],
    importHint: '每行：仓库名称,仓库地址,管理员,联系电话',
    exportHeaders: ['代码', '名称', '地址', '管理员', '联系电话'],
    exportKeys: ['code', 'name', 'address', 'manager', 'phone']
  });

  Pages['basic/vendor'] = masterPage({
    title: '销售商信息', api: '/api/vendors',
    search: [{ key: 'keyword', label: '关键字' }],
    columns: [
      { label: '行号', width: 56, render: function (r, i) { return i; } },
      { label: '代码', key: 'code', width: 90 },
      { label: '名称', key: 'name', width: 160 },
      { label: '联系人', key: 'contact', width: 100 },
      { label: '联系电话', key: 'phone', width: 120 },
      { label: '地址', key: 'address' }
    ],
    form: [
      { key: 'name', label: '销售商名称', required: true },
      { key: 'code', label: '销售商编号', placeholder: '留空自动编号' },
      { key: 'contact', label: '联系人' }, { key: 'phone', label: '联系电话' }, { key: 'address', label: '地址' }
    ],
    importFields: ['name', 'contact', 'phone', 'address'],
    importHint: '每行：销售商名称,联系人,联系电话,地址',
    exportHeaders: ['代码', '名称', '联系人', '联系电话', '地址'],
    exportKeys: ['code', 'name', 'contact', 'phone', 'address']
  });
})();
