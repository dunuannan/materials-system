'use strict';
/* 登录页（未登录或会话过期时展示） */
(function () {

  window.showLogin = function () {
    window.CURRENT_USER = null;
    sessionStorage.removeItem('appVisit');
    sessionStorage.removeItem('openGroups');
    const app = document.getElementById('app');
    app.innerHTML = '';
    const userInput = h('input', { class: 'input login-input', placeholder: '请输入用户名', autocomplete: 'username', 'aria-label': '用户名' });
    const passInput = h('input', { class: 'input login-input', type: 'password', placeholder: '请输入密码', autocomplete: 'current-password', 'aria-label': '密码' });
    const err = h('div', { class: 'login-err' });
    function doLogin() {
      err.textContent = '';
      apiPost('/api/auth/login', { username: userInput.value.trim(), password: passInput.value })
        .then(function () {
          sessionStorage.removeItem('appVisit');
          sessionStorage.removeItem('openGroups');
          window.location.reload();
        })
        .catch(function (e) { err.textContent = e.message; });
    }
    passInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(); });
    userInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') passInput.focus(); });
    app.appendChild(h('div', { class: 'login-wrap' },
      h('div', { class: 'login-layout' },
        h('div', { class: 'login-intro' },
          h('div', { class: 'login-brand' }, h('span', { class: 'logo-ico' }, '材'), '材料管理系统'),
          h('div', { class: 'login-eyebrow' }, 'MATERIALS MANAGEMENT'),
          h('h1', {}, '让每一份物资', h('br'), '都有清晰的去向。'),
          h('p', {}, '从购置、入库到领用与归还，让日常管理更有序。'),
          h('div', { class: 'login-features' }, h('span', {}, '库存可视'), h('span', {}, '流程清晰'), h('span', {}, '记录可追溯'))),
        h('div', { class: 'login-card' },
          h('div', { class: 'login-card-mark' }, 'WELCOME BACK'),
          h('div', { class: 'login-logo' }, '欢迎登录'),
          h('div', { class: 'login-sub' }, '使用您的账号继续访问'),
          h('label', { class: 'login-label' }, '用户名'), userInput,
          h('label', { class: 'login-label' }, '密码'), passInput, err,
          h('button', { class: 'btn btn-primary login-btn', onclick: doLogin }, '登录系统'),
          h('div', { class: 'login-tip' }, '如需账号帮助，请联系系统管理员。')))));
    userInput.focus();
  };

  window.onUnauthorized = window.showLogin;
})();
