/* 主窗口入口：状态同步、渲染编排、输入与交互事件 */
import { ICONS, esc, applyTheme, extractLinks } from './util.js';
import { renderTodoList, renderDoneList } from './list.js';
import * as Modals from './modals.js';
import { bindDragAndDrop } from './drag.js';

const api = window.yibu;
const Nlp = window.YiBuNLP;

const $ = (id) => document.getElementById(id);

const el = {
  list: $('list'),
  countTodo: $('countTodo'),
  countDone: $('countDone'),
  bannerSlot: $('bannerSlot'),
  composer: $('composer'),
  composerInput: $('composerInput'),
  composerSubmit: $('composerSubmit'),
  composerChips: $('composerChips'),
  pasteBar: $('pasteBar'),
  doneToolbar: $('doneToolbar'),
  btnTrash: $('btnTrash'),
  btnClearDone: $('btnClearDone'),
  snackbar: $('snackbar'),
  toastStack: $('toastStack'),
  modalLayer: $('modalLayer'),
  resizeLayer: $('resizeLayer'),
  btnOrganize: $('btnOrganize'),
  btnSearch: $('btnSearch'),
  btnReview: $('btnReview'),
  btnPin: $('btnPin'),
  btnSettings: $('btnSettings'),
  btnMin: $('btnMin'),
  btnClose: $('btnClose'),
  btnAddMenu: $('btnAddMenu'),
  tabs: Array.from(document.querySelectorAll('.tab')),
};

let state = null;
let initInfo = null;

const ui = {
  tab: 'todo',
  editing: null, // { kind:'task'|'project'|'child', id, projectId, draft }
  addingChild: null,
  composerMode: 'task',
  nlIgnored: false,
  nlOverride: null,
  lastParsedText: '',
  parsed: null,
  pastePending: null,
  highlightKey: null,
  starPopKey: null,
  winInfo: { pinMode: 'normal', positionLocked: false, locked: false },
  composing: false,
  clearDoneConfirm: false,
};

let snackTimer = null;
let highlightTimer = null;
let starPopTimer = null;

/* ---------------- 提示条与通知 ---------------- */

function hideSnackbar() {
  el.snackbar.hidden = true;
  el.snackbar.innerHTML = '';
}

function showSnackbar(message, opts) {
  const options = opts || {};
  el.snackbar.innerHTML = `<span>${esc(message)}</span>${options.undo ? '<button class="snack-action" data-snack="undo">撤销</button>' : ''}`;
  el.snackbar.hidden = false;
  const undoBtn = el.snackbar.querySelector('[data-snack="undo"]');
  if (undoBtn) {
    undoBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await doUndo();
    });
  }
  clearTimeout(snackTimer);
  snackTimer = setTimeout(hideSnackbar, options.duration || (options.undo ? 5200 : 2600));
}

function pushToast({ title, body, actions }) {
  const elToast = document.createElement('div');
  elToast.className = 'toast';
  const actionHtml = Array.isArray(actions) && actions.length
    ? `<div class="toast-actions">${actions.map((a, i) => `<button class="btn sm ${a.primary ? 'primary' : ''}" data-toast-action="${i}">${esc(a.label)}</button>`).join('')}</div>`
    : '';
  elToast.innerHTML = `<div class="toast-title">${title}</div>${body ? `<div class="toast-body">${esc(body)}</div>` : ''}${actionHtml}`;
  if (Array.isArray(actions)) {
    elToast.querySelectorAll('[data-toast-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = actions[Number(btn.dataset.toastAction)];
        elToast.remove();
        if (act && typeof act.onClick === 'function') act.onClick();
      });
    });
  }
  el.toastStack.appendChild(elToast);
  setTimeout(() => elToast.remove(), 12000);
}

/* ---------------- 核心操作 ---------------- */

async function dispatch(action) {
  const res = await api.dispatch(action);
  if (res && res.state) {
    state = res.state;
    applyTheme(state.settings);
  }
  if (res && res.ok) render();
  return res || { ok: false, error: '操作无响应' };
}

async function doUndo() {
  const res = await api.undo();
  if (res && res.state) {
    state = res.state;
    applyTheme(state.settings);
    render();
  }
  if (res && !res.ok) showSnackbar(res.error || '没有可撤销的操作');
}

/* ---------------- 渲染 ---------------- */

function getYesterdayPending() {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return state.tasks.filter((t) => !t.completed && t.createdAt < todayStart);
}

function updatePinButton() {
  const info = ui.winInfo || {};
  const mode = info.pinMode || 'normal';
  el.btnPin.dataset.pin = mode;
  el.btnPin.classList.toggle('is-active', mode === 'top' || mode === 'desktop');
  el.btnPin.title = mode === 'normal'
    ? '窗口：普通（点击切换为置顶）'
    : mode === 'top'
      ? '窗口：置顶（点击切换为固定桌面）'
      : '窗口：固定桌面且位置锁定（点击切换为普通）';
  document.body.classList.toggle('is-locked', Boolean(info.locked));
}

function renderBanners() {
  if (ui.tab !== 'todo') {
    el.bannerSlot.innerHTML = '';
    return;
  }
  const parts = [];
  const yesterday = getYesterdayPending();
  const todayKey = Nlp.dateKey(new Date());
  if (yesterday.length && state.meta.yesterdayReviewedFor !== todayKey) {
    parts.push(`
      <div class="banner warn">
        <span class="banner-icon">${ICONS.bell}</span>
        <span class="banner-text">昨日还有 <strong>${yesterday.length}</strong> 项未完成，逐条核对或顺延到今天</span>
        <span class="banner-actions">
          <button class="banner-primary" data-banner="yesterday-open">去整理</button>
          <button class="banner-close" data-banner="yesterday-dismiss" title="今天不再提示">${ICONS.close}</button>
        </span>
      </div>`);
  }
  if (!state.settings.autoStart && !state.settings.autoStartHintDismissed) {
    parts.push(`
      <div class="banner">
        <span class="banner-icon">${ICONS.rocket}</span>
        <span class="banner-text">开启开机自启，重启后也能准时提醒</span>
        <span class="banner-actions">
          <button class="banner-primary" data-banner="autostart-on">一键开启</button>
          <button class="banner-close" data-banner="autostart-dismiss" title="不再提示">${ICONS.close}</button>
        </span>
      </div>`);
  }
  el.bannerSlot.innerHTML = parts.join('');
}

