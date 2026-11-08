'use strict';
/* 单据类型配置与审核状态定义 */
window.ST_ORDER = ['approved', 'pending', 'draft', 'rejected', 'voided'];
window.ST_LABEL = { approved: '已审核', pending: '待审核', draft: '临时保存', rejected: '已退回', voided: '已作废' };

window.DOC_CFG = {
  purchase: { title: '购置计划管理', listTitle: '采购单列表', newLabel: '采购申请', noLabel: '采购单号', applicantLabel: '申购人', unitLabel: '申购单位', dateLabel: '申购日期', showContact: true, showVendor: true,
    note: '业务须知：本业务发起耗材采购申请，填写申请单后，提交单据进行流程审批。' },
  inbound: { title: '入库申请', listTitle: '入库单列表', newLabel: '入库申请', noLabel: '入库单号', applicantLabel: '录入人', unitLabel: '所属部门', dateLabel: '入库日期', showWarehouse: true, showVendor: true,
    note: '业务须知：购置的耗材进行入库，可以提取【购置计划管理】的单子进行入库，也可以直接填写进行入库。' },
  lend: { title: '领用申请', listTitle: '领用单列表', newLabel: '领用申请', noLabel: '领用单号', applicantLabel: '领用人', unitLabel: '使用单位', dateLabel: '申请日期', timeLabel: '领用时间',
    note: '业务须知：填写领用申请后提交审批。申请日期是填单日期，领用时间是实际领出时间。' },
  borrow: { title: '借用申请', listTitle: '借用单列表', newLabel: '借用申请', noLabel: '借用单号', applicantLabel: '借用人', unitLabel: '使用单位', dateLabel: '申请日期', timeLabel: '借用时间',
    note: '业务须知：填写借用申请后提交审批。应还日期用于催还，实际归还请走退还单。' },
  'return': { title: '退还管理', listTitle: '退还单列表', newLabel: '退还申请', noLabel: '退还单号', applicantLabel: '退还人', unitLabel: '退还单位', dateLabel: '申请日期', timeLabel: '退还时间',
    note: '业务须知：退还必须关联已审核的领用或借用明细，累计退还数量不能超过可退数量。' }
};

/* 编辑器表单表头配置 */
window.EDITOR_HEAD = {
  purchase: { docTitle: '物品采购申请单', applicant: '申购人', dept: '申购单位', date: '申购日期' },
  inbound: { docTitle: '仓库物品入库单', applicant: '录入人', dept: '所属部门', date: '入库日期' },
  lend: { docTitle: '物品领用单', applicant: '领用人', dept: '使用单位', date: '申请日期' },
  borrow: { docTitle: '物品借用单', applicant: '借用人', dept: '使用单位', date: '申请日期' },
  'return': { docTitle: '物品退还单', applicant: '退还人', dept: '退还单位', date: '申请日期' }
};
window.EDITOR_TIME_LABEL = { lend: '领用时间', borrow: '借用时间', 'return': '退还时间' };
