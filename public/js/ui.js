'use strict';
/* DOM 构建 / 提示 / 弹窗 / 标签 / 表单字段 / CSV 导出 */
(function () {
  function appendChild(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { appendChild(el, x); }); return; }
    el.appendChild((typeof c === 'string' || typeof c === 'number') ? document.createTextNode(String(c)) : c);
  }
  window.h = function (tag, attrs) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const k in attrs) {
        const v = attrs[k];
        if (v === null || v === undefined) continue;
        if (k === 'class') el.className = v;
        else if (k === 'style') el.style.cssText = v;
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'value') el.value = v;
        else if (k === 'checked') el.checked = !!v;
        else if (k === 'disabled') el.disabled = !!v;
        else el.setAttribute(k, v);
      }
    }
    for (let i = 2; i < arguments.length; i++) appendChild(el, arguments[i]);
    return el;
  };

  window.STATUS = {
    draft: ['临时保存', 'tag-gray'],
    pending: ['待审核', 'tag-orange'],
    approved: ['已审核', 'tag-green'],
    rejected: ['已退回', 'tag-red'],
    voided: ['已作废', 'tag-info']
  };
  window.statusTag = function (s) {
    const m = STATUS[s] || [s, 'tag-gray'];
    return h('span', { class: 'tag ' + m[1] }, m[0]);
  };
  window.money = function (n) {
    if (n === null || n === undefined || n === '') return '';
    return Number(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  };

  let toastBox = null;
  window.toast = function (msg, type) {
    if (!toastBox) { toastBox = h('div', { class: 'toast-box' }); document.body.appendChild(toastBox); }
    const t = h('div', { class: 'toast ' + (type === 'error' ? 'toast-error' : 'toast-ok') }, msg);
    toastBox.appendChild(t);
    setTimeout(function () { t.classList.add('toast-out'); setTimeout(function () { t.remove(); }, 300); }, 2400);
  };

  window.openDialog = function (cfg) {
    const overlay = h('div', { class: 'dlg-overlay' });
    const close = function () { overlay.remove(); };
    const panel = h('div', { class: 'dlg-panel', style: cfg.width ? 'width:' + cfg.width + 'px' : '' },
      h('div', { class: 'dlg-head' }, h('span', {}, cfg.title || ''), h('a', { class: 'dlg-close', onclick: close }, '×')),
      h('div', { class: 'dlg-body' }, cfg.body),
      cfg.footer ? h('div', { class: 'dlg-foot' }, cfg.footer) : null);
    overlay.appendChild(panel);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    document.body.appendChild(overlay);
    return { close: close, panel: panel, body: panel.querySelector('.dlg-body') };
  };

  window.confirmBox = function (msg) {
    return new Promise(function (resolve) {
      let dlg;
      const btnOk = h('button', { class: 'btn btn-primary', onclick: function () { dlg.close(); resolve(true); } }, '确定');
      const btnNo = h('button', { class: 'btn', onclick: function () { dlg.close(); resolve(false); } }, '取消');
      dlg = openDialog({ title: '提示', width: 380, body: h('div', { style: 'padding:6px 2px;' }, msg), footer: [btnNo, btnOk] });
    });
  };

  /* 表单字段：f = {key,label,type,required,options,placeholder,value} */
  window.formField = function (f) {
    let input;
    if (f.type === 'select' || f.type === 'category' || f.type === 'warehouse') {
      input = h('select', { class: 'input', autocomplete: 'off' }, h('option', { value: '' }, f.placeholder || '请选择'),
        (f.options || []).map(function (o) {
          return h('option', { value: o.value, selected: String(f.value || '') === String(o.value) ? '' : null }, o.label);
        }));
      if (f.value !== undefined && f.value !== null && String(f.value) !== '') input.value = String(f.value);
    } else if (f.type === 'textarea') {
      input = h('textarea', { class: 'input', rows: 3, placeholder: f.placeholder || '' });
    } else {
      input = h('input', { class: 'input', type: f.type || 'text', placeholder: f.placeholder || '' });
    }
    if (f.value !== undefined && input.tagName !== 'SELECT') input.value = f.value;
    const wrap = h('div', { class: 'form-item' },
      h('label', { class: 'form-label' }, f.required ? h('span', { class: 'req' }, '*') : null, f.label),
      h('div', { class: 'form-ctrl' }, input));
    wrap.getValue = function () { return input.value.trim(); };
    wrap.setInput = function (v) { input.value = v; };
    wrap.input = input;
    return wrap;
  };

  window.downloadCsv = function (filename, headerCells, rows) {
    const esc = function (v) { return '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"'; };
    const lines = [headerCells.map(esc).join(',')].concat(rows.map(function (r) { return r.map(esc).join(','); }));
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: filename });
    document.body.appendChild(a); a.click(); a.remove();
  };

  function p2(n) { return n < 10 ? '0' + n : '' + n; }
  window.todayStr = function () {
    const t = new Date();
    return t.getFullYear() + '-' + p2(t.getMonth() + 1) + '-' + p2(t.getDate());
  };
  window.nowStr = function () {
    const t = new Date();
    return todayStr() + ' ' + p2(t.getHours()) + ':' + p2(t.getMinutes());
  };
})();
