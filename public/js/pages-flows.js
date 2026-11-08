'use strict';
/* 每种单据一条顺序流程。每步指定申请人所属部门、某个部门或具体用户。 */
(function () {
  window.Pages = window.Pages || {};

  Pages['sys/flows'] = async function (view) {
    const pack = await Promise.all([apiGet('/api/flows'), apiGet('/api/departments'), apiGet('/api/users/simple')]);
    const depts = pack[1].filter(function (d) { return d.enabled; });
    const users = pack[2];
    const card = h('div', { class: 'page-card' });
    view.appendChild(card);
    card.appendChild(h('div', { class: 'notice' }, '通过后进入下一步，退回则回到上一步。第一步退回给起草人。最后一步通过后，入库、领用、借用和退还才会改库存。'));
    const tbl = makeTable({
      columns: [
        { label: '单据', key: 'label', width: 120 },
        { label: '流程名称', width: 140, render: function (r) { return r.def ? r.def.name : '未设置'; } },
        { label: '状态', width: 80, render: function (r) {
          return r.def && r.def.enabled ? h('span', { class: 'tag tag-green' }, '启用') : h('span', { class: 'tag tag-gray' }, '停用');
        } },
        { label: '步骤', render: function (r) { return (r.steps || []).map(function (s) { return s.seq + '.' + s.name; }).join(' → ') || '无'; } },
        { label: '操作', width: 80, render: function (row) {
          return h('a', { class: 'link', onclick: function () { openEdit(row); } }, '设置');
        } }
      ],
      fetch: function () { return apiGet('/api/flows'); }
    });
    card.appendChild(tbl.el);
    await tbl.refresh();

    function stepRow(step, rows) {
      const name = h('input', { class: 'input', value: step ? step.name : '', placeholder: '步骤名称', style: 'width:140px;' });
      const kind = h('select', { class: 'input' },
        h('option', { value: 'creator_dept' }, '申请人所属部门'),
        h('option', { value: 'dept' }, '指定部门'),
        h('option', { value: 'user' }, '指定用户'));
      const dept = h('select', { class: 'input' }, depts.map(function (d) {
        return h('option', { value: String(d.id) }, d.code + ' ' + d.name);
      }));
      const user = h('select', { class: 'input' }, users.map(function (u) {
        return h('option', { value: String(u.id) }, (u.display_name || u.username) + (u.dept ? ' / ' + u.dept : ''));
      }));
      if (step) {
        kind.value = step.approver_kind;
        if (step.dept_id) dept.value = String(step.dept_id);
        if (step.user_id) user.value = String(step.user_id);
      }
      const target = h('span', {});
      function paint() {
        target.innerHTML = '';
        if (kind.value === 'dept') target.appendChild(dept);
        else if (kind.value === 'user') target.appendChild(user);
        else target.appendChild(document.createTextNode('该部门中有审批权限的人'));
      }
      kind.addEventListener('change', paint);
      paint();
      const row = h('div', { class: 'search-bar' }, name, kind, target,
        h('a', { class: 'link red', onclick: function () {
          if (rows.length < 2) { toast('至少保留一个步骤', 'error'); return; }
          const i = rows.indexOf(row);
          if (i >= 0) rows.splice(i, 1);
          row.remove();
        } }, '删除'));
      row.read = function () {
        return { name: name.value.trim(), approver_kind: kind.value,
          dept_id: kind.value === 'dept' ? Number(dept.value) : null,
          user_id: kind.value === 'user' ? Number(user.value) : null };
      };
      return row;
    }

    function openEdit(row) {
      const fName = h('input', { class: 'input', value: row.def ? row.def.name : row.label + '审批' });
      const fEnabled = h('select', { class: 'input' },
        h('option', { value: '1', selected: !row.def || row.def.enabled ? '' : null }, '启用'),
        h('option', { value: '0', selected: row.def && !row.def.enabled ? '' : null }, '停用'));
      const box = h('div', {});
      const rows = [];
      function add(step) { const line = stepRow(step, rows); rows.push(line); box.appendChild(line); }
      (row.steps.length ? row.steps : [{ name: '部门审批', approver_kind: 'creator_dept' }]).forEach(add);
      const dlg = openDialog({
        title: '流程设置 - ' + row.label, width: 720,
        body: h('div', {},
          h('div', { class: 'form-item' }, h('label', { class: 'form-label' }, '名称'), h('div', { class: 'form-ctrl' }, fName)),
          h('div', { class: 'form-item' }, h('label', { class: 'form-label' }, '状态'), h('div', { class: 'form-ctrl' }, fEnabled)),
          h('div', { class: 'card-title' }, '审批步骤'), box,
          h('button', { class: 'btn', onclick: function () { add(null); } }, '+ 增加步骤')),
        footer: [
          h('button', { class: 'btn', onclick: function () { dlg.close(); } }, '取消'),
          h('button', { class: 'btn btn-primary', onclick: async function () {
            try {
              await apiPut('/api/flows/' + row.type, { name: fName.value.trim(), enabled: fEnabled.value === '1', steps: rows.map(function (r) { return r.read(); }) });
              toast('流程已保存'); dlg.close(); await tbl.refresh();
            } catch (e) { toast(e.message, 'error'); }
          } }, '保存')
        ]
      });
    }
  };
})();
