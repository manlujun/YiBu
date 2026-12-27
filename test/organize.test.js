'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { suggestCategory, planOrganize, RULES } = require('../shared/organize.js');

test('关键词归类规则', () => {
  assert.equal(suggestCategory('写周报给客户'), '工作');
  assert.equal(suggestCategory('每周一上午9点开例会'), '工作');
  assert.equal(suggestCategory('练习 20 分钟英语口语'), '学习');
  assert.equal(suggestCategory('30分钟后喝水'), '健康');
  assert.equal(suggestCategory('周末短途旅行，去海边走走'), '出行');
  assert.equal(suggestCategory('买菜和牛奶'), '生活');
  assert.equal(suggestCategory('报销发票'), '财务');
  assert.equal(suggestCategory('把今天的项目，变成下一步'), '工作');
  assert.equal(suggestCategory('随手记一件事'), '其他');
  assert.ok(RULES.length >= 6);
});

test('整理方案：只处理未分组且未完成的顶层事项，并复用同名分组', () => {
  const state = {
    tasks: [
      { id: 't1', title: '写周报', completed: false, groupId: null },
      { id: 't2', title: '已分组的会议', completed: false, groupId: 'g1' },
      { id: 't3', title: '已完成的英语学习', completed: true, groupId: null },
      { id: 't4', title: '去超市买菜', completed: false, groupId: null },
    ],
    projects: [
      { id: 'p1', title: '周末旅行订酒店', completed: false, groupId: null },
      { id: 'p2', title: '已归档项目', completed: true, groupId: null },
    ],
    groups: [{ id: 'g1', name: '工作' }],
  };
  const plan = planOrganize(state);
  assert.equal(plan.total, 3);
  const byName = Object.fromEntries(plan.groups.map((g) => [g.name, g]));
  assert.ok(byName['工作']);
  assert.equal(byName['工作'].existingId, 'g1');
  assert.equal(byName['工作'].isExisting, true);
  assert.deepEqual(byName['工作'].itemKeys.map((x) => x.id), ['t1']);
  assert.deepEqual(byName['生活'].itemKeys.map((x) => x.id), ['t4']);
  assert.equal(byName['生活'].existingId, null);
  assert.equal(byName['生活'].isExisting, false);
  assert.deepEqual(byName['出行'].itemKeys.map((x) => x.id), ['p1']);
  assert.equal(plan.groups[plan.groups.length - 1].name, '生活');
  assert.equal(byName['其他'], undefined);

  // 未命中关键词的事项归入"其他"，并排在最后
  const plan2 = planOrganize({
    tasks: [{ id: 't9', title: '随手记一件事', completed: false, groupId: null }],
    projects: [],
    groups: [],
  });
  assert.equal(plan2.groups[0].name, '其他');
  assert.deepEqual(plan2.groups[0].itemKeys.map((x) => x.id), ['t9']);
});

test('没有待整理事项时返回空方案', () => {
  const plan = planOrganize({ tasks: [], projects: [], groups: [] });
  assert.equal(plan.total, 0);
  assert.deepEqual(plan.groups, []);
});
