'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { DataStore } = require('../main/store');
const { extractBackupState, normalizeState, defaultState } = require('../packages/core');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'yibu-store-'));
}

test('原子写入与 .bak 备份：每次保存保留上一份', () => {
  const dir = tmpDir();
  try {
    const store = new DataStore(dir);
    const s1 = defaultState();
    s1.tasks.push({ id: 't1', title: '第一版' });
    store.save(normalizeState(s1));
    assert.equal(fs.existsSync(path.join(dir, 'data.json')), true);
    assert.equal(fs.existsSync(path.join(dir, 'data.json.bak')), false);
    const s2 = normalizeState(s1);
    s2.tasks.push({ id: 't2', title: '第二版' });
    store.save(s2);
    assert.equal(fs.existsSync(path.join(dir, 'data.json.bak')), true);
    const bak = JSON.parse(fs.readFileSync(path.join(dir, 'data.json.bak'), 'utf8'));
    assert.equal(bak.tasks.length, 1);
    const cur = JSON.parse(fs.readFileSync(path.join(dir, 'data.json'), 'utf8'));
    assert.equal(cur.tasks.length, 2);
    assert.equal(fs.existsSync(path.join(dir, 'data.json.tmp')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('损坏自愈：data.json 损坏时保留原件并从 .bak 恢复', () => {
  const dir = tmpDir();
  try {
    const store = new DataStore(dir);
    const s1 = defaultState();
    s1.tasks.push({ id: 't1', title: '旧数据' });
    store.save(normalizeState(s1));
    const s2 = normalizeState(s1);
    s2.tasks.push({ id: 't2', title: '新数据' });
    store.save(s2); // data.json = 2 条，data.json.bak = 1 条
    fs.writeFileSync(path.join(dir, 'data.json'), '{ 这不是合法 JSON', 'utf8');
    const res = store.load();
    assert.equal(res.recovered, true);
    assert.ok(res.corruptPath && fs.existsSync(res.corruptPath));
    assert.equal(fs.existsSync(path.join(dir, 'data.json')), true);
    assert.equal(res.state.tasks.length, 1);
    assert.equal(res.state.tasks[0].title, '旧数据');
    const corruptFiles = fs.readdirSync(dir).filter((f) => f.startsWith('data.corrupt-'));
    assert.equal(corruptFiles.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('损坏自愈：主文件与备份都不可用时返回默认状态', () => {
  const dir = tmpDir();
  try {
    fs.writeFileSync(path.join(dir, 'data.json'), 'broken', 'utf8');
    fs.writeFileSync(path.join(dir, 'data.json.bak'), 'also broken', 'utf8');
    const store = new DataStore(dir);
    const res = store.load();
    assert.equal(res.recovered, false);
    assert.equal(res.state.tasks.length, 0);
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('data.corrupt-')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('快照：默认写入 backups 目录，支持自定义目录', () => {
  const dir = tmpDir();
  try {
    const store = new DataStore(dir);
    const state = normalizeState(defaultState());
    state.settings.snapshotDir = '';
    const p1 = store.snapshot('pre-restore', state);
    assert.ok(p1.startsWith(path.join(dir, 'backups')));
    assert.ok(fs.existsSync(p1));
    assert.match(path.basename(p1), /^pre-restore-\d{8}-\d{6}\.json$/);
    const env = JSON.parse(fs.readFileSync(p1, 'utf8'));
    assert.equal(env.app, 'YiBuReplica');
    assert.ok(env.data && Array.isArray(env.data.tasks));

    const custom = tmpDir();
    state.settings.snapshotDir = custom;
    const p2 = store.snapshot('clear-done', state);
    assert.ok(p2.startsWith(custom));
    assert.ok(fs.existsSync(p2));
    fs.rmSync(custom, { recursive: true, force: true });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('extractBackupState：兼容信封格式与裸状态，拒绝非法备份', () => {
  const state = defaultState();
  state.tasks.push({ id: 't1', title: '备份任务' });
  const fromEnvelope = extractBackupState({ app: 'YiBuReplica', data: state });
  assert.equal(fromEnvelope.tasks[0].title, '备份任务');
  const fromRaw = extractBackupState(state);
  assert.equal(fromRaw.tasks[0].title, '备份任务');
  assert.equal(extractBackupState({ hello: 'world' }), null);
  assert.equal(extractBackupState(null), null);
});

test('normalizeState：清理悬空分组引用、非法提醒对象与已完成但缺失完成时间', () => {
  const normalized = normalizeState({
    tasks: [
      { id: 'a', title: 'A', groupId: 'missing', completed: true },
      { id: 'b', title: 'B', repeat: { type: 'nonsense' }, remindAt: 'bad' },
    ],
    groups: [],
    settings: { fontSize: 99 },
    meta: { pomodoro: { taskId: 'missing', endAt: 1 } },
  });
  assert.equal(normalized.tasks[0].groupId, null);
  assert.ok(normalized.tasks[0].completedAt > 0);
  assert.equal(normalized.tasks[1].repeat, null);
  assert.equal(normalized.tasks[1].remindAt, null);
  assert.equal(normalized.settings.fontSize, 20);
  assert.equal(normalized.meta.pomodoro, null);
});
