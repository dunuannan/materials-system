'use strict';
/* 待我审批 / 审批记录 */
(function () {
  window.Pages = window.Pages || {};

  Pages['wf/todo'] = async function (view) {
    const card = h('div', { class: 'page-card' });
    view.appendChild(card);
    card.appendChild(h('div', { class: 'card-title' }, '待我审批'));
    card.appendChild(h('div', { class: 'notice' }, '这里只显示当前步骤需要你处理的单据。通过后进入下一步，退回则回到上一步。'));
    const tbl = makeTable({
      columns: [
        { label: '行号', width: 56, render: function (r, i) { return i; } },
        { label: '类型', key: 'type_label', width: 100 },
        { label: '单据编号', key: 'doc_no', width: 140 },
        { label: '当前步骤', key: 'current_step', width: 120 },
        { label: '经办人', key: 'applicant', width: 100 },
        { label: '单位', key: 'dept', width: 120 },
        { label: '到达时间', key: 'task_at', width: 150 },
        { label: '操作', render: function (row) {
          return [h('a', { class: 'link', onclick: function () { openDocView(row, row.type); } }, '查看'),
            h('a', { class: 'link', onclick: function () { openReview(row, function () { return tbl.refresh(); }); } }, '审批')];
        } }
      ],
      fetch: function () { return apiGet('/api/wf/todo'); }
    });
    card.appendChild(tbl.el);
    await tbl.refresh();
  };

  Pages['wf/done'] = async function (view) {
    const card = h('div', { class: 'page-card' });
    view.appendChild(card);
    card.appendChild(h('div', { class: 'card-title' }, '审批记录'));
    const tbl = makeTable({
      columns: [
        { label: '时间', key: 'acted_at', width: 160 },
        { label: '类型', key: 'type_label', width: 90 },
        { label: '单据编号', key: 'doc_no', width: 140 },
        { label: '步骤', key: 'step_name', width: 120 },
        { label: '动作', width: 80, render: function (r) { return r.action === 'approve' ? '通过' : '退回'; } },
        { label: '审批人', key: 'actor_name', width: 100 },
        { label: '意见', key: 'comment' }
      ],
      fetch: function () { return apiGet('/api/wf/done'); }
    });
    card.appendChild(tbl.el);
    await tbl.refresh();
  };
})();
