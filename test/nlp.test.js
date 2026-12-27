'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Nlp = require('../shared/nlp.js');

const NOW = new Date(2026, 11, 27, 10, 0, 0); // 2026-12-27 周日 10:00

function parse(text) {
  return Nlp.parseNaturalLanguage(text, NOW);
}

function localTime(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

test('自然语言：明天下午3点开会', () => {
  const r = parse('明天下午3点开会');
  assert.equal(r.hasReminder, true);
  assert.equal(r.title, '开会');
  assert.equal(localTime(r.remindAt), '2026-12-28 15:00');
  assert.equal(r.kind, 'absolute');
  assert.equal(r.repeat, null);
});

test('自然语言：倒计时 30分钟后喝水 / 半小时后取快递', () => {
  const r1 = parse('30分钟后喝水');
  assert.equal(r1.title, '喝水');
  assert.equal(localTime(r1.remindAt), '2026-12-27 10:30');
  assert.equal(r1.kind, 'countdown');
  const r2 = parse('半小时后取快递');
  assert.equal(r2.title, '取快递');
  assert.equal(localTime(r2.remindAt), '2026-12-27 10:30');
  const r3 = parse('2小时后打电话');
  assert.equal(localTime(r3.remindAt), '2026-12-27 12:00');
  const r4 = parse('3天后交作业');
  assert.equal(localTime(r4.remindAt), '2026-12-30 10:00');
});

test('自然语言：提前提醒', () => {
  const r = parse('明天下午3点开会，提前30分钟提醒我');
  assert.equal(r.title, '开会');
  assert.equal(localTime(r.remindAt), '2026-12-28 14:30');
  assert.equal(r.advanceMinutes, 30);
});

test('自然语言：四类周期提醒', () => {
  const daily = parse('每天晚上10点复盘');
  assert.equal(daily.title, '复盘');
  assert.deepEqual(daily.repeat, { type: 'daily', time: '22:00' });
  assert.equal(localTime(daily.remindAt), '2026-12-27 22:00');

  const work = parse('每个工作日上午9点站会');
  assert.equal(work.title, '站会');
  assert.deepEqual(work.repeat, { type: 'workdays', time: '09:00' });
  assert.equal(localTime(work.remindAt), '2026-12-28 09:00'); // 周日之后第一个工作日

  const weekly = parse('每周一上午9点开例会');
  assert.equal(weekly.title, '开例会');
  assert.deepEqual(weekly.repeat, { type: 'weekly', weekday: 1, time: '09:00' });
  assert.equal(localTime(weekly.remindAt), '2026-12-28 09:00');

  const monthly = parse('每月5号上午10点交房租');
  assert.equal(monthly.title, '交房租');
  assert.deepEqual(monthly.repeat, { type: 'monthly', day: 5, time: '10:00' });
  assert.equal(localTime(monthly.remindAt), '2027-01-05 10:00');
});

test('自然语言：日期词与星期', () => {
  assert.equal(localTime(parse('后天上午10点体检').remindAt), '2026-12-29 10:00');
  assert.equal(localTime(parse('下周三下午2点半看牙').remindAt), '2026-12-30 14:30');
  assert.equal(localTime(parse('明早8点跑步').remindAt), '2026-12-28 08:00');
  assert.equal(localTime(parse('今晚记得浇花').remindAt), '2026-12-27 20:00');
  assert.equal(localTime(parse('12月31日晚上8点跨年').remindAt), '2026-12-31 20:00');
  assert.equal(localTime(parse('15:30 提交报告').remindAt), '2026-12-27 15:30');
  assert.equal(localTime(parse('明天交报告').remindAt), '2026-12-28 09:00');
});

test('自然语言：不误识别普通文本与否定语境', () => {
  for (const text of ['把今天的项目，变成下一步', '每天跑步', '买东西', '周报', '不要明天下午3点开会', '明天下午3点开会']) {
    if (text === '明天下午3点开会') continue;
    const r = parse(text);
    assert.equal(r.hasReminder, false, `不应识别提醒: ${text}`);
    assert.equal(r.title, text);
  }
  // 句中带具体钟点仍可识别
  assert.equal(parse('我明天下午3点开会').hasReminder, true);
});

test('nextRepeatOccurrence：周期计算', () => {
  const from = new Date(2026, 11, 27, 10, 0, 0); // 周日
  const daily = Nlp.nextRepeatOccurrence({ type: 'daily', time: '09:00' }, from);
  assert.equal(localTime(daily), '2026-12-28 09:00');
  const workdays = Nlp.nextRepeatOccurrence({ type: 'workdays', time: '09:00' }, new Date(2026, 11, 25, 10, 0, 0)); // 周五 10:00
  assert.equal(localTime(workdays), '2026-12-28 09:00'); // 下周一
  const weekly = Nlp.nextRepeatOccurrence({ type: 'weekly', weekday: 1, time: '09:00' }, from);
  assert.equal(localTime(weekly), '2026-12-28 09:00');
  const monthlyClamp = Nlp.nextRepeatOccurrence({ type: 'monthly', day: 31, time: '08:00' }, new Date(2027, 1, 1, 0, 0, 0)); // 2027-02
  assert.equal(localTime(monthlyClamp), '2027-02-28 08:00');
  const withAdvance = Nlp.nextRepeatOccurrence({ type: 'weekly', weekday: 1, time: '09:00', advanceMinutes: 30 }, from);
  assert.equal(localTime(withAdvance), '2026-12-28 08:30');
  // 已过当天时间则顺延
  const afterTime = Nlp.nextRepeatOccurrence({ type: 'daily', time: '09:00' }, new Date(2026, 11, 27, 9, 0, 0));
  assert.equal(localTime(afterTime), '2026-12-28 09:00');
});

test('格式化与工具函数', () => {
  assert.equal(Nlp.describeRepeat({ type: 'weekly', weekday: 1, time: '09:00' }), '每周一 09:00');
  assert.equal(Nlp.describeRepeat({ type: 'monthly', day: 5, time: '10:00' }), '每月5号 10:00');
  assert.equal(Nlp.formatReminder(new Date(2026, 11, 28, 15, 0).getTime(), null, NOW), '明天 15:00');
  assert.equal(Nlp.formatReminder(new Date(2026, 11, 28, 15, 0).getTime(), { type: 'weekly', weekday: 1, time: '15:00' }, NOW), '每周一 15:00');
  assert.equal(Nlp.cnToNumber('二十三'), 23);
  assert.equal(Nlp.cnToNumber('十'), 10);
  assert.equal(Nlp.cnToNumber('十二'), 12);
  assert.equal(Nlp.cnToNumber('半'), 0.5);
  assert.equal(Nlp.dateKey(new Date(2026, 0, 5)), '2026-01-05');
});
