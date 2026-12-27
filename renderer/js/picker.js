/* 时间提醒选择弹窗（倒计时 / 日期 / 重复），主窗口与快捷记录窗共用 */
import { ICONS, esc } from './util.js';

const Nlp = window.YiBuNLP;

const UNIT_MS = {
  minute: 60000,
  hour: 3600000,
  day: 86400000,
  week: 7 * 86400000,
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toDateInputValue(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function toTimeInputValue(ts) {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function parseLocalDate(dateStr, timeStr) {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  const tm = /^(\d{2}):(\d{2})$/.exec(String(timeStr || ''));
  if (!dm || !tm) return null;
  const d = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2]), 0, 0);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

function weekdayName(ts) {
  return ['日', '一', '二', '三', '四', '五', '六'][new Date(ts).getDay()];
}

/**
 * 打开提醒选择弹窗。
 * options: {
 *   existing: { remindAt, repeat, remindQueue } | null,
 *   taskTitle: string,
 *   container?: HTMLElement,
 *   allowClear?: boolean,
 *   onApply(result: { remindAt, repeat, remindQueue }),
 *   onClear?(),
 *   onClose?()
 * }
 */
export function openReminderPicker(options) {
  const opts = options || {};
  const existing = opts.existing || null;
  const container = opts.container || document.body;
  const allowClear = opts.allowClear !== false && Boolean(existing && (existing.remindAt || existing.repeat));

  const state = {
    tab: 'countdown',
    countdownValue: '30',
    countdownUnit: 'minute',
    dates: [],
    dateValue: '',
    timeValue: '09:00',
    repeatType: 'daily',
    weekday: 1,
    monthDay: 1,
    repeatTime: '09:00',
    error: '',
  };

  if (existing && existing.repeat) {
    state.tab = 'repeat';
    state.repeatType = existing.repeat.type || 'daily';
    state.weekday = existing.repeat.weekday || 1;
    state.monthDay = existing.repeat.day || 1;
    state.repeatTime = existing.repeat.time || '09:00';
  } else if (existing && existing.remindAt) {
    state.tab = 'date';
    state.dates = [toDateInputValue(existing.remindAt)];
    if (Array.isArray(existing.remindQueue)) {
      for (const ts of existing.remindQueue) {
        const v = toDateInputValue(ts);
        if (!state.dates.includes(v)) state.dates.push(v);
      }
    }
    state.dates.sort();
    state.dateValue = state.dates[0];
    state.timeValue = toTimeInputValue(existing.remindAt);
    state.repeatTime = state.timeValue;
  }

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop picker-backdrop';
  backdrop.innerHTML = `
    <div class="modal wide picker-modal" role="dialog" aria-modal="true" aria-label="设置时间提醒">
      <div class="modal-header">
        <h3 class="modal-title">时间提醒</h3>
        <button class="icon-btn sm" data-picker="close" title="关闭">${ICONS.close}</button>
      </div>
      <div class="modal-body">
        ${opts.taskTitle ? `<div class="picker-task">${esc(opts.taskTitle)}</div>` : ''}
        <div class="picker-tabs" role="tablist">
          <button type="button" data-tab="countdown" role="tab">倒计时</button>
          <button type="button" data-tab="date" role="tab">日期</button>
          <button type="button" data-tab="repeat" role="tab">重复</button>
        </div>
        <div class="picker-content" data-picker-content></div>
        <div class="picker-error" data-picker-error hidden></div>
        <div class="reminder-preview" data-picker-preview></div>
      </div>
      <div class="modal-footer">
        ${allowClear ? `<button type="button" class="btn danger sm" data-picker="clear">清除提醒</button>` : ''}
        <span class="spacer"></span>
        <button type="button" class="btn" data-picker="close">取消</button>
        <button type="button" class="btn primary" data-picker="save">保存</button>
      </div>
    </div>
  `;
  container.appendChild(backdrop);

  const contentEl = backdrop.querySelector('[data-picker-content]');
  const errorEl = backdrop.querySelector('[data-picker-error]');
  const previewEl = backdrop.querySelector('[data-picker-preview]');
  const saveBtn = backdrop.querySelector('[data-picker="save"]');

  function setError(msg) {
    state.error = msg || '';
    if (state.error) {
      errorEl.textContent = state.error;
      errorEl.hidden = false;
    } else {
      errorEl.hidden = true;
    }
  }

  function renderContent() {
    backdrop.querySelectorAll('.picker-tabs button').forEach((b) => {
      b.setAttribute('aria-selected', b.dataset.tab === state.tab ? 'true' : 'false');
    });
    if (state.tab === 'countdown') {
      contentEl.innerHTML = `
        <div class="form-row">
          <input type="number" class="field-input narrow" data-f="countdownValue" min="1" step="1" value="${esc(state.countdownValue)}" aria-label="倒计时数值">
          <select class="field-select" data-f="countdownUnit" aria-label="倒计时单位" style="flex:1">
            <option value="minute" ${state.countdownUnit === 'minute' ? 'selected' : ''}>分钟</option>
            <option value="hour" ${state.countdownUnit === 'hour' ? 'selected' : ''}>小时</option>
            <option value="day" ${state.countdownUnit === 'day' ? 'selected' : ''}>天</option>
            <option value="week" ${state.countdownUnit === 'week' ? 'selected' : ''}>周</option>
          </select>
        </div>
        <p class="form-hint">从当前时间起倒计时，到点后提醒。最长支持 52 周。</p>
      `;
    } else if (state.tab === 'date') {
      contentEl.innerHTML = `
        <div class="form-row">
          <input type="date" class="field-input" data-f="dateValue" value="${esc(state.dateValue)}" aria-label="提醒日期" style="flex:1.4">
          <input type="time" class="field-input narrow" data-f="timeValue" value="${esc(state.timeValue)}" aria-label="提醒时间">
          <button type="button" class="btn sm" data-picker="add-date">添加</button>
        </div>
        <div class="date-chips" data-date-chips>
          ${state.dates.length
            ? state.dates.map((d) => {
                const ts = parseLocalDate(d, state.timeValue);
                const label = ts ? `${d} 周${weekdayName(ts)} ${state.timeValue}` : d;
                return `<span class="date-chip">${esc(label)}<button type="button" data-picker="remove-date" data-date="${esc(d)}" title="移除">${ICONS.close}</button></span>`;
              }).join('')
            : '<span class="form-hint" style="margin:0">可添加多个指定日期，时间统一使用右侧的钟点。</span>'}
        </div>
        <p class="form-hint">选择单个或多个日期；点「添加」加入列表，保存时会使用列表中的日期（列表为空时使用当前行）。</p>
      `;
    } else {
      const weekdayOpts = ['一', '二', '三', '四', '五', '六', '日']
        .map((n, i) => `<option value="${i + 1}" ${Number(state.weekday) === i + 1 ? 'selected' : ''}>周${n}</option>`)
        .join('');
      contentEl.innerHTML = `
        <div class="form-row">
          <select class="field-select" data-f="repeatType" aria-label="重复类型" style="flex:1">
            <option value="daily" ${state.repeatType === 'daily' ? 'selected' : ''}>每天</option>
            <option value="workdays" ${state.repeatType === 'workdays' ? 'selected' : ''}>法定工作日（周一至周五）</option>
            <option value="weekly" ${state.repeatType === 'weekly' ? 'selected' : ''}>每周几</option>
            <option value="monthly" ${state.repeatType === 'monthly' ? 'selected' : ''}>每月几号</option>
          </select>
          <input type="time" class="field-input narrow" data-f="repeatTime" value="${esc(state.repeatTime)}" aria-label="重复提醒时间">
        </div>
        ${state.repeatType === 'weekly' ? `<div class="form-row"><span class="unit">每周</span><select class="field-select" data-f="weekday" aria-label="每周几" style="flex:1">${weekdayOpts}</select></div>` : ''}
        ${state.repeatType === 'monthly' ? `<div class="form-row"><span class="unit">每月</span><input type="number" class="field-input narrow" data-f="monthDay" min="1" max="31" value="${esc(String(state.monthDay))}" aria-label="每月几号"><span class="unit">号（当月没有该日期时取当月最后一天）</span></div>` : ''}
        <p class="form-hint">支持每天、法定工作日、每周几、每月几号四类周期提醒；到点提醒后会自动计算下一次时间。</p>
      `;
    }
    updatePreview();
  }

  function currentDraft() {
    const now = Date.now();
    if (state.tab === 'countdown') {
      const val = Number(state.countdownValue);
      const unit = state.countdownUnit;
      const unitLabel = { minute: '分钟', hour: '小时', day: '天', week: '周' }[unit];
      if (!Number.isFinite(val) || val <= 0) return { error: '请输入大于 0 的倒计时时长' };
      const ms = val * UNIT_MS[unit];
      if (ms > 52 * 7 * 86400000) return { error: '倒计时最长支持 52 周' };
      const remindAt = now + Math.round(ms);
      return {
        remindAt,
        repeat: null,
        remindQueue: [],
        preview: `将在<strong> ${esc(Nlp.formatReminder(remindAt, null, now))}</strong> 提醒（约 ${esc(Nlp.formatFullDateTime(remindAt))}）`,
      };
    }
    if (state.tab === 'date') {
      let dates = state.dates.slice();
      if (!dates.length && state.dateValue) dates = [state.dateValue];
      if (!dates.length) return { error: '请至少选择一个日期' };
      const list = [];
      for (const d of dates) {
        const dt = parseLocalDate(d, state.timeValue);
        if (!dt) return { error: '日期或时间格式不正确' };
        list.push(dt.getTime());
      }
      list.sort((a, b) => a - b);
      const future = list.filter((ts) => ts > now);
      if (!future.length) return { error: '所选时间已过去，请选择将来的时间' };
      const remindAt = future[0];
      const remindQueue = future.slice(1);
      const preview = `首次提醒：<strong>${esc(Nlp.formatReminder(remindAt, null, now))}</strong>${remindQueue.length ? `，另设 ${remindQueue.length} 个日期` : ''}（${esc(Nlp.formatFullDateTime(remindAt))}）`;
      return { remindAt, repeat: null, remindQueue, preview };
    }
    const tm = /^(\d{2}):(\d{2})$/.exec(state.repeatTime || '');
    if (!tm) return { error: '请选择有效的提醒时间' };
    const repeat = { type: state.repeatType, time: state.repeatTime };
    if (state.repeatType === 'weekly') repeat.weekday = Number(state.weekday) || 1;
    if (state.repeatType === 'monthly') {
      const day = Number(state.monthDay);
      if (!Number.isFinite(day) || day < 1 || day > 31) return { error: '每月日期需在 1 到 31 之间' };
      repeat.day = Math.round(day);
    }
    const next = Nlp.nextRepeatOccurrence(repeat, new Date(now));
    if (!next) return { error: '无法计算下一次提醒时间' };
    return {
      remindAt: next.getTime(),
      repeat,
      remindQueue: [],
      preview: `重复规则：<strong>${esc(Nlp.describeRepeat(repeat))}</strong>，下次提醒：<strong>${esc(Nlp.formatReminder(next.getTime(), null, now))}</strong>`,
    };
  }

  function updatePreview() {
    const draft = currentDraft();
    if (draft.error) {
      previewEl.innerHTML = `<span class="text-muted">${esc(draft.error)}</span>`;
    } else {
      previewEl.innerHTML = draft.preview;
    }
  }

  function syncInputs() {
    contentEl.querySelectorAll('[data-f]').forEach((input) => {
      const key = input.dataset.f;
      if (key === 'countdownValue') state.countdownValue = input.value;
      else if (key === 'countdownUnit') state.countdownUnit = input.value;
      else if (key === 'dateValue') state.dateValue = input.value;
      else if (key === 'timeValue') state.timeValue = input.value;
      else if (key === 'repeatType') state.repeatType = input.value;
      else if (key === 'repeatTime') state.repeatTime = input.value;
      else if (key === 'weekday') state.weekday = Number(input.value);
      else if (key === 'monthDay') state.monthDay = Number(input.value);
    });
  }

  function close() {
    document.removeEventListener('keydown', onKeydown, true);
    backdrop.remove();
    if (typeof opts.onClose === 'function') opts.onClose();
  }

  function save() {
    syncInputs();
    const draft = currentDraft();
    if (draft.error) {
      setError(draft.error);
      return;
    }
    setError('');
    const result = { remindAt: draft.remindAt, repeat: draft.repeat, remindQueue: draft.remindQueue };
    close();
    if (typeof opts.onApply === 'function') opts.onApply(result);
  }

  function onKeydown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') {
      e.preventDefault();
      e.stopPropagation();
      save();
    }
  }

  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) close();
  });

  backdrop.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      syncInputs();
      state.tab = tabBtn.dataset.tab;
      setError('');
      renderContent();
      return;
    }
    const act = e.target.closest('[data-picker]');
    if (!act) return;
    const action = act.dataset.picker;
    if (action === 'close') close();
    else if (action === 'save') save();
    else if (action === 'clear') {
      if (typeof opts.onClear === 'function') {
        close();
        opts.onClear();
      }
    } else if (action === 'add-date') {
      syncInputs();
      if (!state.dateValue) {
        setError('请先选择日期');
        return;
      }
      if (!state.dates.includes(state.dateValue)) {
        state.dates.push(state.dateValue);
        state.dates.sort();
      }
      setError('');
      renderContent();
    } else if (action === 'remove-date') {
      syncInputs();
      const d = act.dataset.date;
      state.dates = state.dates.filter((x) => x !== d);
      renderContent();
    }
  });

  backdrop.addEventListener('input', (e) => {
    if (e.target.matches('[data-f]')) {
      syncInputs();
      if (e.target.dataset.f === 'timeValue' && state.tab === 'date') {
        // 更新时间文案里的钟点
        contentEl.querySelectorAll('.date-chip').forEach((chip) => {
          const dateStr = chip.querySelector('[data-date]')?.dataset.date;
          const ts = parseLocalDate(dateStr, state.timeValue);
          if (ts && chip.firstChild) chip.firstChild.textContent = `${dateStr} 周${weekdayName(ts)} ${state.timeValue}`;
        });
      }
      if (e.target.dataset.f === 'repeatType') {
        renderContent();
        return;
      }
      setError('');
      updatePreview();
    }
  });

  backdrop.addEventListener('change', (e) => {
    if (e.target.matches('[data-f]')) {
      const key = e.target.dataset.f;
      syncInputs();
      if (key === 'repeatType') {
        renderContent();
        return;
      }
      if (key === 'timeValue') {
        const dateInput = contentEl.querySelector('[data-f="dateValue"]');
        if (dateInput) state.dateValue = dateInput.value;
        renderContent();
        return;
      }
      updatePreview();
    }
  });

  document.addEventListener('keydown', onKeydown, true);
  renderContent();
  setTimeout(() => {
    const first = contentEl.querySelector('input, select');
    if (first) first.focus();
  }, 30);

  return { close, element: backdrop, saveButton: saveBtn };
}
