/*
 * 自然语言时间与周期提醒解析（纯函数，无任何网络与 DOM 依赖）。
 * 主进程通过 require 使用，渲染进程通过 <script> 挂载到 window.YiBuNLP。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.YiBuNLP = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MARK = '\u0001';
  const CN_DIGITS = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const WEEKDAY_MAP = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7 };
  const WEEKDAY_NAMES = ['一', '二', '三', '四', '五', '六', '日'];
  const UNIT_MS = {
    秒: 1000, 秒钟: 1000,
    分: 60000, 分钟: 60000,
    小时: 3600000, 钟头: 3600000,
    天: 86400000, 日: 86400000,
    周: 7 * 86400000, 星期: 7 * 86400000, 礼拜: 7 * 86400000,
    个月: 30 * 86400000,
  };

  function pad2(n) { return String(n).padStart(2, '0'); }

  function startOfDay(d) {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  }

  function addDays(d, n) {
    const x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  }

  function daysInMonth(y, m) {
    return new Date(y, m + 1, 0).getDate();
  }

  /** 把 "3" "23" "二十三" "两" "半" 等转换为数字，非法返回 NaN */
  function cnToNumber(input) {
    if (input === null || input === undefined) return NaN;
    const s = String(input).trim();
    if (s === '') return NaN;
    if (s === '半') return 0.5;
    if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
    if (!/^[零〇一二两三四五六七八九十]+$/.test(s)) return NaN;
    if (s.includes('十')) {
      const parts = s.split('十');
      if (parts.length > 2) return NaN;
      const tensChar = parts[0];
      const onesChar = parts[1];
      const tens = tensChar === '' ? 1 : CN_DIGITS[tensChar];
      const ones = onesChar === '' ? 0 : CN_DIGITS[onesChar];
      if (tens === undefined || ones === undefined) return NaN;
      return tens * 10 + ones;
    }
    if (s.startsWith('零') && s.length > 1) {
      return CN_DIGITS[s.slice(1)];
    }
    if (s.length === 1) {
      const v = CN_DIGITS[s];
      return v === undefined ? NaN : v;
    }
    return NaN;
  }

  /** 判断匹配位置前面是不是否定语境（如"不要明天3点"） */
  function isNegated(text, index) {
    const before = text.slice(Math.max(0, index - 3), index);
    return /(?:不|别|勿|莫|没)$/.test(before) || /(?:不要|不用|不必|别在|别再|不是|不想)$/.test(before);
  }

  /**
   * 在文本中查找时间表达（HH:MM 或 X点[半|一刻|三刻|N分]），返回最早出现的匹配。
   * 返回 null 或 { index, length, hour24, minute, period, raw }
   */
  function findTime(text) {
    const re = /(?:(凌晨|清晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|夜晚)\s*)?(?:(\d{1,2})\s*:\s*(\d{1,2})|(\d{1,2}|[零一二两三四五六七八九十]{1,3})\s*[点时](?:\s*(半|一刻|三刻|\d{1,2}|[零一二两三四五六七八九十]{1,3})\s*分?)?)/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      if (isNegated(text, m.index)) continue;
      const period = m[1] || null;
      let hour;
      let minute;
      if (m[2] !== undefined) {
        hour = Number(m[2]);
        minute = Number(m[3]);
      } else {
        hour = cnToNumber(m[4]);
        const minRaw = m[5];
        if (minRaw === undefined) minute = 0;
        else if (minRaw === '半') minute = 30;
        else if (minRaw === '一刻') minute = 15;
        else if (minRaw === '三刻') minute = 45;
        else minute = cnToNumber(minRaw);
      }
      if (!Number.isFinite(hour) || !Number.isFinite(minute)) continue;
      if (hour < 0 || hour > 24 || minute < 0 || minute > 59) continue;
      return { index: m.index, length: m[0].length, hour, minute, period, raw: m[0] };
    }
    return null;
  }

  /** 把 12 小时制的钟点按时间段换算成 24 小时制，并返回跨日偏移 */
  function resolveHour(hour, period) {
    let h = hour;
    let dayShift = 0;
    if (h === 24) { h = 0; dayShift = 1; }
    if (!period) return { hour: h, dayShift };
    if (period === '下午' || period === '傍晚') {
      if (h < 12) h += 12;
    } else if (period === '晚上' || period === '夜里' || period === '夜晚') {
      if (h < 12) h += 12;
      else if (h === 12) { h = 0; dayShift += 1; }
    } else if (period === '中午') {
      if (h >= 1 && h <= 5) h += 12;
    } else if (period === '凌晨') {
      if (h === 12) h = 0;
    }
    return { hour: h, dayShift };
  }

  /** 从 working 中截掉 [index, index+length) 区间并插入占位符 */
  function cutAt(working, index, length) {
    return working.slice(0, index) + MARK + working.slice(index + length);
  }

  /** 清理标题：去掉占位符、首尾标点与"提醒我"等口语前缀/后缀 */
  function cleanTitle(working) {
    return working
      .split(MARK).join('')
      .replace(/[ \t\u3000]+/g, ' ')
      .replace(/^[\s,，。.、;；:：!！?？~～\-—]+/, '')
      .replace(/[\s,，。.、;；:：]+$/, '')
      .replace(/^(?:记得|别忘了|别忘记|提醒我|帮我记一下|帮我)\s*/, '')
      .replace(/\s*(?:提醒我|提醒)$/, '')
      .replace(/^[\s,，。.、;；:：!！?？~～\-—]+/, '')
      .trim();
  }

  /**
   * 解析自然语言文本。
   * 返回 { raw, title, hasReminder, remindAt, repeat, remindQueue, advanceMinutes, kind, matchedText }
   */
  function parseNaturalLanguage(rawText, nowInput) {
    const now = nowInput ? new Date(nowInput) : new Date();
    const raw = String(rawText === null || rawText === undefined ? '' : rawText);
    const normalized = raw
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/：/g, ':');
    const empty = {
      raw,
      title: raw.trim(),
      hasReminder: false,
      remindAt: null,
      repeat: null,
      remindQueue: null,
      advanceMinutes: 0,
      kind: null,
      matchedText: '',
    };
    if (!normalized.trim()) return empty;

    // 否定语境整体不识别：如"不要明天下午3点开会"、"别30分钟后提醒"
    if (/(?:不要|不用|不必|别在|别再|不|别|勿|莫|没)\s*(?:今天|明天|后天|大后天|今晚|明早|明晚|下周|下星期|周[一二三四五六日天]|每[天日晚早]|\d{1,2}\s*[点时:]|[一二三四五六七八九十]{1,3}\s*[点时]|\d+\s*(?:分钟|小时|天|周|秒钟?)\s*(?:之?后|以后))/.test(normalized)) {
      return Object.assign({}, empty, { title: raw.trim() });
    }

    let working = normalized;
    let advanceMinutes = 0;
    const matchedParts = [];

    // 1. 提取"提前 N 分钟/小时/天提醒我"
    const advanceRe = /[,，;；]?\s*提前\s*([0-9]+(?:\.[0-9]+)?|[零一二两三四五六七八九十半]+)\s*(分钟|分|小时|钟头|天)\s*(?:提醒(?:我)?)?/;
    const advMatch = advanceRe.exec(working);
    if (advMatch && !isNegated(working, advMatch.index)) {
      const val = cnToNumber(advMatch[1]);
      const unit = advMatch[2];
      const unitMinutes = unit === '分钟' || unit === '分' ? 1 : unit === '小时' || unit === '钟头' ? 60 : 1440;
      if (Number.isFinite(val) && val > 0) {
        advanceMinutes = Math.round(val * unitMinutes);
        matchedParts.push(advMatch[0]);
        working = cutAt(working, advMatch.index, advMatch[0].length);
      }
    }

    // 2. 周期提醒：每天 / 工作日 / 每周几 / 每月几号 + 可选时间
    const repeatDefs = [
      {
        re: /每(?:天|日|晚|早)/,
        build: (m) => {
          const impliedPeriod = m[0].endsWith('晚') ? '晚上' : m[0].endsWith('早') ? '早上' : null;
          return { base: { type: 'daily' }, impliedPeriod };
        },
      },
      {
        re: /每(?:个)?(?:法定)?工作日|(?:每个)?(?:法定)?工作日/,
        build: () => ({ base: { type: 'workdays' }, impliedPeriod: null }),
      },
      {
        re: /每(?:周|星期|礼拜)([一二三四五六日天1-7])/,
        build: (m) => ({ base: { type: 'weekly', weekday: WEEKDAY_MAP[m[1]] }, impliedPeriod: null }),
      },
      {
        re: /每(?:个)?月([0-9]{1,2}|[零一二两三四五六七八九十]{1,3})(?:号|日)/,
        build: (m) => {
          const day = cnToNumber(m[1]);
          if (!Number.isFinite(day) || day < 1 || day > 31) return null;
          return { base: { type: 'monthly', day }, impliedPeriod: null };
        },
      },
    ];

    let bestRepeat = null;
    for (const def of repeatDefs) {
      const m = def.re.exec(working);
      if (!m) continue;
      if (isNegated(working, m.index)) continue;
      const built = def.build(m);
      if (!built) continue;
      if (!bestRepeat || m.index < bestRepeat.index) {
        bestRepeat = { index: m.index, match: m, ...built };
      }
    }

    if (bestRepeat) {
      const phrase = bestRepeat.match[0];
      let trial = cutAt(working, bestRepeat.index, phrase.length);
      const tm = findTime(trial);
      let timeHour = null;
      let timeMinute = null;
      let accepted = false;
      if (tm) {
        const resolved = resolveHour(tm.hour, tm.period || bestRepeat.impliedPeriod);
        timeHour = resolved.hour;
        timeMinute = tm.minute;
        trial = cutAt(trial, tm.index, tm.length);
        matchedParts.push(phrase, tm.raw);
        accepted = true;
      } else if (/^每(?:天|日)?(?:晚|早)$/.test(phrase) || phrase === '每晚' || phrase === '每早') {
        const resolved = resolveHour(phrase.endsWith('晚') ? 8 : 8, bestRepeat.impliedPeriod);
        timeHour = resolved.hour;
        timeMinute = 0;
        matchedParts.push(phrase);
        accepted = true;
      }
      if (accepted) {
        const repeat = Object.assign({}, bestRepeat.base, {
          time: `${pad2(timeHour)}:${pad2(timeMinute)}`,
        });
        if (advanceMinutes > 0) repeat.advanceMinutes = advanceMinutes;
        const next = nextRepeatOccurrence(repeat, now);
        working = trial;
        let title = cleanTitle(working);
        if (!title) title = raw.trim();
        return {
          raw,
          title,
          hasReminder: true,
          remindAt: next ? next.getTime() : null,
          repeat,
          remindQueue: null,
          advanceMinutes,
          kind: 'repeat',
          matchedText: matchedParts.join(' ').replace(new RegExp(MARK, 'g'), '').trim(),
        };
      }
    }

    // 3. 倒计时：30分钟后 / 半小时后 / 2小时后 / 1天后 / 2周后
    const cdRe = /(半|[0-9]+(?:\.[0-9]+)?|[零一二两三四五六七八九十]+)\s*个?\s*(秒钟?|分钟|分|小时|钟头|天|日|周|星期|礼拜|个月)\s*(?:之?后|以后)/;
    const cd = cdRe.exec(working);
    if (cd && !isNegated(working, cd.index)) {
      const value = cnToNumber(cd[1]);
      const unitMs = UNIT_MS[cd[2]];
      if (Number.isFinite(value) && value > 0 && unitMs) {
        const remindAt = now.getTime() + Math.round(value * unitMs);
        working = cutAt(working, cd.index, cd[0].length);
        let title = cleanTitle(working);
        if (!title) title = raw.trim();
        return {
          raw,
          title,
          hasReminder: true,
          remindAt,
          repeat: null,
          remindQueue: null,
          advanceMinutes,
          kind: 'countdown',
          matchedText: cd[0],
        };
      }
    }

    // 4. 绝对日期 / 时间
    // 4.1 相对日期词
    const dayWordRe = /大后天|后天|明天|明日|今天|今日|今晚|明早|明晚/;
    const dayOffsetMap = { 今天: 0, 今日: 0, 今晚: 0, 明天: 1, 明日: 1, 明早: 1, 明晚: 1, 后天: 2, 大后天: 3 };
    const dayWords = [];
    let dm;
    const dayWordGlobal = new RegExp(dayWordRe.source, 'g');
    while ((dm = dayWordGlobal.exec(working)) !== null) {
      if (!isNegated(working, dm.index)) dayWords.push({ index: dm.index, raw: dm[0] });
    }

    // 4.2 星期（本周/下周/周几）
    const weekRe = /(下下|下|本|这)?(?:周|星期|礼拜)([一二三四五六日天1-7])/;
    let weekMatch = weekRe.exec(working);
    if (weekMatch && isNegated(working, weekMatch.index)) weekMatch = null;

    // 4.3 几月几号（可带年份）
    const mdRe = /(?:(\d{4})年)?(\d{1,2}|[零一二两三四五六七八九十]{1,3})月(\d{1,2}|[零一二两三四五六七八九十]{1,3})(?:日|号)/;
    let mdMatch = mdRe.exec(working);
    if (mdMatch && isNegated(working, mdMatch.index)) mdMatch = null;

    // 选择最早出现的日期表达
    const candidates = [];
    if (dayWords.length) candidates.push({ kind: 'dayword', index: dayWords[0].index });
    if (weekMatch) candidates.push({ kind: 'week', index: weekMatch.index });
    if (mdMatch) candidates.push({ kind: 'md', index: mdMatch.index });
    candidates.sort((a, b) => a.index - b.index);

    const dateCand = candidates[0] || null;

    if (dateCand) {
      let trial = working;
      let baseDate = null;
      let impliedPeriod = null;
      let prefix = null;
      let weekday = null;
      let yearGiven = false;

      if (dateCand.kind === 'dayword') {
        const w = dayWords.find((x) => x.index === dateCand.index);
        baseDate = addDays(startOfDay(now), dayOffsetMap[w.raw]);
        if (w.raw === '今晚') impliedPeriod = '晚上';
        if (w.raw === '明晚') impliedPeriod = '晚上';
        if (w.raw === '明早') impliedPeriod = '早上';
        trial = cutAt(trial, w.index, w.raw.length);
        matchedParts.push(w.raw);
      } else if (dateCand.kind === 'week') {
        prefix = weekMatch[1] || null;
        weekday = WEEKDAY_MAP[weekMatch[2]];
        trial = cutAt(trial, weekMatch.index, weekMatch[0].length);
        matchedParts.push(weekMatch[0]);
      } else {
        const y = mdMatch[1] ? Number(mdMatch[1]) : now.getFullYear();
        yearGiven = Boolean(mdMatch[1]);
        const mo = cnToNumber(mdMatch[2]);
        const da = cnToNumber(mdMatch[3]);
        if (!Number.isFinite(mo) || !Number.isFinite(da) || mo < 1 || mo > 12 || da < 1 || da > 31) {
          baseDate = null;
          dateCand.invalid = true;
        } else {
          baseDate = new Date(y, mo - 1, 1);
          baseDate.setDate(Math.min(da, daysInMonth(y, mo - 1)));
          baseDate = startOfDay(baseDate);
        }
        trial = cutAt(trial, mdMatch.index, mdMatch[0].length);
        matchedParts.push(mdMatch[0]);
      }

      if (dateCand.invalid) {
        // 非法日期忽略，按无日期时间处理
      } else {
        const tm = findTime(trial);
        // 只有单独的日期词（如"今天的项目…"）且不在句首/口语前缀后时，不当作提醒（避免把"今天的"误识别为时间）
        if (dateCand.kind === 'dayword' && !tm) {
          const w = dayWords.find((x) => x.index === dateCand.index);
          const beforeClean = working.slice(0, w.index).split(MARK).join('');
          const atStart = /^\s*(?:记得|别忘了|别忘记|提醒我|帮我记一下|帮我)?\s*$/.test(beforeClean);
          if (!atStart) {
            // 放弃日期词解析，继续尝试仅时间的解析
            dateCand.skip = true;
          }
        }
      }
      if (dateCand.skip) {
        // 不处理该日期词，后面走"只有时间"分支
      } else if (!dateCand.invalid) {
        const tm = findTime(trial);
        let hour;
        let minute;
        let dayShift = 0;
        if (tm) {
          const resolved = resolveHour(tm.hour, tm.period || impliedPeriod);
          hour = resolved.hour;
          minute = tm.minute;
          dayShift = resolved.dayShift;
          trial = cutAt(trial, tm.index, tm.length);
          matchedParts.push(tm.raw);
        } else {
          // 只有日期没有钟点时的默认时间
          hour = impliedPeriod === '晚上' ? 20 : impliedPeriod === '早上' ? 8 : 9;
          minute = 0;
        }

        if (dateCand.kind === 'week') {
          const monday = addDays(startOfDay(now), -((now.getDay() + 6) % 7));
          let target;
          if (prefix === '下下') target = addDays(monday, 14 + (weekday - 1));
          else if (prefix === '下') target = addDays(monday, 7 + (weekday - 1));
          else target = addDays(monday, weekday - 1);
          if (prefix !== '下' && prefix !== '下下') {
            const dtTest = new Date(target.getFullYear(), target.getMonth(), target.getDate(), hour, minute, 0, 0);
            if (dtTest.getTime() <= now.getTime()) target = addDays(target, 7);
          }
          baseDate = target;
        }

        if (dateCand.kind === 'md' && !yearGiven) {
          const dtTest = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), hour, minute, 0, 0);
          if (dtTest.getTime() <= now.getTime()) {
            baseDate = new Date(baseDate.getFullYear() + 1, baseDate.getMonth(), baseDate.getDate());
          }
        }

        const dt = new Date(
          baseDate.getFullYear(),
          baseDate.getMonth(),
          baseDate.getDate() + dayShift,
          hour,
          minute,
          0,
          0
        );
        let remindAt = dt.getTime() - advanceMinutes * 60000;
        working = trial;
        let title = cleanTitle(working);
        if (!title) title = raw.trim();
        return {
          raw,
          title,
          hasReminder: true,
          remindAt,
          repeat: null,
          remindQueue: null,
          advanceMinutes,
          kind: 'absolute',
          matchedText: matchedParts.join(' ').replace(new RegExp(MARK, 'g'), '').trim(),
        };
      }
    }

    // 5. 只有时间（如"下午3点开会" / "15:30 开会"）
    const onlyTime = findTime(working);
    if (onlyTime) {
      const resolved = resolveHour(onlyTime.hour, onlyTime.period);
      let base = startOfDay(now);
      let dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() + resolved.dayShift, resolved.hour, onlyTime.minute, 0, 0);
      if (dt.getTime() <= now.getTime()) {
        base = addDays(base, 1);
        dt = new Date(base.getFullYear(), base.getMonth(), base.getDate(), resolved.hour, onlyTime.minute, 0, 0);
      }
      let remindAt = dt.getTime() - advanceMinutes * 60000;
      working = cutAt(working, onlyTime.index, onlyTime.length);
      matchedParts.push(onlyTime.raw);
      let title = cleanTitle(working);
      if (!title) title = raw.trim();
      return {
        raw,
        title,
        hasReminder: true,
        remindAt,
        repeat: null,
        remindQueue: null,
        advanceMinutes,
        kind: 'absolute',
        matchedText: matchedParts.join(' ').replace(new RegExp(MARK, 'g'), '').trim(),
      };
    }

    // 没有识别到有效时间 → 原文返回
    return empty;
  }

  /**
   * 计算下一次周期提醒触发时间（考虑提前量）。
   * repeat: { type: 'daily'|'workdays'|'weekly'|'monthly', weekday?, day?, time: 'HH:mm', advanceMinutes? }
   */
  function nextRepeatOccurrence(repeat, fromInput) {
    if (!repeat || !repeat.time) return null;
    const from = fromInput ? new Date(fromInput) : new Date();
    const parts = String(repeat.time).split(':');
    const hh = Number(parts[0]);
    const mm = Number(parts[1] || 0);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
    const advance = Math.max(0, Number(repeat.advanceMinutes) || 0) * 60000;
    const threshold = from.getTime() + advance;
    const make = (y, mo, d) => new Date(y, mo, d, hh, mm, 0, 0);

    let candidate = null;
    if (repeat.type === 'daily') {
      let d = startOfDay(from);
      candidate = make(d.getFullYear(), d.getMonth(), d.getDate());
      if (candidate.getTime() <= threshold) {
        d = addDays(d, 1);
        candidate = make(d.getFullYear(), d.getMonth(), d.getDate());
      }
    } else if (repeat.type === 'workdays') {
      let d = startOfDay(from);
      for (let i = 0; i < 12; i++) {
        candidate = make(d.getFullYear(), d.getMonth(), d.getDate());
        const wd = d.getDay();
        if (wd !== 0 && wd !== 6 && candidate.getTime() > threshold) break;
        d = addDays(d, 1);
        candidate = null;
      }
    } else if (repeat.type === 'weekly') {
      const target = Number(repeat.weekday) || 1;
      let d = startOfDay(from);
      for (let i = 0; i < 15; i++) {
        const jsDay = d.getDay() === 0 ? 7 : d.getDay();
        candidate = make(d.getFullYear(), d.getMonth(), d.getDate());
        if (jsDay === target && candidate.getTime() > threshold) break;
        d = addDays(d, 1);
        candidate = null;
      }
    } else if (repeat.type === 'monthly') {
      const dayWanted = Math.min(Math.max(1, Number(repeat.day) || 1), 31);
      let y = from.getFullYear();
      let mo = from.getMonth();
      for (let i = 0; i < 4; i++) {
        candidate = make(y, mo, Math.min(dayWanted, daysInMonth(y, mo)));
        if (candidate.getTime() > threshold) break;
        mo += 1;
        if (mo > 11) { mo = 0; y += 1; }
        candidate = null;
      }
    } else {
      return null;
    }
    if (!candidate) return null;
    return new Date(candidate.getTime() - advance);
  }

  /** 周期规则的文字描述，如 "每周一 09:00" */
  function describeRepeat(repeat) {
    if (!repeat) return '';
    let rule;
    if (repeat.type === 'daily') rule = '每天';
    else if (repeat.type === 'workdays') rule = '工作日';
    else if (repeat.type === 'weekly') rule = `每周${WEEKDAY_NAMES[(Number(repeat.weekday) || 1) - 1]}`;
    else if (repeat.type === 'monthly') rule = `每月${repeat.day}号`;
    else rule = '';
    return `${rule} ${repeat.time || ''}`.trim();
  }

  /** 提醒时间的简短标签，如 "今天 15:00"、"每周一 09:00" */
  function formatReminder(remindAt, repeat, nowInput) {
    if (repeat) return describeRepeat(repeat);
    if (!remindAt) return '';
    const now = nowInput ? new Date(nowInput) : new Date();
    const d = new Date(remindAt);
    const diff = Math.round((startOfDay(d).getTime() - startOfDay(now).getTime()) / 86400000);
    let dayLabel;
    if (diff === 0) dayLabel = '今天';
    else if (diff === 1) dayLabel = '明天';
    else if (diff === 2) dayLabel = '后天';
    else if (diff === -1) dayLabel = '昨天';
    else if (d.getFullYear() === now.getFullYear()) dayLabel = `${d.getMonth() + 1}月${d.getDate()}日`;
    else dayLabel = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
    return `${dayLabel} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  /** 完整的日期时间文案：2026-12-28 15:00 周一 */
  function formatFullDateTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const wd = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())} 周${wd}`;
  }

  /** 本地日期键 YYYY-MM-DD */
  function dateKey(input) {
    const d = input ? new Date(input) : new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  return {
    parseNaturalLanguage,
    nextRepeatOccurrence,
    describeRepeat,
    formatReminder,
    formatFullDateTime,
    dateKey,
    cnToNumber,
    startOfDay,
    addDays,
    pad2,
  };
});