function autoSizeInline(ta) {
  if (!ta) return;
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(140, Math.max(24, ta.scrollHeight))}px`;
}

function renderList() {
  const active = document.activeElement;
  let caret = null;
  if (active && active.matches && active.matches('.inline-edit')) {
    caret = { start: active.selectionStart, end: active.selectionEnd };
  }
  const scrollTop = el.list.scrollTop;
  el.list.innerHTML = ui.tab === 'todo' ? renderTodoList(state, ui) : renderDoneList(state, ui);
  el.list.scrollTop = scrollTop;
  if (caret && ui.editing) {
    const ta = el.list.querySelector('.inline-edit');
    if (ta) {
      ta.focus();
      try { ta.setSelectionRange(caret.start, caret.end); } catch (err) { /* 忽略 */ }
      autoSizeInline(ta);
    }
  }
  if (ui.addingChild) {
    const input = el.list.querySelector(`[data-add-child-input="${CSS.escape(ui.addingChild)}"]`);
    if (input) input.focus();
  }
}

function splitLines(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/^[\s\-*•·\d.、)）]+/, '').trim())
    .filter(Boolean);
}

function currentComposerReminder() {
  if (ui.nlOverride) {
    if (ui.nlOverride.clear) return { hasReminder: false, remindAt: null, repeat: null, remindQueue: null };
    return { hasReminder: true, remindAt: ui.nlOverride.remindAt, repeat: ui.nlOverride.repeat || null, remindQueue: ui.nlOverride.remindQueue || null };
  }
  if (ui.nlIgnored || !ui.parsed || !ui.parsed.hasReminder) {
    return { hasReminder: false, remindAt: null, repeat: null, remindQueue: null };
  }
  return { hasReminder: true, remindAt: ui.parsed.remindAt, repeat: ui.parsed.repeat, remindQueue: ui.parsed.remindQueue };
}

function renderComposerChips() {
  if (ui.composerMode === 'project') {
    el.composerChips.innerHTML = '<span class="chip">新建项目模式 · 输入项目名称后回车</span>';
    el.composerChips.hidden = false;
    updateComposerSubmit();
    return;
  }
  const text = el.composerInput.value;
  if (!ui.composing && text !== ui.lastParsedText) {
    ui.lastParsedText = text;
    ui.parsed = Nlp.parseNaturalLanguage(text);
  }
  const r = currentComposerReminder();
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
  if (text.trim() && ui.parsed && ui.parsed.hasReminder && !ui.nlIgnored && !ui.nlOverride && ui.parsed.title && ui.parsed.title !== ui.parsed.raw) {
    parts.push(`<span class="chip muted">将保存为：${esc(ui.parsed.title)}</span>`);
  }
  el.composerChips.innerHTML = parts.join('');
  updateComposerSubmit();
}

function updateComposerSubmit() {
  const text = el.composerInput.value.trim();
  el.composerSubmit.textContent = ui.composerMode === 'project' ? '创建' : '添加';
  el.composerSubmit.classList.toggle('is-idle', !text);
}

function renderComposer() {
  const isDone = ui.tab === 'done';
  el.doneToolbar.hidden = !isDone;
  el.composer.hidden = isDone;
  el.composerChips.hidden = isDone;
  if (isDone) el.pasteBar.hidden = true;
  el.composer.classList.toggle('is-project-mode', ui.composerMode === 'project' && !isDone);
  el.composerInput.placeholder = ui.composerMode === 'project'
    ? '输入项目名称，回车创建项目…'
    : '+ 随手记点什么…（如：明天下午3点开会 / 30分钟后喝水）';
  if (!isDone) renderComposerChips();
  updateComposerSubmit();
}

function renderDoneToolbar() {
  const doneTasks = state.tasks.filter((t) => t.completed).length;
  const doneProjects = state.projects.filter((p) => p.completed).length;
  const doneCount = doneTasks + doneProjects;
  const trashCount = state.trash.length;
  el.btnTrash.innerHTML = `${ICONS.trash}<span>回收站${trashCount ? `（${trashCount}）` : ''}</span>`;
  if (!ui.clearDoneConfirm) el.btnClearDone.textContent = '清空已完成';
  el.btnClearDone.disabled = doneCount === 0;
  el.btnClearDone.style.opacity = doneCount === 0 ? '0.45' : '';
}

function render() {
  if (!state) return;
  applyTheme(state.settings);
  const todoCount = state.tasks.filter((t) => !t.completed).length + state.projects.filter((p) => !p.completed).length;
  const doneCount = state.tasks.filter((t) => t.completed).length + state.projects.filter((p) => p.completed).length;
  el.countTodo.textContent = String(todoCount);
  el.countDone.textContent = String(doneCount);
  el.tabs.forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === ui.tab ? 'true' : 'false'));
  el.btnReview.hidden = ui.tab !== 'done';
  el.btnOrganize.hidden = ui.tab !== 'todo';
  el.btnPin.disabled = false;
  updatePinButton();
  renderBanners();
  renderList();
  renderDoneToolbar();
  renderComposer();
}

/* ---------------- 上下文对象（供弹窗 / 拖拽使用） ---------------- */

const appCtx = {
  api,
  getState: () => state,
  getInitInfo: () => initInfo,
  dispatch,
  render: () => render(),
  showSnackbar,
  jumpToResult,
  extractLinksForNote: (text) => extractLinks(text),
  previewSettings: (settings) => applyTheme(settings),
  applyStateSnapshot: (snapshot) => {
    if (!snapshot) return;
    state = snapshot;
    applyTheme(state.settings);
    render();
  },
  getComposerText: () => el.composerInput.value,
  getComposerReminder: () => {
    const r = currentComposerReminder();
    return r.hasReminder ? { remindAt: r.remindAt, repeat: r.repeat, remindQueue: r.remindQueue } : null;
  },
  setComposerReminder: (result) => {
    ui.nlOverride = { remindAt: result.remindAt, repeat: result.repeat || null, remindQueue: result.remindQueue || [] };
    ui.nlIgnored = false;
    renderComposerChips();
  },
  clearComposerReminder: () => {
    ui.nlOverride = { clear: true };
    ui.nlIgnored = false;
    renderComposerChips();
  },
  focusComposerIfIdle: () => {
    if (!Modals.hasModal() && ui.tab === 'todo') el.composerInput.focus();
  },
  isEditing: () => Boolean(ui.editing),
  isModalOpen: () => Modals.hasModal() || Modals.isMenuOpen(),
};

/* ---------------- 行内编辑 ---------------- */

function findItemForEdit(kind, id, projectId) {
  if (kind === 'task') return state.tasks.find((t) => t.id === id) || null;
  if (kind === 'project') return state.projects.find((p) => p.id === id) || null;
  if (kind === 'child') {
    const p = state.projects.find((x) => x.id === projectId);
    return p ? p.children.find((c) => c.id === id) || null : null;
  }
  return null;
}

function startEditing(kind, id, projectId) {
  const item = findItemForEdit(kind, id, projectId);
  if (!item) return;
  if (kind === 'child') {
    const p = state.projects.find((x) => x.id === projectId);
    if (p && p.completed) return;
  }
  ui.editing = { kind, id, projectId: projectId || null, draft: item.title };
  Modals.closeMenu();
  render();
  const ta = el.list.querySelector('.inline-edit');
  if (ta) {
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    autoSizeInline(ta);
  }
}

function cancelEditing() {
  if (!ui.editing) return;
  ui.editing = null;
  render();
}

async function commitEditing() {
  const e = ui.editing;
  if (!e) return;
  ui.editing = null;
  const title = String(e.draft === undefined ? '' : e.draft).trim();
  if (!title) {
    render();
    return;
  }
  if (e.kind === 'task') await dispatch({ type: 'task.update', payload: { id: e.id, patch: { title } } });
  else if (e.kind === 'project') await dispatch({ type: 'project.update', payload: { id: e.id, patch: { title } } });
  else if (e.kind === 'child') await dispatch({ type: 'child.update', payload: { projectId: e.projectId, childId: e.id, patch: { title } } });
  render();
}

/* ---------------- 输入区 ---------------- */

function resetComposerState() {
  el.composerInput.value = '';
  ui.lastParsedText = '';
  ui.parsed = null;
  ui.nlIgnored = false;
  ui.nlOverride = null;
  ui.pastePending = null;
  el.pasteBar.hidden = true;
  el.pasteBar.innerHTML = '';
  renderComposerChips();
  updateComposerSubmit();
}

function exitProjectMode() {
  ui.composerMode = 'task';
  renderComposer();
}

async function submitComposer() {
  if (ui.composing) return;
  const raw = el.composerInput.value;
  const trimmed = raw.trim();
  if (!trimmed) return;
  if (ui.composerMode === 'project') {
    const res = await dispatch({ type: 'project.add', payload: { title: trimmed } });
    if (!res.ok) {
      showSnackbar(res.error || '创建项目失败');
      return;
    }
    ui.composerMode = 'task';
    resetComposerState();
    exitProjectMode();
    return;
  }
  const p = Nlp.parseNaturalLanguage(trimmed);
  const r = currentComposerReminder();
  let title = trimmed;
  if (p.hasReminder && !ui.nlIgnored && !(ui.nlOverride && ui.nlOverride.clear)) {
    title = p.title || trimmed;
  }
  const payload = { title };
  if (r.hasReminder) {
    if (r.repeat) {
      payload.repeat = r.repeat;
    } else {
      payload.remindAt = r.remindAt;
      if (r.remindQueue && r.remindQueue.length) payload.remindQueue = r.remindQueue;
    }
  }
  const res = await dispatch({ type: 'task.add', payload });
  if (!res.ok) {
    showSnackbar(res.error || '添加失败');
    return;
  }
  resetComposerState();
  el.composerInput.focus();
}

function showComposerPaste(lines) {
  ui.pastePending = { lines };
  const preview = lines.slice(0, 2).join(' / ') + (lines.length > 2 ? ' …' : '');
  el.pasteBar.hidden = false;
  el.composerInput.value = '';
  el.composerChips.innerHTML = '';
  el.pasteBar.innerHTML = `
    <span class="paste-text">检测到 ${lines.length} 行文字${preview ? `：${esc(preview)}` : ''}</span>
    <button class="btn sm" data-paste="split">拆分为 ${lines.length} 条待办</button>
    <button class="btn sm" data-paste="project">存为项目</button>
    <button class="btn ghost sm" data-paste="cancel">取消</button>`;
}

function cancelComposerPaste() {
  ui.pastePending = null;
  el.pasteBar.hidden = true;
  el.pasteBar.innerHTML = '';
}

el.pasteBar.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-paste]');
  if (!btn || !ui.pastePending) return;
  const action = btn.dataset.paste;
  const lines = ui.pastePending.lines;
  if (action === 'cancel') {
    cancelComposerPaste();
    el.composerInput.focus();
    return;
  }
  if (action === 'split') {
    const items = lines.map((line) => {
      const p = Nlp.parseNaturalLanguage(line);
      if (!p.hasReminder) return { title: line };
      const out = { title: p.title };
      if (p.repeat) out.repeat = p.repeat;
      else {
        out.remindAt = p.remindAt;
        if (p.remindQueue && p.remindQueue.length) out.remindQueue = p.remindQueue;
      }
      return out;
    });
    const res = await dispatch({ type: 'tasks.addMany', payload: { items } });
    if (res.ok) {
      cancelComposerPaste();
      resetComposerState();
      showSnackbar(res.toast || `已添加 ${items.length} 条待办`);
    }
    return;
  }
  if (action === 'project') {
    const firstParsed = Nlp.parseNaturalLanguage(lines[0]);
    const defaultTitle = firstParsed.hasReminder ? firstParsed.title : lines[0];
    Modals.openPromptModal(appCtx, {
      title: '存为项目',
      desc: `将 ${lines.length} 行内容保存为项目：项目名称如下（默认取第一行），其余 ${Math.max(0, lines.length - 1)} 行作为子事项。`,
      placeholder: '项目名称',
      value: defaultTitle,
      confirmLabel: '创建项目',
      onConfirm: async (value) => {
        if (!value) return { ok: false, error: '项目名称不能为空' };
        const children = lines.slice(1).map((line) => {
          const p = Nlp.parseNaturalLanguage(line);
          if (!p.hasReminder) return { title: line };
          const out = { title: p.title };
          if (p.repeat) out.repeat = p.repeat;
          else {
            out.remindAt = p.remindAt;
          }
          return out;
        });
        const res = await dispatch({ type: 'project.add', payload: { title: value, children } });
        if (res.ok) {
          cancelComposerPaste();
          resetComposerState();
          showSnackbar(`已创建项目「${value}」`);
        }
        return res;
      },
    });
  }
});

el.composer.addEventListener('click', (e) => {
  if (e.target.closest('#composerChips')) return;
  if (e.target.closest('#composerSubmit')) return;
});

el.composerSubmit.addEventListener('click', submitComposer);

el.composerChips.addEventListener('click', (e) => {
  if (e.target.closest('[data-chip="ignore"]')) {
    e.stopPropagation();
    ui.nlOverride = null;
    ui.nlIgnored = true;
    renderComposerChips();
    el.composerInput.focus();
    return;
  }
  if (e.target.closest('[data-chip="edit"]')) {
    Modals.openQuickReminderForComposer(appCtx);
  }
});

el.composerInput.addEventListener('compositionstart', () => { ui.composing = true; });
el.composerInput.addEventListener('compositionend', () => {
  ui.composing = false;
  renderComposerChips();
});
el.composerInput.addEventListener('input', () => {
  updateComposerSubmit();
  if (ui.pastePending) cancelComposerPaste();
  renderComposerChips();
});
el.composerInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing && !ui.composing) {
    e.preventDefault();
    submitComposer();
  } else if (e.key === 'Escape') {
    if (ui.pastePending) {
      cancelComposerPaste();
      e.stopPropagation();
    } else if (ui.composerMode === 'project') {
      exitProjectMode();
      e.stopPropagation();
    }
  }
});
el.composerInput.addEventListener('paste', (e) => {
  const text = (e.clipboardData || window.clipboardData).getData('text');
  const lines = splitLines(text);
  if (lines.length >= 2) {
    e.preventDefault();
    showComposerPaste(lines);
  }
});

/* ---------------- 列表事件 ---------------- */

function getTargetFromEvent(e) {
  const t = e.target instanceof Element ? e.target : null;
  if (!t) return null;
  const row = t.closest('[data-kind]');
  if (!row) return null;
  const kind = row.dataset.kind;
  const id = row.dataset.id;
  if (!kind || !id) return null;
  return { kind, id, projectId: row.dataset.projectId || null };
}

function reminderTargetOf(target) {
  if (target.kind === 'task') return { kind: 'task', id: target.id };
  if (target.kind === 'child') return { kind: 'child', id: target.id, projectId: target.projectId };
  return null;
}

el.list.addEventListener('click', async (e) => {
  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  const kind = actionEl.dataset.kind || (actionEl.closest('[data-kind]') || {}).dataset?.kind;
  const id = actionEl.dataset.id || (actionEl.closest('[data-kind]') || {}).dataset?.id;
  const projectId = actionEl.dataset.projectId || null;

  if (action === 'toggle') {
    if (actionEl.tagName === 'BUTTON' && actionEl.classList.contains('check')) e.preventDefault();
    if (kind === 'task') await dispatch({ type: 'task.toggle', payload: { id, via: 'todo' } });
    else if (kind === 'project') await dispatch({ type: 'project.toggle', payload: { id } });
    return;
  }
  if (action === 'toggle-child') {
    await dispatch({ type: 'project.toggleChild', payload: { projectId, childId: id, via: 'todo' } });
    return;
  }
  if (action === 'star') {
    const item = findItemForEdit(kind, id);
    if (!item) return;
    ui.starPopKey = `${kind}:${id}`;
    clearTimeout(starPopTimer);
    starPopTimer = setTimeout(() => { ui.starPopKey = null; }, 450);
    if (kind === 'task') await dispatch({ type: 'task.update', payload: { id, patch: { starred: !item.starred } } });
    else if (kind === 'project') await dispatch({ type: 'project.update', payload: { id, patch: { starred: !item.starred } } });
    return;
  }
  if (action === 'expand') {
    const p = state.projects.find((x) => x.id === id);
    if (p) await dispatch({ type: 'project.expand', payload: { id, expanded: !p.expanded } });
    return;
  }
  if (action === 'remind') {
    if (kind === 'task') Modals.openReminderFor(appCtx, { kind: 'task', id });
    else if (kind === 'child') Modals.openReminderFor(appCtx, { kind: 'child', id, projectId });
    return;
  }
  if (action === 'note') {
    Modals.openNoteModal(appCtx, { kind, id, projectId: kind === 'child' ? projectId : undefined });
    return;
  }
  if (action === 'pomodoro') {
    if (kind === 'task') {
      const minutes = state.settings.pomodoroDefaultMinutes || 25;
      await dispatch({ type: 'pomodoro.start', payload: { taskId: id, minutes } });
    }
    return;
  }
  if (action === 'sticky') {
    if (kind === 'project') {
      const res = await api.win.openSticky(id);
      if (res && res.ok) showSnackbar('项目已悬浮到桌面');
      else if (res && res.error) showSnackbar(res.error);
    }
    return;
  }
  if (action === 'add-child') {
    ui.addingChild = id;
    render();
    return;
  }
  if (action === 'toggle-group') {
    const gid = actionEl.dataset.groupId;
    if (gid) await dispatch({ type: 'group.toggle', payload: { id: gid } });
    return;
  }
  if (action === 'delete-group') {
    const gid = actionEl.dataset.groupId;
    if (gid) await dispatch({ type: 'group.delete', payload: { id: gid } });
    return;
  }
  if (action === 'open-link') {
    const linkKind = actionEl.dataset.linkKind;
    const value = actionEl.dataset.value;
    if (linkKind === 'url') {
      const res = await api.files.openExternal(value);
      if (res && !res.ok) showSnackbar(res.error || '打开链接失败');
    } else {
      const res = await api.files.openPath(value);
      if (res && !res.ok && !res.canceled) showSnackbar(res.error || '打开路径失败');
    }
    return;
  }
  if (action === 'new-group') {
    openNewGroupPrompt();
  }
});

el.list.addEventListener('dblclick', (e) => {
  const editEl = e.target.closest('[data-action="edit"]');
  if (editEl) {
    const kind = editEl.dataset.kind;
    const id = editEl.dataset.id;
    const projectId = editEl.dataset.projectId || null;
    startEditing(kind, id, projectId);
    return;
  }
  const renameEl = e.target.closest('[data-action="rename-group"]');
  if (renameEl) {
    openRenameGroupPrompt(renameEl.dataset.groupId);
    return;
  }
  if (e.target === el.list || e.target.closest('.list-empty')) {
    if (ui.tab === 'todo') {
      ui.composerMode = 'task';
      el.composerInput.focus();
      renderComposer();
    }
  }
});

el.list.addEventListener('input', (e) => {
  const ta = e.target.closest('.inline-edit');
  if (ta && ui.editing) {
    ui.editing.draft = ta.value;
    autoSizeInline(ta);
  }
});

el.list.addEventListener('keydown', async (e) => {
  const ta = e.target.closest('.inline-edit');
  if (ta && ui.editing) {
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.isComposing) {
      e.preventDefault();
      await commitEditing();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancelEditing();
    }
    return;
  }
  const addInput = e.target.closest('[data-add-child-input]');
  if (addInput) {
    const pid = addInput.dataset.addChildInput;
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      await submitAddChild(pid, addInput.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      ui.addingChild = null;
      render();
    }
  }
});

el.list.addEventListener('focusout', (e) => {
  const ta = e.target.closest && e.target.closest('.inline-edit');
  if (ta && ui.editing) {
    // 失焦即保存
    setTimeout(() => { if (ui.editing) commitEditing(); }, 0);
  }
});

async function submitAddChild(projectId, value) {
  const raw = String(value || '').trim();
  if (!raw) return;
  const parsed = Nlp.parseNaturalLanguage(raw);
  const payload = { projectId, title: parsed.hasReminder ? parsed.title : raw };
  if (parsed.hasReminder) {
    if (parsed.repeat) payload.repeat = parsed.repeat;
    else payload.remindAt = parsed.remindAt;
  }
  const res = await dispatch({ type: 'project.addChild', payload });
  if (!res.ok) {
    showSnackbar(res.error || '添加子事项失败');
    return;
  }
  ui.addingChild = projectId;
  render();
  const input = el.list.querySelector(`[data-add-child-input="${CSS.escape(projectId)}"]`);
  if (input) input.focus();
}

el.list.addEventListener('click', async (e) => {
  const submit = e.target.closest('[data-add-child-submit]');
  if (submit) {
    const pid = submit.dataset.addChildSubmit;
    const input = el.list.querySelector(`[data-add-child-input="${CSS.escape(pid)}"]`);
    if (input) await submitAddChild(pid, input.value);
  }
});

/* ---------------- 右键菜单 ---------------- */

function groupMoveItems(kind, id, currentGroupId) {
  const items = [{ type: 'heading', label: '移动到分组' }];
  for (const g of state.groups.slice().sort((a, b) => a.order - b.order)) {
    items.push({
      label: `${g.name}${g.id === currentGroupId ? ' ✓' : ''}`,
      action: async () => {
        if (kind === 'task') await dispatch({ type: 'task.update', payload: { id, patch: { groupId: g.id } } });
        else await dispatch({ type: 'project.update', payload: { id, patch: { groupId: g.id } } });
      },
    });
  }
  items.push({
    label: `未分组${!currentGroupId ? ' ✓' : ''}`,
    action: async () => {
      if (kind === 'task') await dispatch({ type: 'task.update', payload: { id, patch: { groupId: null } } });
      else await dispatch({ type: 'project.update', payload: { id, patch: { groupId: null } } });
    },
  });
  return items;
}

function openContextMenuForTarget(x, y, target) {
  if (!target) return;
  const stateNow = state;

  if (target.kind === 'task') {
    const task = stateNow.tasks.find((t) => t.id === target.id);
    if (!task) return;
    const items = [];
    if (!task.completed) {
      items.push({ label: '设置时间提醒', action: () => Modals.openReminderFor(appCtx, { kind: 'task', id: task.id }) });
      if (task.remindAt || task.repeat) {
        items.push({ label: '清除提醒', action: () => dispatch({ type: 'reminder.clear', payload: { kind: 'task', id: task.id } }) });
      }
      items.push({ label: '番茄钟…', hint: '选择时长', action: () => Modals.openPomodoroModal(appCtx, task.id) });
    } else {
      items.push({ label: '撤销完成', action: () => dispatch({ type: 'task.toggle', payload: { id: task.id } }) });
    }
    items.push({ label: task.note ? '编辑备注' : '添加备注', action: () => Modals.openNoteModal(appCtx, { kind: 'task', id: task.id }) });
    if (!task.completed && stateNow.groups.length) {
      items.push({ type: 'separator' });
      items.push(...groupMoveItems('task', task.id, task.groupId));
    }
    items.push({ type: 'separator' });
    items.push({ label: task.completed ? '删除待办' : '删除待办', danger: true, action: () => dispatch({ type: 'task.delete', payload: { id: task.id } }) });
    Modals.openMenu(appCtx, x, y, items);
    return;
  }

  if (target.kind === 'child') {
    const p = stateNow.projects.find((pr) => pr.id === target.projectId);
    const child = p && p.children.find((c) => c.id === target.id);
    if (!p || !child) return;
    const items = [];
    items.push({ label: '设置时间提醒', action: () => Modals.openReminderFor(appCtx, { kind: 'child', id: child.id, projectId: p.id }) });
    if (child.remindAt || child.repeat) {
      items.push({ label: '清除提醒', action: () => dispatch({ type: 'reminder.clear', payload: { kind: 'child', id: child.id, projectId: p.id } }) });
    }
    items.push({ label: child.completed ? '撤销完成' : '完成子事项', action: () => dispatch({ type: 'project.toggleChild', payload: { projectId: p.id, childId: child.id } }) });
    items.push({ label: child.note ? '编辑备注' : '添加备注', action: () => Modals.openNoteModal(appCtx, { kind: 'child', id: child.id, projectId: p.id }) });
    items.push({ type: 'separator' });
    items.push({ label: '删除子事项', danger: true, action: () => dispatch({ type: 'child.delete', payload: { projectId: p.id, childId: child.id } }) });
    Modals.openMenu(appCtx, x, y, items);
    return;
  }

  if (target.kind === 'project') {
    const project = stateNow.projects.find((pr) => pr.id === target.id);
    if (!project) return;
    const items = [];
    if (!project.completed) {
      items.push({ label: '悬浮到桌面', hint: '独立便签', action: async () => {
        const res = await api.win.openSticky(project.id);
        if (res && res.ok) showSnackbar('项目已悬浮到桌面');
        else if (res && res.error) showSnackbar(res.error);
      } });
      items.push({ label: project.note ? '编辑备注' : '添加备注', action: () => Modals.openNoteModal(appCtx, { kind: 'project', id: project.id }) });
      if (stateNow.groups.length) {
        items.push({ type: 'separator' });
        items.push(...groupMoveItems('project', project.id, project.groupId));
      }
    } else {
      items.push({ label: '撤销完成', action: () => dispatch({ type: 'project.toggle', payload: { id: project.id } }) });
    }
    items.push({ type: 'separator' });
    items.push({ label: '删除项目', danger: true, action: () => dispatch({ type: 'project.delete', payload: { id: project.id } }) });
    Modals.openMenu(appCtx, x, y, items);
  }
}

el.list.addEventListener('contextmenu', (e) => {
  if (Modals.hasModal()) return;
  const targetEl = e.target instanceof Element ? e.target : null;
  if (!targetEl) return;
  e.preventDefault();
  const groupHeader = targetEl.closest('.group-header');
  if (groupHeader) {
    const gid = groupHeader.dataset.groupId;
    const group = state.groups.find((g) => g.id === gid);
    if (!group) return;
    Modals.openMenu(appCtx, e.clientX, e.clientY, [
      { label: '重命名分组', action: () => openRenameGroupPrompt(gid) },
      { label: group.collapsed ? '展开分组' : '折叠分组', action: () => dispatch({ type: 'group.toggle', payload: { id: gid } }) },
      { type: 'separator' },
      { label: '删除分组（保留事项）', danger: true, action: () => dispatch({ type: 'group.delete', payload: { id: gid } }) },
    ]);
    return;
  }
  const childRow = targetEl.closest('.child-row');
  if (childRow) {
    openContextMenuForTarget(e.clientX, e.clientY, { kind: 'child', id: childRow.dataset.id, projectId: childRow.dataset.projectId });
    return;
  }
  const taskRow = targetEl.closest('.task-row');
  if (taskRow) {
    openContextMenuForTarget(e.clientX, e.clientY, { kind: 'task', id: taskRow.dataset.id });
    return;
  }
  const projectCard = targetEl.closest('.project-card');
  if (projectCard) {
    openContextMenuForTarget(e.clientX, e.clientY, { kind: 'project', id: projectCard.dataset.id });
    return;
  }
  // 空白处
  if (ui.tab === 'todo') {
    Modals.openMenu(appCtx, e.clientX, e.clientY, [
      { label: '一键智能整理', hint: '纯本机规则', action: () => Modals.openOrganizeModal(appCtx) },
      { label: '新建待办', action: () => { ui.composerMode = 'task'; renderComposer(); el.composerInput.focus(); } },
      { label: '新建项目', action: () => startProjectMode() },
      { label: '新建分组', action: () => openNewGroupPrompt() },
      { type: 'separator' },
      { label: '全局搜索', hint: 'Ctrl+F', action: () => Modals.openSearchModal(appCtx) },
    ]);
  } else {
    Modals.openMenu(appCtx, e.clientX, e.clientY, [
      { label: '每周回顾', action: () => Modals.openReviewModal(appCtx) },
      { label: '回收站', action: () => Modals.openTrashModal(appCtx) },
      { label: `导出全部待办（Excel）`, action: () => Modals.openSettingsModal(appCtx, 'advanced') },
    ]);
  }
});

function openNewGroupPrompt() {
  Modals.openPromptModal(appCtx, {
    title: '新建分组',
    desc: '分组用于把待办和项目按主题归类；可将待办或项目拖入分组，拖动分组标题调整顺序，删除分组会保留其中的事项。',
    placeholder: '分组名称（如：工作、生活）',
    confirmLabel: '创建分组',
    onConfirm: async (value) => dispatch({ type: 'group.add', payload: { name: value } }),
  });
}

function openRenameGroupPrompt(groupId) {
  const group = state.groups.find((g) => g.id === groupId);
  if (!group) return;
  Modals.openPromptModal(appCtx, {
    title: '重命名分组',
    placeholder: '分组名称',
    value: group.name,
    confirmLabel: '保存',
    onConfirm: async (value) => dispatch({ type: 'group.rename', payload: { id: groupId, name: value } }),
  });
}

function startProjectMode() {
  ui.tab = 'todo';
  ui.composerMode = 'project';
  render();
  el.composerInput.focus();
}

/* ---------------- 横幅按钮 ---------------- */

el.bannerSlot.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-banner]');
  if (!btn) return;
  const action = btn.dataset.banner;
  if (action === 'yesterday-open') Modals.openYesterdayModal(appCtx);
  else if (action === 'yesterday-dismiss') await dispatch({ type: 'yesterday.dismiss', payload: { dateKey: Nlp.dateKey(new Date()) } });
  else if (action === 'autostart-on') await dispatch({ type: 'settings.update', payload: { patch: { autoStart: true } } });
  else if (action === 'autostart-dismiss') await dispatch({ type: 'settings.update', payload: { patch: { autoStartHintDismissed: true } } });
});

/* ---------------- 顶部按钮与标签页 ---------------- */

function setTab(tab) {
  if (tab !== 'todo' && tab !== 'done') return;
  if (ui.tab === tab) return;
  ui.tab = tab;
  ui.editing = null;
  ui.addingChild = null;
  ui.clearDoneConfirm = false;
  el.list.scrollTop = 0;
  render();
}

el.tabs.forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));

el.btnOrganize.addEventListener('click', () => Modals.openOrganizeModal(appCtx));
el.btnSearch.addEventListener('click', () => Modals.openSearchModal(appCtx));
el.btnReview.addEventListener('click', () => Modals.openReviewModal(appCtx));
el.btnSettings.addEventListener('click', () => Modals.openSettingsModal(appCtx));
el.btnMin.addEventListener('click', () => api.win.minimizeMain());
el.btnClose.addEventListener('click', () => api.win.closeMain());

el.btnPin.addEventListener('click', async () => {
  const info = await api.win.cyclePin();
  if (info) {
    ui.winInfo = info;
    updatePinButton();
    const labels = { normal: '窗口已设为普通模式', top: '窗口已置顶', desktop: '窗口已固定桌面并锁定位置' };
    showSnackbar(labels[info.pinMode] || '已切换图钉模式');
  }
});

el.btnAddMenu.addEventListener('click', () => {
  const rect = el.btnAddMenu.getBoundingClientRect();
  Modals.openMenu(appCtx, rect.right - 186, rect.bottom + 4, [
    { label: '新建待办', action: () => { ui.composerMode = 'task'; el.composerInput.focus(); renderComposer(); } },
    { label: '新建项目', action: () => startProjectMode() },
    { label: '新建分组', action: () => openNewGroupPrompt() },
    { type: 'separator' },
    { label: '一键智能整理', action: () => Modals.openOrganizeModal(appCtx) },
    { label: '全局搜索', hint: 'Ctrl+F', action: () => Modals.openSearchModal(appCtx) },
  ]);
});

el.btnTrash.addEventListener('click', () => Modals.openTrashModal(appCtx));

el.btnClearDone.addEventListener('click', async () => {
  const doneCount = state.tasks.filter((t) => t.completed).length + state.projects.filter((p) => p.completed).length;
  if (!doneCount) return;
  if (!ui.clearDoneConfirm) {
    ui.clearDoneConfirm = true;
    el.btnClearDone.textContent = '再次点击确认清空';
    setTimeout(() => {
      if (ui.clearDoneConfirm) {
        ui.clearDoneConfirm = false;
        renderDoneToolbar();
      }
    }, 3500);
    return;
  }
  ui.clearDoneConfirm = false;
  const res = await dispatch({ type: 'clearCompleted', payload: {} });
  if (!res.ok) {
    showSnackbar(res.error || '清空失败');
  } else {
    showSnackbar(res.toast || '已清空已完成事项', { undo: true });
  }
  renderDoneToolbar();
});

/* ---------------- 自定义 8 方向缩放 ---------------- */

let resizing = false;

el.resizeLayer.querySelectorAll('.rh-item').forEach((handle) => {
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (ui.winInfo && ui.winInfo.locked) return;
    e.preventDefault();
    resizing = true;
    try { handle.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
    api.win.resizeStart(handle.dataset.resize);
    const onMove = () => { if (resizing) api.win.resizeMove(); };
    const onUp = () => {
      resizing = false;
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      api.win.resizeEnd();
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  });
});

window.addEventListener('blur', () => {
  if (resizing) {
    resizing = false;
    api.win.resizeEnd();
  }
});

/* ---------------- 全局键盘快捷键 ---------------- */

document.addEventListener('keydown', (e) => {
  const active = document.activeElement;
  const inEditable = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable);

  if (e.key === 'Escape') {
    if (Modals.isMenuOpen()) {
      e.preventDefault();
      Modals.closeMenu();
      return;
    }
    if (Modals.hasModal()) {
      e.preventDefault();
      Modals.closeTopModal();
      return;
    }
    if (ui.editing) {
      e.preventDefault();
      cancelEditing();
      return;
    }
    if (ui.tab === 'todo' && inEditable) {
      if (active === el.composerInput) {
        if (ui.composerMode === 'project') { exitProjectMode(); e.preventDefault(); }
      }
    }
    return;
  }

  if (Modals.hasModal()) return;

  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    Modals.openSearchModal(appCtx);
    return;
  }
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
    if (inEditable) return; // 正在编辑文字时优先撤销文字输入
    e.preventDefault();
    doUndo();
    return;
  }
});

/* ---------------- 主进程事件 ---------------- */

let latestState = null;
function handleState(next) {
  latestState = next;
  state = next;
  applyTheme(state.settings);
  render();
}

function handleEvent(evt) {
  if (!evt || typeof evt !== 'object') return;
  if (evt.type === 'toast') {
    showSnackbar(evt.message, { undo: Boolean(evt.undoable) });
  } else if (evt.type === 'undo') {
    showSnackbar(evt.label ? `已撤销：${evt.label}` : '已撤销');
  } else if (evt.type === 'info') {
    showSnackbar(evt.message, { duration: evt.duration || 5000 });
  } else if (evt.type === 'reminder-fired' && evt.reminder) {
    const r = evt.reminder;
    const title = `${ICONS.bell} ${r.missed ? '错过的提醒' : '待办提醒'}`;
    const body = `${r.projectTitle ? `${r.projectTitle} · ` : ''}${r.title}${r.detail ? `（${r.detail}）` : ''}`;
    pushToast({
      title,
      body,
      actions: [
        { label: '完成待办', primary: true, onClick: async () => {
          if (r.ref.kind === 'task') await dispatch({ type: 'task.toggle', payload: { id: r.ref.id, via: 'todo' } });
          else if (r.ref.kind === 'child') await dispatch({ type: 'project.toggleChild', payload: { projectId: r.ref.projectId, childId: r.ref.childId, via: 'todo' } });
        } },
        { label: '知道了', onClick: () => {} },
      ],
    });
  } else if (evt.type === 'pomodoro-done') {
    pushToast({ title: `${ICONS.timer} 番茄钟到点`, body: evt.title || '', actions: [{ label: '完成待办', primary: true, onClick: () => dispatch({ type: 'pomodoro.complete', payload: {} }) }, { label: '知道了', onClick: () => {} }] });
  }
}

function handleWinInfo(info) {
  if (!info) return;
  ui.winInfo = info;
  updatePinButton();
}

/* ---------------- 搜索结果定位 ---------------- */

async function jumpToResult(r) {
  ui.editing = null;
  ui.addingChild = null;
  if (r.kind === 'task') {
    const t = state.tasks.find((x) => x.id === r.id);
    if (!t) return;
    ui.tab = t.completed ? 'done' : 'todo';
    ui.highlightKey = `task:${t.id}`;
  } else if (r.kind === 'project') {
    const p = state.projects.find((x) => x.id === r.id);
    if (!p) return;
    ui.tab = p.completed ? 'done' : 'todo';
    if (!p.expanded) await dispatch({ type: 'project.expand', payload: { id: p.id, expanded: true } });
    ui.highlightKey = `project:${p.id}`;
  } else if (r.kind === 'child') {
    const p = state.projects.find((x) => x.id === r.projectId);
    if (!p) return;
    ui.tab = p.completed ? 'done' : 'todo';
    if (!p.expanded) await dispatch({ type: 'project.expand', payload: { id: p.id, expanded: true } });
    ui.highlightKey = `child:${r.id}`;
  }
  render();
  requestAnimationFrame(() => {
    let sel = null;
    if (r.kind === 'child') sel = el.list.querySelector(`.child-row[data-id="${CSS.escape(r.id)}"]`);
    else if (r.kind === 'project') sel = el.list.querySelector(`.project-card[data-id="${CSS.escape(r.id)}"]`);
    else sel = el.list.querySelector(`.task-row[data-id="${CSS.escape(r.id)}"]`);
    if (sel) sel.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
  clearTimeout(highlightTimer);
  highlightTimer = setTimeout(() => {
    ui.highlightKey = null;
    render();
  }, 1900);
}

/* ---------------- 启动 ---------------- */

function initStaticIcons() {
  el.btnOrganize.innerHTML = ICONS.folder;
  el.btnSearch.innerHTML = ICONS.search;
  el.btnReview.innerHTML = ICONS.chart;
  el.btnPin.innerHTML = ICONS.pin;
  el.btnSettings.innerHTML = ICONS.gear;
  el.btnMin.innerHTML = ICONS.minus;
  el.btnClose.innerHTML = ICONS.close;
  el.btnAddMenu.innerHTML = ICONS.plus;
}

async function boot() {
  initStaticIcons();
  try {
    initInfo = await api.init();
    state = initInfo.state;
    applyTheme(state.settings);
    if (initInfo.hotkeyStatus && initInfo.hotkeyStatus.ok === false && initInfo.hotkeyStatus.error) {
      setTimeout(() => showSnackbar(initInfo.hotkeyStatus.error, { duration: 5000 }), 600);
    }
    try {
      const info = await api.win.info();
      if (info) ui.winInfo = info;
    } catch (err) {
      // 忽略
    }
    bindDragAndDrop(el.list, appCtx);
    api.onState(handleState);
    api.onEvent(handleEvent);
    api.onWinInfo(handleWinInfo);
    render();
  } catch (err) {
    el.list.innerHTML = `<div class="list-empty"><strong>一步启动失败</strong>${esc(err && err.message ? err.message : String(err))}</div>`;
  }
}

boot();
