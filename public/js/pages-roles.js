'use strict';
/* 角色权限：自定义角色的菜单和功能，内置角色里超级管理员始终拥有全部权限 */
(function () {
  window.Pages = window.Pages || {};

  function checks(items, selected, nameOf) {
    return h('div', { class: 'check-grid' }, items.map(function (item) {
      const key = nameOf(item);
      const box = h('input', { type: 'checkbox', checked: selected.indexOf(key) >= 0 });
      box.dataset.key = key;
      return h('label', {}, box, item.label);
    }));
  }
  function checkedKeys(box) {
    return Array.prototype.map.call(box.querySelectorAll('input:checked'), function (el) { return el.dataset.key; });
  }

  Pages['sys/roles'] = async function (view) {
    const catalog = await apiGet('/api/access/catalog');
    const card = h('div', { class: 'page-card' });
    view.appendChild(card);
    card.appendChild(h('div', { class: 'notice' }, '用户的权限是所分配角色的并集，还可以在用户管理里额外追加。超级管理员始终拥有全部权限。'));
    card.appendChild(h('div', { class: 'toolbar' },
      h('button', { class: 'btn btn-primary', onclick: function () { openEdit(null); } }, '+ 新增角色')));
    const tbl = makeTable({
      columns: [
        { label: '行号', width: 56, render: function (r, i) { return i; } },
        { label: '角色', key: 'name', width: 160 },
        { label: '类型', width: 90, render: function (r) { return r.built_in ? '内置' : '自定义'; } },
        { label: '菜单数', width: 80, render: function (r) { return String((r.menus || []).length); } },
        { label: '功能数', width: 80, render: function (r) { return String((r.funcs || []).length); } },
        { label: '用户数', key: 'user_count', width: 80 },
        { label: '操作', render: function (row) {
          const links = [h('a', { class: 'link', onclick: function () { openEdit(row); } }, '设置')];
          if (!row.built_in) links.push(h('a', { class: 'link red', onclick: function () { doDelete(row); } }, '删除'));
          return links;
        } }
      ],
      fetch: function () { return apiGet('/api/roles'); }
    });
    card.appendChild(tbl.el);
    await tbl.refresh();

    function openEdit(row) {
      const fName = h('input', { class: 'input', value: row ? row.name : '', placeholder: '角色名称' });
      const menuBox = checks(catalog.menus, row ? row.menus : [], function (m) { return m.key; });
      const funcBox = checks(catalog.funcs, row ? row.funcs : [], function (m) { return m.key; });
      const locked = row && row.code === 'admin';
      const dlg = openDialog({
        title: row ? '设置角色 - ' + row.name : '新增角色', width: 640,
        body: h('div', {},
          h('div', { class: 'form-item' }, h('label', { class: 'form-label' }, '名称'), h('div', { class: 'form-ctrl' }, fName)),
          locked ? h('div', { class: 'notice' }, '超级管理员的权限不可收回。') : null,
          h('div', { class: 'card-title' }, '菜单'), locked ? null : menuBox,
          h('div', { class: 'card-title', style: 'margin-top:12px;' }, '功能'), locked ? null : funcBox),
        footer: [
          h('button', { class: 'btn', onclick: function () { dlg.close(); } }, '取消'),
          h('button', { class: 'btn btn-primary', onclick: async function () {
            const body = { name: fName.value, menus: checkedKeys(menuBox), funcs: checkedKeys(funcBox) };
            try {
              if (row) await apiPut('/api/roles/' + row.id, body);
              else await apiPost('/api/roles', body);
              toast('保存成功'); dlg.close(); await tbl.refresh();
            } catch (e) { toast(e.message, 'error'); }
          } }, '确定')
        ]
      });
    }
    async function doDelete(row) {
      if (!(await confirmBox('确定删除角色「' + row.name + '」吗？'))) return;
      try { await apiDel('/api/roles/' + row.id); toast('删除成功'); await tbl.refresh(); }
      catch (e) { toast(e.message, 'error'); }
    }
  };
})();
