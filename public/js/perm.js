'use strict';
/* 当前用户与前端权限。菜单和功能来自服务端计算好的角色并集。 */
window.ROLE_LABELS = { admin: '超级管理员', manager: '资产管理员', user: '普通用户', viewer: '只读用户' };
window.CURRENT_USER = null;

window.P = {
  user: function () { return window.CURRENT_USER; },
  roles: function () { return (window.CURRENT_USER && window.CURRENT_USER.roles) || []; },
  isAdmin: function () { return this.roles().some(function (r) { return r.code === 'admin'; }); },
  can: function (func) {
    const u = window.CURRENT_USER;
    return !!u && (this.isAdmin() || (u.funcs || []).indexOf(func) >= 0);
  },
  canMenu: function (route) {
    if (route === 'sys/profile') return !!window.CURRENT_USER;
    const u = window.CURRENT_USER;
    return !!u && (u.menus || []).indexOf(route) >= 0;
  },
  canCreate: function () { return this.can('doc.create'); },
  canManageMaster: function () { return this.can('master.write'); },
  owns: function (doc) {
    if (!window.CURRENT_USER) return false;
    if (this.isAdmin()) return true;
    return !!doc && doc.created_by === window.CURRENT_USER.id;
  },
  roleLabel: function (role) {
    if (role && typeof role === 'object') return role.name || ROLE_LABELS[role.code] || role.code;
    return ROLE_LABELS[role] || role || '';
  }
};
