'use strict';
(function () {
  window.Pages = window.Pages || {};
  function rowCtrl(label, inputEl, required) {
    return h('div', { class: 'form-item' },
      h('label', { class: 'form-label' }, required ? h('span', { class: 'req' }, '*') : null, label),
      h('div', { class: 'form-ctrl' }, inputEl));
  }
  function staticRow(label, value) {
    return h('div', { class: 'form-item' }, h('label', { class: 'form-label' }, label),
      h('div', { class: 'form-ctrl', style: 'color:#303133;' }, String(value)));
  }

  Pages['sys/profile'] = async function (view) {
    const u = P.user();
    const card = h('div', { class: 'page-card', style: 'max-width:560px;' });
    view.appendChild(card);
    card.appendChild(h('div', { class: 'card-title' }, '个人中心'));
    const roleText = P.roles().map(function (r) { return r.name; }).join('、') || P.roleLabel(u.role);
    [['用户名', u.username], ['姓名', u.display_name || '-'], ['部门', u.dept || '-'], ['角色', roleText]]
      .forEach(function (x) { card.appendChild(staticRow(x[0], x[1])); });
    card.appendChild(h('div', { style: 'margin-top:12px; display:flex; gap:8px;' },
      h('button', { class: 'btn btn-primary', onclick: openChangePwd }, '修改密码'),
      (P.can('doc.approve') || P.can('doc.approve.any')) ? h('button', { class: 'btn', onclick: openHandover }, '审批交接') : null));
    function openChangePwd() {
      const o = h('input', { class: 'input', type: 'password', placeholder: '原密码' });
      const n1 = h('input', { class: 'input', type: 'password', placeholder: '新密码（至少 10 位）' });
      const n2 = h('input', { class: 'input', type: 'password', placeholder: '确认新密码' });
      const dlg = openDialog({
        title: '修改密码', width: 420,
        body: h('div', {}, rowCtrl('原密码', o), rowCtrl('新密码', n1, true), rowCtrl('确认新密码', n2, true)),
        footer: [
          h('button', { class: 'btn', onclick: function () { dlg.close(); } }, '取消'),
          h('button', { class: 'btn btn-primary', onclick: async function () {
            if (n1.value !== n2.value) { toast('两次输入的新密码不一致', 'error'); return; }
            try {
              await apiPut('/api/auth/password', { old_password: o.value, new_password: n1.value });
              toast('密码修改成功'); dlg.close();
            } catch (e) { toast(e.message, 'error'); }
          } }, '确定')
        ]
      });
    }
    async function openHandover() {
      let users;
      try { users = await apiGet('/api/users/simple'); }
      catch (e) { toast(e.message, 'error'); return; }
      const mine = P.user().id;
      const choices = users.filter(function (x) { return x.id !== mine; });
      const fTo = h('select', { class: 'input' }, choices.map(function (x) {
        return h('option', { value: String(x.id) }, (x.display_name || x.username) + (x.dept ? ' / ' + x.dept : ''));
      }));
      const dlg = openDialog({
        title: '审批交接', width: 460,
        body: h('div', {}, h('div', { class: 'notice' }, '把当前需要你处理的单据交给另一位有审批权限的用户。已经办结的记录不会改变。'),
          rowCtrl('接收人', fTo, true)),
        footer: [
          h('button', { class: 'btn', onclick: function () { dlg.close(); } }, '取消'),
          h('button', { class: 'btn btn-primary', onclick: async function () {
            if (!fTo.value) { toast('请选择接收人', 'error'); return; }
            try {
              const r = await apiPost('/api/wf/handover', { to_user_id: Number(fTo.value) });
              toast('已交接 ' + (r.count || 0) + ' 条待办'); dlg.close();
            } catch (e) { toast(e.message, 'error'); }
          } }, '确定')
        ]
      });
    }
  };

  function checks(items, selected, keyOf) {
    return h('div', { class: 'check-grid' }, items.map(function (item) {
      const key = keyOf(item);
      const box = h('input', { type: 'checkbox', checked: selected.indexOf(key) >= 0 });
      box.dataset.key = String(key);
      return h('label', {}, box, item.label || item.name);
    }));
  }
  function checkedKeys(box) {
    return Array.prototype.map.call(box.querySelectorAll('input:checked'), function (el) { return el.dataset.key; });
  }

  Pages['sys/users'] = async function (view) {
    const card = h('div', { class: 'page-card' });
    view.appendChild(card);
    card.appendChild(h('div', { class: 'toolbar' },
      h('button', { class: 'btn btn-primary', onclick: function () { openEdit(null); } }, '+ 新增用户')));
    const tbl = makeTable({
      columns: [
        { label: '行号', width: 56, render: function (r, i) { return i; } },
        { label: '用户名', key: 'username', width: 110 },
        { label: '姓名', key: 'display_name', width: 110 },
        { label: '部门', key: 'dept', width: 110 },
        { label: '角色', width: 180, render: function (r) {
          const names = (r.roles || []).map(function (x) { return x.name; }).join('、') || P.roleLabel(r.role);
          return h('span', { class: 'tag tag-blue' }, names);
        } },
        { label: '状态', width: 80, render: function (r) {
          return r.enabled ? h('span', { class: 'tag tag-green' }, '启用') : h('span', { class: 'tag tag-gray' }, '停用');
        } },
        { label: '创建时间', key: 'created_at', width: 150 },
        { label: '操作', render: function (row) {
          const links = [h('a', { class: 'link', onclick: function () { openEdit(row); } }, '编辑')];
          if (row.id !== P.user().id) links.push(h('a', { class: 'link red', onclick: function () { doDelete(row); } }, '删除'));
          return links;
        } }
      ],
      fetch: function () { return apiGet('/api/users'); }
    });
    card.appendChild(tbl.el);
    await tbl.refresh();

    async function openEdit(row) {
      let pack;
      try { pack = await Promise.all([apiGet('/api/departments'), apiGet('/api/roles'), apiGet('/api/access/catalog')]); }
      catch (e) { toast(e.message, 'error'); return; }
      const depts = pack[0], roles = pack[1], catalog = pack[2];
      const chosen = (row && row.roles || []).map(function (r) { return String(r.id); });
      const fName = h('input', { class: 'input', value: row ? (row.display_name || '') : '' });
      const fDept = h('select', { class: 'input' },
        h('option', { value: '' }, '未分配部门'),
        depts.map(function (d) {
          const pad = '　'.repeat(Math.max(0, Math.floor(String(d.code || '').length / 3) - 1));
          return h('option', { value: String(d.id), selected: row && row.dept_id === d.id ? '' : null }, pad + d.code + ' ' + d.name);
        }));
      const roleBox = checks(roles.map(function (r) { return { key: String(r.id), label: r.name + (r.built_in ? '' : '（自定义）') }; }),
        chosen, function (item) { return item.key; });
      const menuBox = checks(catalog.menus, row ? (row.extra_menus || []) : [], function (m) { return m.key; });
      const funcBox = checks(catalog.funcs, row ? (row.extra_funcs || []) : [], function (m) { return m.key; });
      const fEnabled = h('select', { class: 'input' },
        h('option', { value: '1', selected: !row || row.enabled ? '' : null }, '启用'),
        h('option', { value: '0', selected: row && !row.enabled ? '' : null }, '停用'));
      const fPass = h('input', { class: 'input', type: 'password', placeholder: row ? '留空不修改' : '至少 10 位' });
      const body = [];
      let fUser = null;
      if (row) body.push(staticRow('用户名', row.username));
      else { fUser = h('input', { class: 'input', placeholder: '登录用户名' }); body.push(rowCtrl('用户名', fUser, true)); }
      body.push(rowCtrl('姓名', fName), rowCtrl('部门', fDept),
        h('div', { class: 'form-item' }, h('label', { class: 'form-label' }, h('span', { class: 'req' }, '*'), '角色'), h('div', { class: 'form-ctrl' }, roleBox)),
        h('div', { class: 'card-title', style: 'margin-top:8px;' }, '角色之外额外授予的菜单'), menuBox,
        h('div', { class: 'card-title', style: 'margin-top:8px;' }, '角色之外额外授予的功能'), funcBox,
        rowCtrl('状态', fEnabled), rowCtrl(row ? '重置密码' : '初始密码', fPass));
      const dlg = openDialog({
        title: row ? '编辑用户 - ' + row.username : '新增用户', width: 680, body: h('div', {}, body),
        footer: [
          h('button', { class: 'btn', onclick: function () { dlg.close(); } }, '取消'),
          h('button', { class: 'btn btn-primary', onclick: async function () {
            const roleIds = checkedKeys(roleBox).map(Number);
            if (!roleIds.length) { toast('请至少选择一个角色', 'error'); return; }
            const payload = { display_name: fName.value, dept_id: fDept.value || null,
              enabled: fEnabled.value === '1', password: fPass.value, role_ids: roleIds,
              extra_menus: checkedKeys(menuBox), extra_funcs: checkedKeys(funcBox) };
            try {
              if (row) await apiPut('/api/users/' + row.id, payload);
              else await apiPost('/api/users', Object.assign({ username: fUser.value.trim(),
                display_name: fName.value || fUser.value.trim() }, payload));
              toast('保存成功'); dlg.close(); await tbl.refresh();
            } catch (e) { toast(e.message, 'error'); }
          } }, '确定')
        ]
      });
    }
    async function doDelete(row) {
      if (!(await confirmBox('确定删除用户「' + row.username + '」吗？'))) return;
      try { await apiDel('/api/users/' + row.id); toast('删除成功'); await tbl.refresh(); }
      catch (e) { toast(e.message, 'error'); }
    }
  };
})();
