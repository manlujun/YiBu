import { ICONS, esc, applyTheme } from './util.js';
import { openReminderPicker } from './picker.js';

const api = window.yibu;
const Nlp = window.YiBuNLP;

const inputEl = document.getElementById('input');
const chipsEl = document.getElementById('chips');
const pasteEl = document.getElementById('paste');
const errorEl = document.getElementById('error');

let state = null;
let composing = false;
let ignoreNl = false;
let overrideReminder = null; // { remindAt, repeat, remindQueue } | null
let lastParsedText = '';
let parsed = null;
let picker = null;
let pastePending = null; // { lines: string[] }

function setError(msg) {
  errorEl.textContent = msg || '';
}

function splitLines(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/^[\s\-*•·\d.、)）]+/, '').trim())
    .filter(Boolean);
}

function currentReminder() {
  if (overrideReminder) {
    if (overrideReminder.clear) return { hasReminder: false, remindAt: null, repeat: null, remindQueue: null };
    return { hasReminder: true, remindAt: overrideReminder.remindAt, repeat: overrideReminder.repeat || null, remindQueue: overrideReminder.remindQueue || null };
  }
  if (ignoreNl || !parsed || !parsed.hasReminder) return { hasReminder: false, remindAt: null, repeat: null, remindQueue: null };
  return { hasReminder: true, remindAt: parsed.remindAt, repeat: parsed.repeat, remindQueue: parsed.remindQueue };
}

function renderChips() {
  const text = inputEl.value;
  if (!composing) {
    if (text !== lastParsedText) {
      lastParsedText = text;
      parsed = Nlp.parseNaturalLanguage(text);
    }
  }
  const r = currentReminder();
  const parts = [];
  if (text.trim() && r.hasReminder) {
    const label = r.repeat ? Nlp.describeRepeat(r.repeat) : Nlp.formatReminder(r.remindAt, null);
    parts.push(`
      <span class="reminder-chip-btn" data-chip="edit" title="点击调整提醒时间">
        ${r.repeat ? ICONS.repeat : ICONS.clock}
        <span>${esc(label)}</span>
        <button class="chip-x" data-chip="ignore" title="忽略本次识别">${ICONS.close}</button>
      </span>`);
  }
  const title = parsed && parsed.hasReminder && !ignoreNl && !(overrideReminder && overrideReminder.clear) && parsed.title && parsed.title !== parsed.raw
    ? parsed.title
    : '';
  if (text.trim() && title && !overrideReminder) {
    parts.push(`<span class="chip muted">将保存为：${esc(title)}</span>`);
  }
  chipsEl.innerHTML = parts.join('');
}

chipsEl.addEventListener('click', (e) => {
  const editBtn = e.target.closest('[data-chip="edit"]');
  if (editBtn) {
    openPicker();
    return;
  }
  const xBtn = e.target.closest('[data-chip="ignore"]');
  if (xBtn) {
    e.stopPropagation();
    overrideReminder = null;
    ignoreNl = true;
    renderChips();
  }
});

function openPicker() {
  if (picker) return;
  const r = currentReminder();
  const existing = r.hasReminder ? { remindAt: r.remindAt, repeat: r.repeat, remindQueue: r.remindQueue } : null;
  api.quick.keepOpen(true);
  api.quick.setExpanded(true);
  picker = openReminderPicker({
    existing,
    taskTitle: parsed && parsed.hasReminder ? parsed.title : inputEl.value.trim(),
    allowClear: Boolean(existing),
    container: document.body,
    onApply: (result) => {
      picker = null;
      overrideReminder = { remindAt: result.remindAt, repeat: result.repeat, remindQueue: result.remindQueue };
      ignoreNl = false;
      renderChips();
      api.quick.setExpanded(false);
      api.quick.keepOpen(false);
      inputEl.focus();
    },
    onClear: () => {
      picker = null;
      overrideReminder = { clear: true };
      ignoreNl = false;
      renderChips();
      api.quick.setExpanded(false);
      api.quick.keepOpen(false);
      inputEl.focus();
    },
    onClose: () => {
      picker = null;
      api.quick.setExpanded(false);
      api.quick.keepOpen(Boolean(pastePending));
      inputEl.focus();
    },
  });
}

function showPasteBar(lines) {
  pastePending = { lines };
  const preview = lines.slice(0, 3).join(' / ') + (lines.length > 3 ? ' …' : '');
  pasteEl.hidden = false;
  pasteEl.innerHTML = `
    <span class="paste-text">检测到 ${lines.length} 行：${esc(preview)}</span>
    <button class="btn primary sm" data-paste="split">拆分为 ${lines.length} 条待办</button>
    <button class="btn sm" data-paste="project">存为项目</button>
    <button class="btn ghost sm" data-paste="cancel">取消</button>`;
  api.quick.keepOpen(true);
}

