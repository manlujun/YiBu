'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const XLSX = require('xlsx');
const { exportXlsx, buildRows, HEADERS } = require('../main/exporter');
const { normalizeState } = require('../packages/core');

function sampleState() {
  const now = new Date(2026, 11, 27, 10, 0, 0).getTime();
  return normalizeState({
    groups: [{ id: 'g1', name: '工作' }, { id: 'g2', name: '生活' }],
    tasks: [
      {
        id: 't1', title: '写周报', note: '包含本周进度', completed: false, starred: true,
        groupId: 'g1', createdAt: now, remindAt: now + 3600000,
        repeat: { type: 'weekly', weekday: 1, time: '09:00' },
      },
      {
        id: 't2', title: '买菜', completed: true, groupId: 'g2', createdAt: now - 86400000,
        completedAt: now, completedVia: 'pomodoro',
      },
    ],
    projects: [
      {
        id: 'p1', title: '周末旅行', note: '', completed: false, groupId: 'g2', createdAt: now,
        children: [
          { id: 'c1', title: '身份证', completed: true, createdAt: now, completedAt: now, completedVia: 'todo' },
          { id: 'c2', title: '订酒店', completed: false, createdAt: now, remindAt: now + 7200000, repeat: { type: 'daily', time: '09:00' } },
        ],
      },
    ],
  });
}

test('13 列标准 Excel 导出：表头、行数、内容与可回读', () => {
  assert.equal(HEADERS.length, 13);
  const state = sampleState();
  const rows = buildRows(state);
  assert.equal(rows.length, 1 + 1 + 1 + 1 + 2); // 表头 + 2 待办 + 1 项目 + 2 子事项
  assert.equal(rows[0].length, 13);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yibu-xlsx-'));
  try {
    const file = path.join(dir, '一步导出-20261227.xlsx');
    const info = exportXlsx(state, file);
    assert.equal(info.columns, 13);
    assert.equal(info.rows, 5);
    assert.ok(fs.existsSync(file));

    const wb = XLSX.readFile(file);
    assert.equal(wb.SheetNames[0], '一步待办');
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const data = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    assert.deepEqual(data[0], HEADERS);
    assert.equal(data.length, 6);
    const workRow = data.find((r) => r[4] === '写周报');
    assert.equal(workRow[1], '待办');
    assert.equal(workRow[2], '工作');
    assert.equal(workRow[6], '未完成');
    assert.equal(workRow[7], '是');
    assert.equal(workRow[9], '每周一 09:00');
    // 已完成待办
    const doneRow = data.find((r) => r[4] === '买菜');
    assert.equal(doneRow[6], '已完成');
    assert.equal(doneRow[12], '番茄钟');
    // 项目与子事项
    const projRow = data.find((r) => r[1] === '项目');
    assert.equal(projRow[4], '周末旅行');
    const childRows = data.filter((r) => r[1] === '子事项');
    assert.equal(childRows.length, 2);
    assert.equal(childRows[0][3], '周末旅行');
    assert.equal(childRows.find((r) => r[4] === '订酒店')[9], '每天 09:00');
    // 每行 13 列
    for (const r of data) assert.equal(r.length, 13);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
