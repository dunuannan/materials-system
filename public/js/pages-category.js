'use strict';
/* 基础信息管理 - 1.1 基础分类（仅超级管理员可维护，其余角色只读） */
(function () {
  window.Pages = window.Pages || {};

  Pages['basic/category'] = async function (view) {
    const canEdit = P.canManageMaster();
    const card = h('div', { class: 'page-card' });
    view.appendChild(card);

    const toolbar = h('div', { class: 'toolbar' },
      canEdit ? h('button', { class: 'btn btn-primary', onclick: function () { openEdit(null); } }, '+ 新增') : null,
      canEdit ? h('button', { class: 'btn', onclick: openImport }, '导入') : null,
      h('button', { class: 'btn', onclick: doExport }, '导出'));
    card.appendChild(toolbar);

    const tbl = makeTable({
      columns: [
        { label: '行号', width: 60, render: function (r, i) { return i; } },
        { label: '分类代码', key: 'code', width: 110 },
        { label: '名称', key: 'name' },
        ...(canEdit ? [{ label: '操作', width: 120, render: function (row) {
          return [h('a', { class: 'link', onclick: function () { openEdit(row); } }, '修改'),
            h('a', { class: 'link red', onclick: function () { doDelete(row); } }, '删除')];
        } }] : [])
      ],
      fetch: function () { return apiGet('/api/categories'); }
    });
    card.appendChild(tbl.el);
    await tbl.refresh();

    function openEdit(row) {
      const nameF = formField({ label: '分类名称', required: true, value: row ? row.name : '', placeholder: '请填写分类名称' });
      const dlg = openDialog({
        title: row ? '修改分类' : '新增分类', width: 420,
        body: h('div', {}, nameF),
        footer: [
          h('button', { class: 'btn', onclick: function () { dlg.close(); } }, '取消'),
          h('button', { class: 'btn btn-primary', onclick: async function () {
            const name = nameF.getValue();
            if (!name) { toast('请填写分类名称', 'error'); return; }
            try {
              if (row) await apiPut('/api/categories/' + row.id, { name: name });
              else await apiPost('/api/categories', { name: name });
              toast('保存成功'); dlg.close(); await tbl.refresh();
            } catch (e) { toast(e.message, 'error'); }
          } }, '确定')
        ]
      });
    }

    async function doDelete(row) {
      if (!(await confirmBox('确定删除分类「' + row.name + '」吗？'))) return;
      try { await apiDel('/api/categories/' + row.id); toast('删除成功'); await tbl.refresh(); }
      catch (e) { toast(e.message, 'error'); }
    }

    function openImport() {
      const ta = h('textarea', { class: 'input', rows: 6, style: 'width:100%;',
        placeholder: '每行一条：名称[,代码]\n例如：办公用品' });
      const dlg = openDialog({
        title: '导入分类（每行一条）', width: 460, body: ta,
        footer: [
          h('button', { class: 'btn', onclick: function () { dlg.close(); } }, '取消'),
          h('button', { class: 'btn btn-primary', onclick: async function () {
            const lines = ta.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
            let n = 0, err = 0;
            for (const line of lines) {
              const parts = line.split(/[,，]/);
              try { await apiPost('/api/categories', { name: parts[0], code: parts[1] ? parts[1] : '' }); n++; }
              catch (e) { err++; }
            }
            toast('导入完成：成功 ' + n + ' 条' + (err ? '，失败 ' + err + ' 条' : ''));
            dlg.close(); await tbl.refresh();
          } }, '导入')
        ]
      });
    }

    function doExport() {
      downloadCsv('基础分类.csv', ['分类代码', '名称'],
        tbl.state.data.map(function (r) { return [r.code, r.name]; }));
    }
  };
})();