function cancelPaste() {
  pastePending = null;
  pasteEl.hidden = true;
  pasteEl.innerHTML = '';
  api.quick.keepOpen(false);
}

pasteEl.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-paste]');
  if (!btn || !pastePending) return;
  const action = btn.dataset.paste;
  const lines = pastePending.lines;
  if (action === 'cancel') {
    cancelPaste();
    inputEl.focus();
    return;
  }
  let res;
  if (action === 'split') {
    const items = lines.map((line) => {
      const p = Nlp.parseNaturalLanguage(line);
      if (p.hasReminder) {
        return { title: p.title, remindAt: p.remindAt, repeat: p.repeat, remindQueue: p.remindQueue };
      }
      return { title: line };
    });
    res = await api.dispatch({ type: 'tasks.addMany', payload: { items } });
  } else {
    const first = Nlp.parseNaturalLanguage(lines[0]);
    const title = first.hasReminder ? first.title : lines[0];
    const children = lines.slice(1).map((line) => {
      const p = Nlp.parseNaturalLanguage(line);
      return p.hasReminder
        ? { title: p.title, remindAt: p.remindAt, repeat: p.repeat }
        : { title: line };
    });
    res = await api.dispatch({ type: 'project.add', payload: { title, children } });
  }
  if (!res || !res.ok) {
    setError((res && res.error) || '保存失败');
    return;
  }
  cancelPaste();
  resetAndHide();
});

function resetAndHide() {
  inputEl.value = '';
  lastParsedText = '';
  parsed = null;
  ignoreNl = false;
  overrideReminder = null;
  composing = false;
  pastePending = null;
  pasteEl.hidden = true;
  pasteEl.innerHTML = '';
  chipsEl.innerHTML = '';
  errorEl.textContent = '';
  autoGrow();
  api.quick.keepOpen(false);
  api.quick.hide();
}

function autoGrow() {
  inputEl.style.height = 'auto';
  inputEl.style.height = `${Math.min(110, Math.max(34, inputEl.scrollHeight))}px`;
}

async function submit() {
  if (composing) return;
  const raw = inputEl.value;
  const trimmed = raw.trim();
  if (!trimmed) {
    resetAndHide();
    return;
  }
  const p = Nlp.parseNaturalLanguage(trimmed);
  const r = currentReminder();
  let title = trimmed;
  if (p.hasReminder && !ignoreNl && !(overrideReminder && overrideReminder.clear)) {
    title = p.title || trimmed;
  }
  const payload = { title };
  if (r.hasReminder) {
    payload.remindAt = r.remindAt;
    if (r.repeat) {
      payload.repeat = r.repeat;
      delete payload.remindAt;
    } else if (r.remindQueue && r.remindQueue.length) {
      payload.remindQueue = r.remindQueue;
    }
  }
  const res = await api.dispatch({ type: 'task.add', payload });
  if (!res || !res.ok) {
    setError((res && res.error) || '保存失败');
    return;
  }
  resetAndHide();
}

inputEl.addEventListener('compositionstart', () => {
  composing = true;
});

inputEl.addEventListener('compositionend', () => {
  composing = false;
  renderChips();
});

inputEl.addEventListener('input', () => {
  setError('');
  autoGrow();
  renderChips();
});

inputEl.addEventListener('keydown', (e) => {
  if (picker) return;
  if (e.key === 'Enter' && !e.altKey && !e.isComposing && !composing) {
    e.preventDefault();
    submit();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    if (pastePending) {
      cancelPaste();
      inputEl.focus();
    } else {
      resetAndHide();
    }
  }
});

inputEl.addEventListener('paste', (e) => {
  const text = (e.clipboardData || window.clipboardData).getData('text');
  const lines = splitLines(text);
  if (lines.length >= 2) {
    e.preventDefault();
    showPasteBar(lines);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !picker && !pastePending) {
    resetAndHide();
  }
});

api.onQuickShown(() => {
  state && applyTheme(state.settings);
  if (picker) {
    picker.close();
    picker = null;
  }
  cancelPaste();
  inputEl.value = '';
  lastParsedText = '';
  parsed = null;
  ignoreNl = false;
  overrideReminder = null;
  chipsEl.innerHTML = '';
  errorEl.textContent = '';
  autoGrow();
  api.quick.keepOpen(false);
  requestAnimationFrame(() => {
    inputEl.focus();
    const len = inputEl.value.length;
    inputEl.setSelectionRange(len, len);
  });
});

api.onState((next) => {
  state = next;
  applyTheme(next.settings);
});

(async () => {
  try {
    const init = await api.init();
    state = init.state;
    applyTheme(state.settings);
  } catch (err) {
    // 忽略
  }
  autoGrow();
})();
