'use strict';
/* 层级部门：层级码每级 3 位。用户所属部门在这里维护，单据自动带上录入人的部门。 */
(function () {
  window.Pages = window.Pages || {};
  const CATEGORIES = [{ value: 'manage', label: '管理部门' }, { value: 'use', label: '使用部门' }, { value: 'other', label: '其他' }];

  function depth(code) { return Math.max(0, Math.floor(String(code || '').length / 3) - 1); }
  function indentName(row) { return '　'.repeat(depth(row.code)) + row.name; }

  Pages['sys/depts'] = async function (view) {
    const card = h('div', { class: 'page-card' });
    view.appendChild(card);
    card.appendChild(h('div', { class: 'notice' }, '层级码每级 3 位，由系统按上级自动生成。用户的所属部门在用户管理中指定，单据自动使用录入人的部门。'));
    card.appendChild(h('div', { class: 'toolbar' },
      h('button', { class: 'btn btn-primary', onclick: function () { openEdit(null); } }, '+ 新增部门')));
    const tbl = makeTable({
      columns: [
        { label: '行号', width: 56, render: function (r, i) { return i; } },
        { label: '层级码', key: 'code', width: 110 },
        { label: '部门名称', width: 220, render: function (r) { return indentName(r); } },
        { label: '单位类别', width: 110, render: function (r) { return r.category_label || r.category; } },
        { label: '用户数', key: 'user_count', cls: 'num', width: 80 },
        { label: '状态', width: 80, render: function (r) {
          return r.enabled ? h('span', { class: 'tag tag-green' }, '启用') : h('span', { class: 'tag tag-gray' }, '停用');
        } },
        { label: '操作', render: function (row) {
          return [h('a', { class: 'link', onclick: function () { openEdit(row); } }, '修改'),
            h('a', { class: 'link', onclick: function () { openEdit(null, row); } }, '加下级'),
            h('a', { class: 'link red', onclick: function () { doDelete(row); } }, '删除')];
        } }
      ],
      fetch: function () { return apiGet('/api/departments'); }
    });
    card.appendChild(tbl.el);
    await tbl.refresh();

    function openEdit(row, parent) {
      const fName = h('input', { class: 'input', value: row ? row.name : '', placeholder: '请填写部门名称' });
      const fCat = h('select', { class: 'input' }, CATEGORIES.map(function (c) {
        return h('option', { value: c.value, selected: (row ? row.category : 'use') === c.value ? '' : null }, c.label);
      }));
      const fEnabled = h('select', { class: 'input' },
        h('option', { value: '1', selected: !row || row.enabled ? '' : null }, '启用'),
        h('option', { value: '0', selected: row && !row.enabled ? '' : null }, '停用'));
      const parentText = parent ? parent.code + ' ' + parent.name : (row && row.parent_id ? '已有上级' : '顶级部门');
      const dlg = openDialog({
        title: row ? '修改部门 - ' + row.name : (parent ? '新增下级 - ' + parent.name : '新增部门'),
        width: 460,
        body: h('div', {},
          h('div', { class: 'form-item' }, h('label', { class: 'form-label' }, '上级'), h('div', { class: 'form-ctrl' }, parentText)),
          row ? h('div', { class: 'form-item' }, h('label', { class: 'form-label' }, '层级码'), h('div', { class: 'form-ctrl' }, row.code)) : null,
          h('div', { class: 'form-item' }, h('label', { class: 'form-label' }, h('span', { class: 'req' }, '*'), '部门名称'), h('div', { class: 'form-ctrl' }, fName)),
          h('div', { class: 'form-item' }, h('label', { class: 'form-label' }, '单位类别'), h('div', { class: 'form-ctrl' }, fCat)),
          row ? h('div', { class: 'form-item' }, h('label', { class: 'form-label' }, '状态'), h('div', { class: 'form-ctrl' }, fEnabled)) : null),
        footer: [
          h('button', { class: 'btn', onclick: function () { dlg.close(); } }, '取消'),
          h('button', { class: 'btn btn-primary', onclick: async function () {
            try {
              if (row) await apiPut('/api/departments/' + row.id, { name: fName.value, category: fCat.value, enabled: fEnabled.value === '1' });
              else await apiPost('/api/departments', { name: fName.value, category: fCat.value, parent_id: parent ? parent.id : null });
              toast('保存成功'); dlg.close(); await tbl.refresh();
            } catch (e) { toast(e.message, 'error'); }
          } }, '确定')
        ]
      });
    }
    async function doDelete(row) {
      if (!(await confirmBox('确定删除部门「' + row.name + '」吗？'))) return;
      try { await apiDel('/api/departments/' + row.id); toast('删除成功'); await tbl.refresh(); }
      catch (e) { toast(e.message, 'error'); }
    }
  };
})();
