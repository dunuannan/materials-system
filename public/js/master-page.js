'use strict';
/* 配置驱动的基础信息 CRUD 页面工厂 */
window.masterPage = function (cfg) {
  return async function (view) {
    const card = h('div', { class: 'page-card' });
    view.appendChild(card);
    let categories = [];
    if (cfg.needCategory) {
      categories = (await apiGet('/api/categories')).map(function (c) { return { value: String(c.id), label: c.name }; });
    }
    const searchInputs = [];
    function readSearch() {
      const q = {};
      searchInputs.forEach(function (x) { const v = x.input.value.trim(); if (v) q[x.key] = v; });
      return q;
    }
    function doSearch() { tbl.setQuery(readSearch()); }
    function resetSearch() { searchInputs.forEach(function (x) { x.input.value = ''; }); doSearch(); }
    if ((cfg.search || []).length) {
      const searchBar = h('div', { class: 'search-bar' });
      cfg.search.forEach(function (sf) {
        const item = h('div', { class: 'search-item' }, h('span', { class: 's-label' }, sf.label + ':'));
        let input;
        if (sf.type === 'category') {
          input = h('select', { class: 'input' }, h('option', { value: '' }, '全部'),
            categories.map(function (c) { return h('option', { value: c.value }, c.label); }));
          input.addEventListener('change', doSearch);
        } else {
          input = h('input', { class: 'input', placeholder: sf.placeholder || ('请输入' + sf.label) });
          input.addEventListener('keydown', function (e) { if (e.key === 'Enter') doSearch(); });
        }
        searchInputs.push({ key: sf.key, input: input });
        item.appendChild(input);
        searchBar.appendChild(item);
      });
      searchBar.appendChild(h('button', { class: 'btn btn-primary', onclick: doSearch }, '查询'));
      searchBar.appendChild(h('button', { class: 'btn', onclick: resetSearch }, '重置'));
      card.appendChild(searchBar);
    }
    const canEdit = P.canManageMaster();
    const toolbar = h('div', { class: 'toolbar' },
      canEdit ? h('button', { class: 'btn btn-primary', onclick: function () { openEdit(null); } }, '+ 新增') : null,
      canEdit ? h('button', { class: 'btn', onclick: openImport }, '导入') : null,
      h('button', { class: 'btn', onclick: doExport }, '导出'),
      canEdit ? h('button', { class: 'btn btn-danger-plain', onclick: doDeleteChecked }, '删除') : null);
    card.appendChild(toolbar);
    const tbl = makeTable({
      selectable: canEdit,
      columns: cfg.columns.concat(canEdit ? [{ label: '操作', width: 110, render: function (row) {
        return [h('a', { class: 'link', onclick: function () { openEdit(row); } }, '修改'),
          h('a', { class: 'link red', onclick: function () { doDeleteOne(row); } }, '删除')];
      } }] : []),
      fetch: function (q) {
        const parts = [];
        for (const k in q) if (q[k] !== undefined && q[k] !== '') parts.push(k + '=' + encodeURIComponent(q[k]));
        return apiGet(cfg.api + (parts.length ? '?' + parts.join('&') : ''));
      }
    });
    card.appendChild(tbl.el);
    await tbl.refresh();

    async function openEdit(row) {
      const fs = cfg.form.map(function (f) {
        const ff = Object.assign({}, f);
        if (f.type === 'category') ff.options = categories;
        ff.value = row ? row[f.key] : (f.value !== undefined ? f.value : '');
        return { key: f.key, required: !!f.required, label: f.label, el: formField(ff) };
      });
      const dlg = openDialog({
        title: (row ? '修改' : '新增') + cfg.title, width: 500,
        body: h('div', {}, fs.map(function (x) { return x.el; })),
        footer: [
          h('button', { class: 'btn', onclick: function () { dlg.close(); } }, '取消'),
          h('button', { class: 'btn btn-primary', onclick: async function () {
            const b = {};
            fs.forEach(function (x) { b[x.key] = x.el.getValue(); });
            for (const x of fs) if (x.required && !b[x.key]) { toast(x.label + '不能为空', 'error'); return; }
            try {
              if (cfg.beforeSave) await cfg.beforeSave(b);
              if (row) await apiPut(cfg.api + '/' + row.id, b); else await apiPost(cfg.api, b);
              toast('保存成功'); dlg.close(); await tbl.refresh();
            } catch (e) { toast(e.message, 'error'); }
          } }, '确定')
        ]
      });
    }
    async function doDeleteOne(row) {
      if (!(await confirmBox('确定删除该条记录吗？'))) return;
      try { await apiDel(cfg.api + '/' + row.id); toast('删除成功'); await tbl.refresh(); }
      catch (e) { toast(e.message, 'error'); }
    }
    async function doDeleteChecked() {
      const ids = tbl.getChecked();
      if (!ids.length) { toast('请先勾选要删除的记录', 'error'); return; }
      if (!(await confirmBox('确定删除选中的 ' + ids.length + ' 条记录吗？'))) return;
      let okN = 0, errN = 0;
      for (const id of ids) { try { await apiDel(cfg.api + '/' + id); okN++; } catch (e) { errN++; } }
      toast('删除完成：成功 ' + okN + ' 条' + (errN ? '，失败 ' + errN + ' 条' : ''));
      await tbl.refresh();
    }
    function openImport() {
      const ta = h('textarea', { class: 'input', rows: 7, style: 'width:100%;', placeholder: cfg.importHint || '' });
      const dlg = openDialog({
        title: '导入（每行一条，逗号分隔）', width: 520, body: ta,
        footer: [
          h('button', { class: 'btn', onclick: function () { dlg.close(); } }, '取消'),
          h('button', { class: 'btn btn-primary', onclick: async function () {
            const lines = ta.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
            let n = 0, err = 0;
            for (const line of lines) {
              const cells = line.split(/[,，]/).map(function (s) { return s.trim(); });
              const b = {};
              cfg.importFields.forEach(function (key, i) { b[key] = cells[i] || ''; });
              try { if (cfg.beforeSave) await cfg.beforeSave(b); await apiPost(cfg.api, b); n++; }
              catch (e) { err++; }
            }
            toast('导入完成：成功 ' + n + ' 条' + (err ? '，失败 ' + err + ' 条' : ''));
            dlg.close(); await tbl.refresh();
          } }, '导入')
        ]
      });
    }
    function doExport() {
      downloadCsv(cfg.title + '.csv', cfg.exportHeaders,
        tbl.state.data.map(function (r) { return cfg.exportKeys.map(function (k) { return r[k]; }); }));
    }
  };
};
