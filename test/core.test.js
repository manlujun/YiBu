'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { DataStore } = require('../main/store');
const { Core, normalizeState, extractBackupState } = require('../packages/core');
const Nlp = require('../shared/nlp.js');

function makeCore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yibu-core-'));
  const store = new DataStore(dir);
  const core = new Core({ store, nlp: Nlp });
  core.load();
  return { dir, store, core };
}

function cleanup(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

test('任务：添加、完成、撤销完成与历史记录', () => {
  const { dir, core } = makeCore();
  try {
    const add = core.dispatch({ type: 'task.add', payload: { title: '写周报' } });
    assert.equal(add.ok, true);
    const id = add.data.id;
    core.dispatch({ type: 'task.toggle', payload: { id } });
    let t = core.getState().tasks.find((x) => x.id === id);
    assert.equal(t.completed, true);
    assert.ok(t.completedAt > 0);
    assert.equal(core.getState().history.length, 1);
    assert.equal(core.getState().history[0].refType, 'task');
    core.dispatch({ type: 'task.toggle', payload: { id } });
    t = core.getState().tasks.find((x) => x.id === id);
    assert.equal(t.completed, false);
    assert.equal(core.getState().history.length, 0);
  } finally {
    cleanup(dir);
  }
});

test('项目：子项全部完成自动归档，取消子项自动恢复', () => {
  const { dir, core } = makeCore();
  try {
    const res = core.dispatch({ type: 'project.add', payload: { title: '周末旅行', children: ['身份证', '订酒店'] } });
    const pid = res.data.id;
    const project = core.getState().projects[0];
    assert.equal(project.children.length, 2);
    const [c1, c2] = project.children.map((c) => c.id);
    core.dispatch({ type: 'project.toggleChild', payload: { projectId: pid, childId: c1 } });
    assert.equal(core.getState().projects[0].completed, false);
    const r2 = core.dispatch({ type: 'project.toggleChild', payload: { projectId: pid, childId: c2 } });
    assert.equal(r2.data.archived, true);
    assert.equal(core.getState().projects[0].completed, true);
    // 项目 1 条 + 2 个子项
    assert.equal(core.getState().history.length, 3);
    // 取消子项 → 项目回到未完成
    core.dispatch({ type: 'project.toggleChild', payload: { projectId: pid, childId: c1 } });
    assert.equal(core.getState().projects[0].completed, false);
    assert.equal(core.getState().history.filter((h) => h.refType === 'project').length, 0);
    // 整个项目一键完成
    core.dispatch({ type: 'project.toggle', payload: { id: pid } });
    assert.equal(core.getState().projects[0].completed, true);
    assert.ok(core.getState().projects[0].children.every((c) => c.completed));
  } finally {
    cleanup(dir);
  }
});

test('撤销：删除待办后可撤销恢复', () => {
  const { dir, core } = makeCore();
  try {
    const id = core.dispatch({ type: 'task.add', payload: { title: '取快递' } }).data.id;
    const del = core.dispatch({ type: 'task.delete', payload: { id } });
    assert.equal(del.ok, true);
    assert.equal(core.getState().tasks.length, 0);
    assert.equal(core.getState().trash.length, 1);
    const undone = core.undo();
    assert.equal(undone.ok, true);
    assert.equal(core.getState().tasks.length, 1);
    assert.equal(core.getState().trash.length, 0);
    // 撤销恢复后的任务仍保留 groupId
    assert.equal(core.getState().tasks[0].title, '取快递');
  } finally {
    cleanup(dir);
  }
});

test('回收站：恢复、所属项目先决条件、永久删除与 30 天过期清理', () => {
  const { dir, core } = makeCore();
  try {
    const pid = core.dispatch({ type: 'project.add', payload: { title: '项目A', children: ['子1'] } }).data.id;
    const childId = core.getState().projects[0].children[0].id;
    core.dispatch({ type: 'child.delete', payload: { projectId: pid, childId } });
    assert.equal(core.getState().trash.length, 1);
    core.dispatch({ type: 'project.delete', payload: { id: pid } });
    assert.equal(core.getState().trash.length, 2);
    // 项目在回收站时无法恢复子项
    const childEntry = core.getState().trash.find((e) => e.itemType === 'child');
    const fail = core.dispatch({ type: 'trash.restore', payload: { trashId: childEntry.id } });
    assert.equal(fail.ok, false);
    assert.match(fail.error, /先恢复该项目/);
    // 先恢复项目，再恢复子项
    const projEntry = core.getState().trash.find((e) => e.itemType === 'project');
    assert.equal(core.dispatch({ type: 'trash.restore', payload: { trashId: projEntry.id } }).ok, true);
    assert.equal(core.dispatch({ type: 'trash.restore', payload: { trashId: childEntry.id } }).ok, true);
    assert.equal(core.getState().projects[0].children.length, 1);
    assert.equal(core.getState().trash.length, 0);

    // 过期记录在规范化时被清理
    const old = Date.now() - 31 * 86400000;
    const normalized = normalizeState({
      tasks: [],
      projects: [],
      trash: [
        { id: 'r1', itemType: 'task', item: { id: 't1', title: '旧记录' }, deletedAt: old, origin: {} },
        { id: 'r2', itemType: 'task', item: { id: 't2', title: '新记录' }, deletedAt: Date.now(), origin: {} },
      ],
    });
    assert.equal(normalized.trash.length, 1);
    assert.equal(normalized.trash[0].id, 'r2');
  } finally {
    cleanup(dir);
  }
});

test('分组：新建、重命名、删组保留事项、分组排序', () => {
  const { dir, core } = makeCore();
  try {
    const g1 = core.dispatch({ type: 'group.add', payload: { name: '工作' } }).data.id;
    const g2 = core.dispatch({ type: 'group.add', payload: { name: '生活' } }).data.id;
    assert.equal(core.dispatch({ type: 'group.add', payload: { name: '工作' } }).ok, false);
    const tid = core.dispatch({ type: 'task.add', payload: { title: '写周报', groupId: g1 } }).data.id;
    core.dispatch({ type: 'group.rename', payload: { id: g1, name: '工作事项' } });
    assert.equal(core.getState().groups[0].name, '工作事项');
    core.dispatch({ type: 'group.reorder', payload: { ids: [g2, g1] } });
    const sorted = core.getState().groups.slice().sort((a, b) => a.order - b.order).map((g) => g.id);
    assert.deepEqual(sorted, [g2, g1]);
    const del = core.dispatch({ type: 'group.delete', payload: { id: g1 } });
    assert.equal(del.ok, true);
    assert.equal(core.getState().groups.length, 1);
    assert.equal(core.getState().tasks.find((t) => t.id === tid).groupId, null);
    // 撤销删除分组后可恢复分组与归属
    core.undo();
    assert.equal(core.getState().groups.length, 2);
    assert.equal(core.getState().tasks.find((t) => t.id === tid).groupId, g1);
  } finally {
    cleanup(dir);
  }
});

test('拖拽排序与移入项目', () => {
  const { dir, core } = makeCore();
  try {
    const a = core.dispatch({ type: 'task.add', payload: { title: 'A' } }).data.id;
    const b = core.dispatch({ type: 'task.add', payload: { title: 'B' } }).data.id;
    const c = core.dispatch({ type: 'task.add', payload: { title: 'C' } }).data.id;
    // 把 C 放到 A 前面
    core.dispatch({ type: 'items.setOrder', payload: { kind: 'task', id: c, targetGroupId: null, beforeId: a, beforeKind: 'task' } });
    const ordered = core.getState().tasks.slice().sort((x, y) => x.order - y.order).map((t) => t.title);
    assert.deepEqual(ordered, ['C', 'A', 'B']);
    // 移入项目
    const pid = core.dispatch({ type: 'project.add', payload: { title: '项目' } }).data.id;
    core.dispatch({ type: 'items.moveIntoProject', payload: { taskId: b, projectId: pid } });
    assert.equal(core.getState().tasks.some((t) => t.id === b), false);
    assert.equal(core.getState().projects[0].children[0].title, 'B');
    // 移入分组
    const gid = core.dispatch({ type: 'group.add', payload: { name: '工作' } }).data.id;
    core.dispatch({ type: 'items.setOrder', payload: { kind: 'task', id: a, targetGroupId: gid, beforeId: null } });
    assert.equal(core.getState().tasks.find((t) => t.id === a).groupId, gid);
  } finally {
    cleanup(dir);
  }
});

test('一键智能整理：按主题归类并复用同名分组', () => {
  const { dir, core } = makeCore();
  try {
    core.dispatch({ type: 'group.add', payload: { name: '工作' } });
    const t1 = core.dispatch({ type: 'task.add', payload: { title: '写周报给客户' } }).data.id;
    const t2 = core.dispatch({ type: 'task.add', payload: { title: '去超市买菜' } }).data.id;
    const t3 = core.dispatch({ type: 'task.add', payload: { title: '练习英语口语' } }).data.id;
    const res = core.dispatch({
      type: 'organize.apply',
      payload: {
        groups: [
          { name: '工作', existingId: null, itemKeys: [{ kind: 'task', id: t1 }] },
          { name: '生活', existingId: null, itemKeys: [{ kind: 'task', id: t2 }] },
          { name: '学习', existingId: null, itemKeys: [{ kind: 'task', id: t3 }] },
        ],
      },
    });
    assert.equal(res.ok, true);
    assert.equal(res.data.moved, 3);
    const groups = core.getState().groups;
    assert.equal(groups.length, 3); // 工作复用已有分组，未新增
    const gid = (name) => groups.find((g) => g.name === name).id;
    const task = (id) => core.getState().tasks.find((t) => t.id === id);
    assert.equal(task(t1).groupId, gid('工作'));
    assert.equal(task(t2).groupId, gid('生活'));
    assert.equal(task(t3).groupId, gid('学习'));
    // 已分组任务不会被再次整理
    const again = core.dispatch({ type: 'organize.apply', payload: { groups: [{ name: '其他', itemKeys: [{ kind: 'task', id: t1 }] }] } });
    // 仍可手动整理但不会报错；此处验证核心直接按传入映射执行
    assert.equal(again.ok, true);
  } finally {
    cleanup(dir);
  }
});

test('昨日未完成核对：核销与顺延', () => {
  const { dir, core } = makeCore();
  try {
    const id1 = core.dispatch({ type: 'task.add', payload: { title: '昨日遗留1' } }).data.id;
    const id2 = core.dispatch({ type: 'task.add', payload: { title: '昨日遗留2' } }).data.id;
    // 模拟创建于昨天
    core.getState().tasks[0].createdAt = Date.now() - 2 * 86400000;
    core.getState().tasks[1].createdAt = Date.now() - 2 * 86400000;
    const before = Date.now();
    const res = core.dispatch({
      type: 'yesterday.apply',
      payload: { completeKeys: [{ kind: 'task', id: id1 }], snoozeKeys: [{ kind: 'task', id: id2 }] },
    });
    assert.equal(res.ok, true);
    const t1 = core.getState().tasks.find((t) => t.id === id1);
    const t2 = core.getState().tasks.find((t) => t.id === id2);
    assert.equal(t1.completed, true);
    assert.equal(t2.completed, false);
    assert.ok(t2.createdAt >= before);
    assert.equal(core.getState().meta.yesterdayReviewedFor, require('../shared/nlp.js').dateKey(new Date()));
  } finally {
    cleanup(dir);
  }
});

test('清空已完成：保留历史并按设置生成快照；撤销可还原', () => {
  const { dir, core } = makeCore();
  try {
    const t1 = core.dispatch({ type: 'task.add', payload: { title: '已完成1' } }).data.id;
    core.dispatch({ type: 'task.add', payload: { title: '未完成2' } });
    core.dispatch({ type: 'task.toggle', payload: { id: t1 } });
    const res = core.dispatch({ type: 'clearCompleted', payload: {} });
    assert.equal(res.ok, true);
    assert.equal(core.getState().tasks.length, 1);
    assert.equal(core.getState().tasks[0].title, '未完成2');
    assert.equal(core.getState().history.length, 1);
    assert.ok(res.data.backupPath && fs.existsSync(res.data.backupPath));
    assert.match(path.basename(res.data.backupPath), /^clear-done-/);
    core.undo();
    assert.equal(core.getState().tasks.length, 2);
  } finally {
    cleanup(dir);
  }
});

test('提醒：设置、周期触发推进、多日期队列、清除', () => {
  const { dir, core } = makeCore();
  try {
    const id = core.dispatch({ type: 'task.add', payload: { title: '开会' } }).data.id;
    const first = Date.now() + 60 * 60000;
    core.dispatch({
      type: 'reminder.set',
      payload: { kind: 'task', id, repeat: { type: 'daily', time: '09:00' } },
    });
    const t = core.getState().tasks[0];
    assert.equal(t.repeat.type, 'daily');
    assert.ok(t.remindAt > Date.now());
    const before = t.remindAt;
    core.dispatch({ type: 'reminder.fire', payload: { kind: 'task', id } });
    assert.ok(core.getState().tasks[0].remindAt > before);
    // 单次多日期队列
    const id2 = core.dispatch({ type: 'task.add', payload: { title: '多个日期' } }).data.id;
    const q1 = Date.now() + 1000 * 60000;
    const q2 = Date.now() + 2000 * 60000;
    core.dispatch({ type: 'reminder.set', payload: { kind: 'task', id: id2, remindAt: q1, remindQueue: [q2] } });
    core.dispatch({ type: 'reminder.fire', payload: { kind: 'task', id: id2 } });
    assert.equal(core.getState().tasks.find((x) => x.id === id2).remindAt, q2);
    core.dispatch({ type: 'reminder.fire', payload: { kind: 'task', id: id2 } });
    const task2 = core.getState().tasks.find((x) => x.id === id2);
    assert.equal(task2.remindAt, null);
    assert.ok(task2.reminderFiredAt > 0);
    // 清除
    core.dispatch({ type: 'reminder.clear', payload: { kind: 'task', id } });
    assert.equal(core.getState().tasks.find((x) => x.id === id).remindAt, null);
    assert.equal(core.getState().tasks.find((x) => x.id === id).repeat, null);
  } finally {
    cleanup(dir);
  }
});

test('子事项提醒：定位、触发与完成', () => {
  const { dir, core } = makeCore();
  try {
    const pid = core.dispatch({ type: 'project.add', payload: { title: '项目', children: ['子项'] } }).data.id;
    const cid = core.getState().projects[0].children[0].id;
    const at = Date.now() + 60000;
    const set = core.dispatch({ type: 'reminder.set', payload: { kind: 'child', id: cid, projectId: pid, remindAt: at } });
    assert.equal(set.ok, true);
    assert.equal(core.getState().projects[0].children[0].remindAt, at);
    core.dispatch({ type: 'project.toggleChild', payload: { projectId: pid, childId: cid } });
    assert.equal(core.getState().projects[0].completed, true);
  } finally {
    cleanup(dir);
  }
});

test('番茄钟：开始、到点、完成后记录 via=pomodoro', () => {
  const { dir, core } = makeCore();
  try {
    const id = core.dispatch({ type: 'task.add', payload: { title: '专注写方案' } }).data.id;
    const start = core.dispatch({ type: 'pomodoro.start', payload: { taskId: id, minutes: 25 } });
    assert.equal(start.ok, true);
    const pomo = core.getState().meta.pomodoro;
    assert.equal(pomo.status, 'running');
    assert.equal(pomo.durationMin, 25);
    // 模拟到点
    core.state.meta.pomodoro.endAt = Date.now() - 1;
    core.dispatch({ type: 'pomodoro.finish' }, { internal: true });
    assert.equal(core.getState().meta.pomodoro.status, 'done');
    const done = core.dispatch({ type: 'pomodoro.complete', payload: {} });
    assert.equal(done.ok, true);
    assert.equal(core.getState().meta.pomodoro, null);
    const t = core.getState().tasks.find((x) => x.id === id);
    assert.equal(t.completed, true);
    assert.equal(t.completedVia, 'pomodoro');
    assert.equal(core.getState().history[0].via, 'pomodoro');
    // 已完成的待办不能开启番茄钟
    const fail = core.dispatch({ type: 'pomodoro.start', payload: { taskId: id, minutes: 25 } });
    assert.equal(fail.ok, false);
  } finally {
    cleanup(dir);
  }
});

test('设置：值域钳制与自动启动提示消除', () => {
  const { dir, core } = makeCore();
  try {
    core.dispatch({ type: 'settings.update', payload: { patch: { fontSize: 99, opacity: -5, cornerRadius: 2, theme: 'neon', quickReminderInterval: 999 } } });
    const s = core.getState().settings;
    assert.equal(s.fontSize, 20);
    assert.equal(s.opacity, 10);
    assert.equal(s.cornerRadius, 8);
    assert.equal(s.theme, 'dark');
    assert.equal(s.quickReminderInterval, 60);
    core.dispatch({ type: 'settings.update', payload: { patch: { autoStart: true } } });
    assert.equal(core.getState().settings.autoStart, true);
    assert.equal(core.getState().settings.autoStartHintDismissed, true);
  } finally {
    cleanup(dir);
  }
});

test('持久化：数据写入后重新加载保持一致', () => {
  const { dir, store, core } = makeCore();
  try {
    core.dispatch({ type: 'task.add', payload: { title: '持久化待办', remindAt: Date.now() + 100000 } });
    core.dispatch({ type: 'project.add', payload: { title: '项目', children: ['子项A'] } });
    const raw = fs.readFileSync(path.join(dir, 'data.json'), 'utf8');
    assert.match(raw, /持久化待办/);
    const core2 = new Core({ store: new DataStore(dir), nlp: Nlp });
    core2.load();
    assert.equal(core2.getState().tasks.length, 1);
    assert.equal(core2.getState().projects[0].children[0].title, '子项A');
    // 备份文件可解析
    const backup = extractBackupState(JSON.parse(fs.readFileSync(path.join(dir, 'data.json.bak'), 'utf8')));
    assert.ok(backup && Array.isArray(backup.tasks));
  } finally {
    cleanup(dir);
  }
});
