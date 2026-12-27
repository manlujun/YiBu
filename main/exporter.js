'use strict';

/* 13 列标准 Excel（.xlsx）导出，仅用于阅读归档，不用于恢复 */
const XLSX = require('xlsx');
const Nlp = require('../shared/nlp.js');

const HEADERS = [
  '序号',
  '类型',
  '分组',
  '所属项目',
  '标题',
  '备注',
  '状态',
  '星标',
  '提醒时间',
  '重复规则',
  '创建时间',
  '完成时间',
  '完成方式',
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatTs(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function repeatLabel(repeat) {
  if (!repeat) return '';
  let text = Nlp.describeRepeat(repeat);
  if (repeat.advanceMinutes) text += `（提前${repeat.advanceMinutes}分钟）`;
  return text;
}

function viaLabel(item) {
  if (!item.completed) return '';
  return item.completedVia === 'pomodoro' ? '番茄钟' : '手动';
}

function buildRows(state) {
  const groupName = (id) => {
    const g = (state.groups || []).find((x) => x.id === id);
    return g ? g.name : '';
  };
  const rows = [HEADERS.slice()];
  let seq = 1;
  const tasks = (state.tasks || []).slice().sort((a, b) => a.createdAt - b.createdAt);
  for (const t of tasks) {
    rows.push([
      seq++,
      '待办',
      groupName(t.groupId),
      '',
      t.title,
      t.note || '',
      t.completed ? '已完成' : '未完成',
      t.starred ? '是' : '',
      t.remindAt ? formatTs(t.remindAt) : '',
      repeatLabel(t.repeat),
      formatTs(t.createdAt),
      formatTs(t.completedAt),
      viaLabel(t),
    ]);
  }
  const projects = (state.projects || []).slice().sort((a, b) => a.createdAt - b.createdAt);
  for (const p of projects) {
    rows.push([
      seq++,
      '项目',
      groupName(p.groupId),
      '',
      p.title,
      p.note || '',
      p.completed ? '已完成' : '未完成',
      p.starred ? '是' : '',
      '',
      '',
      formatTs(p.createdAt),
      formatTs(p.completedAt),
      viaLabel(p),
    ]);
    for (const c of p.children || []) {
      rows.push([
        seq++,
        '子事项',
        groupName(p.groupId),
        p.title,
        c.title,
        c.note || '',
        c.completed ? '已完成' : '未完成',
        '',
        c.remindAt ? formatTs(c.remindAt) : '',
        repeatLabel(c.repeat),
        formatTs(c.createdAt),
        formatTs(c.completedAt),
        viaLabel(c),
      ]);
    }
  }
  return rows;
}

function exportXlsx(state, filePath) {
  const rows = buildRows(state);
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 6 }, { wch: 8 }, { wch: 12 }, { wch: 18 }, { wch: 36 }, { wch: 30 }, { wch: 8 },
    { wch: 6 }, { wch: 18 }, { wch: 20 }, { wch: 18 }, { wch: 18 }, { wch: 10 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '一步待办');
  XLSX.writeFile(wb, filePath);
  return { rows: rows.length - 1, columns: HEADERS.length };
}

module.exports = { exportXlsx, buildRows, HEADERS };
