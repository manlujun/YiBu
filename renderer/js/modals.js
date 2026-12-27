/* 弹窗与菜单：设置、智能整理、昨日核对、每周回顾、回收站、搜索、备注、番茄钟、输入框、右键菜单 */
import { ICONS, esc, keyEventToAccelerator, formatClock, doneDayLabel } from './util.js';
import { openReminderPicker } from './picker.js';

const Nlp = window.YiBuNLP;
const Org = window.YiBuOrganize;

const modalLayer = () => document.getElementById('modalLayer');

/* ---------------- 菜单 ---------------- */

let menuEl = null;
let menuCloseHandler = null;

export function closeMenu() {
  if (menuEl) {
    menuEl.remove();
    menuEl = null;
  }
  if (menuCloseHandler) {
    document.removeEventListener('mousedown', menuCloseHandler, true);
    window.removeEventListener('blur', closeMenu);
    window.removeEventListener('resize', closeMenu);
    menuCloseHandler = null;
  }
}

export function isMenuOpen() {
  return Boolean(menuEl);
}

export function openMenu(app, x, y, items) {
  closeMenu();
  const el = document.createElement('div');
  el.className = 'menu';
  el.setAttribute('role', 'menu');
  el.innerHTML = items.map((it, idx) => {
    if (it.type === 'separator') return '<div class="menu-sep"></div>';
    if (it.type === 'heading') return `<div class="menu-heading">${esc(it.label)}</div>`;
    return `<button class="menu-item ${it.danger ? 'danger' : ''}" role="menuitem" data-menu-index="${idx}" ${it.disabled ? 'disabled style="opacity:.45"' : ''}>
      ${it.icon ? `<span class="menu-icon">${it.icon}</span>` : ''}
      <span class="menu-label">${esc(it.label)}</span>
      ${it.hint ? `<span class="menu-hint">${esc(it.hint)}</span>` : ''}
    </button>`;
  }).join('');
  modalLayer().appendChild(el);
  menuEl = el;
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const left = Math.max(6, Math.min(x, window.innerWidth - w - 6));
  const top = Math.max(6, Math.min(y, window.innerHeight - h - 6));
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;

  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-menu-index]');
    if (!btn) return;
    const item = items[Number(btn.dataset.menuIndex)];
    closeMenu();
    if (item && typeof item.action === 'function') item.action();
  });

  menuCloseHandler = (e) => {
    if (menuEl && !menuEl.contains(e.target)) closeMenu();
  };
  setTimeout(() => {
    document.addEventListener('mousedown', menuCloseHandler, true);
    window.addEventListener('blur', closeMenu);
    window.addEventListener('resize', closeMenu);
  }, 0);
  void app;
}

/* ---------------- 弹窗基础 ---------------- */

export function hasModal() {
  const layer = modalLayer();
  return Boolean(layer && layer.children.length > 0);
}

export function closeTopModal() {
  const layer = modalLayer();
  if (!layer) return false;
  const last = layer.lastElementChild;
  if (!last) return false;
  if (typeof last.__close === 'function') {
    last.__close();
    return true;
  }
  last.remove();
  return true;
}

function buildModal({ title, wide, className, bodyHtml, footerHtml, onClose }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal ${wide ? 'wide' : ''} ${className || ''}" role="dialog" aria-modal="true" aria-label="${esc(title || '')}">
      <div class="modal-header">
        <h3 class="modal-title">${esc(title || '')}</h3>
        <button class="icon-btn sm" data-modal-close title="关闭">${ICONS.close}</button>
      </div>
      <div class="modal-body">${bodyHtml || ''}</div>
      <div class="modal-footer">${footerHtml || ''}</div>
    </div>`;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    backdrop.remove();
    if (typeof onClose === 'function') onClose();
  };
  backdrop.__close = close;
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.addEventListener('click', (e) => {
    if (e.target.closest('[data-modal-close]')) close();
  });
  modalLayer().appendChild(backdrop);
  return { backdrop, root: backdrop.querySelector('.modal'), body: backdrop.querySelector('.modal-body'), footer: backdrop.querySelector('.modal-footer'), close };
}

function findTarget(state, target) {
  if (!target) return null;
  if (target.kind === 'task') return { item: state.tasks.find((t) => t.id === target.id) || null, project: null };
  if (target.kind === 'project') return { item: state.projects.find((p) => p.id === target.id) || null, project: null };
  if (target.kind === 'child') {
    const project = state.projects.find((p) => p.id === target.projectId);
    if (!project) return null;
    return { item: project.children.find((c) => c.id === target.id) || null, project };
  }
  return null;
}

function reminderPayload(target, extra) {
  return Object.assign({ kind: target.kind === 'task' ? 'task' : 'child', id: target.id, projectId: target.kind === 'child' ? target.projectId : undefined, childId: target.kind === 'child' ? target.id : undefined }, extra || {});
}

/* ---------------- 提醒选择 ---------------- */

export function openReminderFor(app, target) {
  const state = app.getState();
  const found = findTarget(state, target);
  if (!found || !found.item) return;
  const item = found.item;
  if (found.project && found.project.completed) return;
  if (target.kind === 'project') return;
  const title = target.kind === 'child' ? `${found.project.title} · ${item.title}` : item.title;
  const picker = openReminderPicker({
    existing: { remindAt: item.remindAt, repeat: item.repeat, remindQueue: item.remindQueue },
    taskTitle: title,
    container: modalLayer(),
    allowClear: Boolean(item.remindAt || item.repeat),
    onApply: async (result) => {
      await app.dispatch({
        type: 'reminder.set',
        payload: reminderPayload(target, {
          remindAt: result.remindAt,
          repeat: result.repeat,
          remindQueue: result.remindQueue,
        }),
      });
    },
    onClear: async () => {
      await app.dispatch({ type: 'reminder.clear', payload: reminderPayload(target) });
    },
    onClose: () => {
      app.focusComposerIfIdle && app.focusComposerIfIdle();
    },
  });
  void picker;
}

export function openQuickReminderForComposer(app) {
  const existing = app.getComposerReminder ? app.getComposerReminder() : null;
  openReminderPicker({
    existing,
    taskTitle: app.getComposerText ? app.getComposerText() : '',
    container: modalLayer(),
    allowClear: Boolean(existing),
    onApply: (result) => app.setComposerReminder && app.setComposerReminder(result),
    onClear: () => app.clearComposerReminder && app.clearComposerReminder(),
    onClose: () => app.focusComposerIfIdle && app.focusComposerIfIdle(),
  });
}

/* ---------------- 备注 ---------------- */

export function openNoteModal(app, target) {
  const found = findTarget(app.getState(), target);
  if (!found || !found.item) return;
  const item = found.item;
  const subtitle = target.kind === 'child' ? `${found.project.title} · ${item.title}` : item.title;
  const modal = buildModal({
    title: '待办轻备注',
    wide: true,
    bodyHtml: `
      <div class="picker-task">${esc(subtitle)}</div>
      <textarea class="field-textarea" id="noteInput" placeholder="写点备注… 支持粘贴网页链接或本地路径" maxlength="4000">${esc(item.note || '')}</textarea>
      <div class="form-hint" style="margin-top:8px">备注会显示在待办下方；其中的 http/https 链接与本地路径会显示为可点击标签。</div>
      <div class="row-meta" id="noteLinks"></div>`,
    footerHtml: `
      <button class="btn" data-note="cancel">取消</button>
      <button class="btn primary" data-note="save">保存</button>`,
  });
  const input = modal.root.querySelector('#noteInput');
  const linksEl = modal.root.querySelector('#noteLinks');
  const updateLinks = () => {
    const links = app.extractLinksForNote ? app.extractLinksForNote(input.value) : [];
    linksEl.innerHTML = links.map((l) => `<span class="chip muted" title="${esc(l.value)}">${ICONS.link}<span>${esc(l.label)}</span></span>`).join('');
  };
  input.addEventListener('input', updateLinks);
  updateLinks();
  const save = async () => {
    const note = input.value;
    modal.close();
    if (target.kind === 'task') await app.dispatch({ type: 'task.update', payload: { id: target.id, patch: { note } } });
    else if (target.kind === 'project') await app.dispatch({ type: 'project.update', payload: { id: target.id, patch: { note } } });
    else if (target.kind === 'child') await app.dispatch({ type: 'child.update', payload: { projectId: target.projectId, childId: target.id, patch: { note } } });
  };
  modal.root.querySelector('[data-note="save"]').addEventListener('click', save);
  modal.root.querySelector('[data-note="cancel"]').addEventListener('click', () => modal.close());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      save();
    }
  });
  setTimeout(() => { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }, 30);
}

/* ---------------- 番茄钟时长选择 ---------------- */

export function openPomodoroModal(app, taskId) {
  const state = app.getState();
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return;
  const defaults = [15, 25, 45, 60];
  const def = state.settings.pomodoroDefaultMinutes || 25;
  let selected = defaults.includes(def) ? def : 25;
  const modal = buildModal({
    title: '番茄钟',
    bodyHtml: `
      <div class="picker-task">${esc(task.title)}</div>
      <div class="form-hint" style="margin-bottom:8px">选择本次专注时长，开始后会显示悬浮番茄胶囊，到点轻提示一键完成并计入每周回顾。</div>
      <div class="organize-group" style="margin-bottom:10px">
        <div class="segmented" id="pomoPresets" style="display:flex">
          ${defaults.map((m) => `<button type="button" data-pomo-min="${m}" style="flex:1" aria-pressed="${m === selected}">${m} 分钟</button>`).join('')}
        </div>
      </div>
      <div class="form-row" style="margin-bottom:0">
        <span class="unit">自定义</span>
        <input type="number" class="field-input narrow" id="pomoCustom" min="1" max="180" step="1" value="${selected}" aria-label="自定义分钟数">
        <span class="unit">分钟（1–180）</span>
      </div>`,
    footerHtml: `
      <button class="btn" data-modal-close>取消</button>
      <button class="btn primary" id="pomoStart">开始专注</button>`,
  });
  const custom = modal.root.querySelector('#pomoCustom');
  const presets = modal.root.querySelector('#pomoPresets');
  const syncPresets = () => {
    presets.querySelectorAll('[data-pomo-min]').forEach((b) => {
      b.setAttribute('aria-pressed', Number(b.dataset.pomoMin) === Number(custom.value) ? 'true' : 'false');
    });
  };
  presets.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pomo-min]');
    if (!btn) return;
    custom.value = btn.dataset.pomoMin;
    syncPresets();
  });
  custom.addEventListener('input', syncPresets);
  modal.root.querySelector('#pomoStart').addEventListener('click', async () => {
    const minutes = Number(custom.value);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180) return;
    modal.close();
    await app.dispatch({ type: 'pomodoro.start', payload: { taskId, minutes: Math.round(minutes) } });
  });
  setTimeout(() => custom.focus(), 30);
  void selected;
}

/* ---------------- 通用输入弹窗 ---------------- */

export function openPromptModal(app, { title, desc, placeholder, value, confirmLabel, allowEmpty, onConfirm }) {
  const modal = buildModal({
    title,
    bodyHtml: `
      ${desc ? `<p class="prompt-desc">${esc(desc).replace(/\n/g, '<br>')}</p>` : ''}
      <input type="text" class="field-input" id="promptInput" placeholder="${esc(placeholder || '')}" value="${esc(value || '')}" maxlength="200" spellcheck="false">
      <div class="picker-error" id="promptError" hidden></div>`,
    footerHtml: `
      <button class="btn" data-modal-close>取消</button>
      <button class="btn primary" id="promptOk">${esc(confirmLabel || '确定')}</button>`,
  });
  const input = modal.root.querySelector('#promptInput');
  const errEl = modal.root.querySelector('#promptError');
  let busy = false;
  const submit = async () => {
    if (busy) return;
    const val = input.value.trim();
    if (!val && !allowEmpty) {
      errEl.textContent = '内容不能为空';
      errEl.hidden = false;
      return;
    }
    busy = true;
    const res = await onConfirm(val);
    busy = false;
    if (res && res.ok === false) {
      errEl.textContent = res.error || '操作失败';
      errEl.hidden = false;
      return;
    }
    modal.close();
  };
  modal.root.querySelector('#promptOk').addEventListener('click', submit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  });
  setTimeout(() => { input.focus(); input.select(); }, 30);
}

/* ---------------- 一键智能整理 ---------------- */

export function openOrganizeModal(app) {
  const state = app.getState();
  const plan = Org.planOrganize(state);
  if (!plan.total) {
    const modal = buildModal({
      title: '一键智能整理',
      bodyHtml: '<div class="section-empty">当前没有未分组的待办或项目。<br>新建的未分组待办会出现在这里，一键按主题归类。</div>',
      footerHtml: '<button class="btn primary" data-modal-close>知道了</button>',
    });
    void modal;
    return;
  }
  const data = plan.groups.map((g) => ({
    name: g.name,
    existingId: g.existingId,
    isExisting: g.isExisting,
    items: g.itemKeys.map((it) => ({ kind: it.kind, id: it.id, title: it.title, checked: true })),
  }));

  const modal = buildModal({
    title: '一键智能整理',
    wide: true,
    bodyHtml: `
      <p class="organize-intro"><strong>纯本机规则 · 不联网 · 不上传</strong>：按主题自动归类未分组的待办与项目。可以修改分组名称，或取消勾选不想移动的事项；应用后可随时撤销。</p>
      <div id="orgList"></div>
      <div class="picker-error" id="orgError" hidden></div>`,
    footerHtml: `
      <button class="btn" data-modal-close>取消</button>
      <button class="btn primary" id="orgApply"></button>`,
  });
  const listEl = modal.root.querySelector('#orgList');
  const applyBtn = modal.root.querySelector('#orgApply');
  const errEl = modal.root.querySelector('#orgError');

  function checkedCount() {
    let n = 0;
    for (const g of data) for (const it of g.items) if (it.checked) n += 1;
    return n;
  }

  function render() {
    listEl.innerHTML = data.map((g, gi) => {
      const existingByName = state.groups.find((x) => x.name === g.name);
      const reuse = Boolean(existingByName);
      return `
        <div class="organize-group" data-og="${gi}">
          <div class="organize-group-head">
            <input type="text" value="${esc(g.name)}" data-og-name="${gi}" maxlength="30" aria-label="分组名称">
            <span class="chip ${reuse ? 'muted' : ''}">${reuse ? '复用现有分组' : '新建分组'}</span>
          </div>
          <div class="organize-items">
            ${g.items.map((it, ii) => `
              <label class="organize-item ${it.checked ? '' : 'is-excluded'}">
                <input type="checkbox" data-og-check="${gi}:${ii}" ${it.checked ? 'checked' : ''}>
                <span class="oi-kind">${it.kind === 'project' ? '项目' : '待办'}</span>
                <span>${esc(it.title)}</span>
              </label>`).join('')}
          </div>
        </div>`;
    }).join('');
    const n = checkedCount();
    applyBtn.disabled = n === 0;
    applyBtn.textContent = `应用整理（${n} 项）`;
  }

  listEl.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-og-name]');
    if (!inp) return;
    const gi = Number(inp.dataset.ogName);
    data[gi].name = inp.value;
    const chip = inp.closest('.organize-group-head').querySelector('.chip');
    const reuse = Boolean(state.groups.find((x) => x.name === inp.value.trim()));
    chip.textContent = reuse ? '复用现有分组' : '新建分组';
    chip.className = `chip ${reuse ? 'muted' : ''}`;
  });

  listEl.addEventListener('change', (e) => {
    const box = e.target.closest('[data-og-check]');
    if (!box) return;
    const [gi, ii] = box.dataset.ogCheck.split(':').map(Number);
    data[gi].items[ii].checked = box.checked;
    box.closest('.organize-item').classList.toggle('is-excluded', !box.checked);
    const n = checkedCount();
    applyBtn.disabled = n === 0;
    applyBtn.textContent = `应用整理（${n} 项）`;
  });

  applyBtn.addEventListener('click', async () => {
    const groups = data.map((g) => ({
      name: g.name.trim(),
      existingId: g.existingId,
      itemKeys: g.items.filter((it) => it.checked).map((it) => ({ kind: it.kind, id: it.id })),
    })).filter((g) => g.name && g.itemKeys.length > 0);
    if (!groups.length) return;
    const res = await app.dispatch({ type: 'organize.apply', payload: { groups } });
    if (res.ok) {
      modal.close();
      app.showSnackbar(res.toast || '已智能整理', { undo: true });
    } else {
      errEl.textContent = res.error || '整理失败';
      errEl.hidden = false;
    }
  });

  render();
}

/* ---------------- 昨日待办核对 ---------------- */

export function openYesterdayModal(app) {
  const state = app.getState();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const items = state.tasks.filter((t) => !t.completed && t.createdAt < todayStart.getTime());
  if (!items.length) {
    app.showSnackbar('没有昨日遗留的未完成待办');
    return;
  }
  const selected = new Set();
  const modal = buildModal({
    title: '昨日未完成核对',
    wide: true,
    bodyHtml: `
      <p class="organize-intro">勾选的事项会被<strong>核销完成</strong>（可再次点击取消勾选）；未勾选的事项会<strong>顺延到今天</strong>，仍保留在待办列表里。处理后可撤销。</p>
      <div id="yList"></div>`,
    footerHtml: `
      <button class="btn" data-modal-close>稍后再说</button>
      <button class="btn primary" id="yApply"></button>`,
  });
  const listEl = modal.root.querySelector('#yList');
  const applyBtn = modal.root.querySelector('#yApply');

  function render() {
    listEl.innerHTML = items.map((t) => {
      const checked = selected.has(t.id);
      const createdLabel = doneDayLabel(t.createdAt, Date.now());
      return `
        <label class="yesterday-item ${checked ? 'is-checked' : ''}">
          <input type="checkbox" data-y-id="${esc(t.id)}" ${checked ? 'checked' : ''}>
          <span class="yi-main">
            <span class="yi-title">${esc(t.title)}</span>
            <span class="yi-sub"><span class="chip muted">${checked ? '核销完成' : '顺延到今天'}</span><span>创建于${esc(createdLabel)}</span>${t.remindAt ? `<span class="chip warn">${ICONS.clock}<span>${esc(Nlp.formatReminder(t.remindAt, null))}</span></span>` : ''}</span>
          </span>
        </label>`;
    }).join('');
    const c = selected.size;
    const rest = items.length - c;
    applyBtn.textContent = `核销 ${c} 项，顺延 ${rest} 项到今天`;
  }

  listEl.addEventListener('change', (e) => {
    const box = e.target.closest('[data-y-id]');
    if (!box) return;
    if (box.checked) selected.add(box.dataset.yId);
    else selected.delete(box.dataset.yId);
    render();
  });

  applyBtn.addEventListener('click', async () => {
    const completeKeys = [];
    const snoozeKeys = [];
    for (const t of items) {
      if (selected.has(t.id)) completeKeys.push({ kind: 'task', id: t.id });
      else snoozeKeys.push({ kind: 'task', id: t.id });
    }
    const res = await app.dispatch({ type: 'yesterday.apply', payload: { completeKeys, snoozeKeys } });
    if (res.ok) {
      modal.close();
      app.showSnackbar(res.toast || '已处理昨日待办', { undo: true });
    }
  });

  render();
}

/* ---------------- 每周回顾 ---------------- */

export function openReviewModal(app) {
  let weekOffset = 0;
  const modal = buildModal({
    title: '每周回顾',
    wide: true,
    bodyHtml: '<div id="reviewContent"></div>',
    footerHtml: '<button class="btn" data-modal-close>关闭</button>',
  });
  const content = modal.root.querySelector('#reviewContent');

  function mondayOf(offset) {
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diff = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - diff + offset * 7);
    return d;
  }

  function render() {
    const state = app.getState();
    const monday = mondayOf(weekOffset);
    const start = monday.getTime();
    const end = start + 7 * 86400000;
    const entries = state.history.filter((h) => h.completedAt >= start && h.completedAt < end);
    const dayCounts = [0, 0, 0, 0, 0, 0, 0];
    const dayEntries = [[], [], [], [], [], [], []];
    for (const h of entries) {
      const d = new Date(h.completedAt);
      const idx = Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - start) / 86400000);
      if (idx >= 0 && idx < 7) {
        dayCounts[idx] += 1;
        dayEntries[idx].push(h);
      }
    }
    const total = entries.length;
    const pomo = entries.filter((h) => h.via === 'pomodoro').length;
    const activeDays = dayCounts.filter((n) => n > 0).length;
    const maxCount = Math.max(1, ...dayCounts);
    const todayIdx = (() => {
      const now = new Date();
      return Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - start) / 86400000);
    })();
    const sunday = new Date(start + 6 * 86400000);
    const rangeLabel = `${monday.getMonth() + 1}月${monday.getDate()}日 - ${sunday.getMonth() + 1}月${sunday.getDate()}日`;
    const weekName = weekOffset === 0 ? '本周' : weekOffset === -1 ? '上周' : weekOffset === -2 ? '上上周' : `${-weekOffset} 周前`;
    const dayNames = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
    const messages = [
      '新的一周，从记下一件小事开始。',
      '每一步都算数，继续保持这份节奏。',
      '节奏不错，你在稳步推进自己的计划。',
      '很充实的一周，记得也给自己留一点空白。',
    ];
    const msg = total === 0 ? messages[0] : total <= 3 ? messages[1] : total <= 9 ? messages[2] : messages[3];

    let listHtml = '';
    for (let i = 6; i >= 0; i -= 1) {
      if (!dayEntries[i].length) continue;
      const dayDate = new Date(start + i * 86400000);
      const items = dayEntries[i].slice().sort((a, b) => b.completedAt - a.completedAt).map((h) => `
        <div class="review-item">
          <div class="ri-main">
            <div class="ri-title">${esc(h.title)}</div>
            <div class="ri-sub">
              <span>${esc(formatClock(h.completedAt))}</span>
              ${h.projectTitle ? `<span class="chip muted">${esc(h.projectTitle)}</span>` : ''}
              ${h.refType === 'project' ? '<span class="chip muted">项目</span>' : ''}
              ${h.via === 'pomodoro' ? '<span class="chip">番茄钟</span>' : ''}
            </div>
          </div>
        </div>`).join('');
      listHtml += `<div class="review-day-group"><div class="review-day-title">${dayDate.getMonth() + 1}月${dayDate.getDate()}日 ${dayNames[i]} · ${dayEntries[i].length} 项</div>${items}</div>`;
    }
    if (!listHtml) listHtml = '<div class="section-empty">这一周还没有完成记录。</div>';

    const canNext = weekOffset < 0;
    content.innerHTML = `
      <div class="review-week-nav">
        <button class="icon-btn sm" id="reviewPrev" title="上一周">${ICONS.chevronDown.replace('<svg', '<svg style="transform:rotate(90deg)"')}</button>
        <span class="week-label">${esc(rangeLabel)}</span>
        <button class="icon-btn sm" id="reviewNext" title="下一周" ${canNext ? '' : 'disabled style="opacity:.35"'}>${ICONS.chevronDown.replace('<svg', '<svg style="transform:rotate(-90deg)"')}</button>
      </div>
      <div class="text-muted" style="text-align:center;font-size:.82em;margin-bottom:6px">${weekName} · 按完成时间统计</div>
      <div class="review-stats">
        <div class="stat-card"><div class="stat-num">${total}</div><div class="stat-label">完成事项</div></div>
        <div class="stat-card"><div class="stat-num">${activeDays}</div><div class="stat-label">活跃天数</div></div>
        <div class="stat-card"><div class="stat-num">${pomo}</div><div class="stat-label">番茄专注</div></div>
      </div>
      <div class="week-bars">
        ${dayCounts.map((count, i) => {
          const isToday = i === todayIdx;
          const heightPct = count === 0 ? 0 : Math.max(8, Math.round((count / maxCount) * 100));
          return `<div class="bar-col" title="${dayNames[i]} 完成 ${count} 项">
            <span class="bar-count">${count || ''}</span>
            <div class="bar-track"><div class="bar ${count === 0 ? 'is-zero' : ''} ${isToday ? 'is-today' : ''}" style="height:${count === 0 ? 3 : heightPct}%"></div></div>
            <span class="bar-label ${isToday ? 'text-ok' : ''}">${dayNames[i].slice(1)}</span>
          </div>`;
        }).join('')}
      </div>
      <div class="week-message">${esc(msg)}</div>
      ${listHtml}`;

    const prevBtn = content.querySelector('#reviewPrev');
    const nextBtn = content.querySelector('#reviewNext');
    if (prevBtn) prevBtn.addEventListener('click', () => { weekOffset -= 1; render(); });
    if (nextBtn) nextBtn.addEventListener('click', () => { if (weekOffset < 0) { weekOffset += 1; render(); } });
  }

  render();
  void modal;
}

/* ---------------- 回收站 ---------------- */

export function openTrashModal(app) {
  const modal = buildModal({
    title: '回收站',
    wide: true,
    bodyHtml: `
      <p class="organize-intro">回收站记录自删除起保留 <strong>30 天</strong>，超期或永久删除后将彻底清除；恢复后可撤销。</p>
      <div id="trashError" class="picker-error" hidden></div>
      <div id="trashList"></div>`,
    footerHtml: `
      <button class="btn danger sm" id="trashEmpty">清空回收站</button>
      <span class="spacer"></span>
      <button class="btn" data-modal-close>关闭</button>`,
  });
  const listEl = modal.root.querySelector('#trashList');
  const errEl = modal.root.querySelector('#trashError');
  const emptyBtn = modal.root.querySelector('#trashEmpty');
  let confirmEmpty = false;

  function typeLabel(entry) {
    return entry.itemType === 'task' ? '待办' : entry.itemType === 'project' ? '项目' : '子事项';
  }

  function setError(msg) {
    if (msg) {
      errEl.textContent = msg;
      errEl.hidden = false;
    } else {
      errEl.hidden = true;
    }
  }

  function render() {
    const state = app.getState();
    const entries = state.trash.slice().sort((a, b) => b.deletedAt - a.deletedAt);
    emptyBtn.disabled = entries.length === 0;
    confirmEmpty = false;
    emptyBtn.textContent = '清空回收站';
    if (!entries.length) {
      listEl.innerHTML = '<div class="section-empty">回收站是空的。</div>';
      return;
    }
    listEl.innerHTML = entries.map((entry) => {
      const remaining = Math.max(0, Math.ceil((entry.deletedAt + 30 * 86400000 - Date.now()) / 86400000));
      const origin = entry.itemType === 'child'
        ? `原项目：${entry.origin && entry.origin.projectTitle ? entry.origin.projectTitle : '未知'}`
        : (entry.itemType === 'project' && Array.isArray(entry.item.children) ? `含 ${entry.item.children.length} 个子事项` : '');
      const sub = [
        `<span class="chip muted">${typeLabel(entry)}</span>`,
        `<span>删除于 ${esc(Nlp.formatFullDateTime(entry.deletedAt))}</span>`,
        `<span>剩余 ${remaining} 天</span>`,
        origin ? `<span>${esc(origin)}</span>` : '',
      ].join('');
      return `
        <div class="trash-item" data-trash="${esc(entry.id)}">
          <div class="ti-main">
            <div class="ti-title">${esc(entry.item.title || '（无标题）')}</div>
            <div class="ti-sub">${sub}</div>
          </div>
          <div class="ti-actions">
            <button class="btn sm" data-trash-act="restore" data-id="${esc(entry.id)}">恢复</button>
            <button class="btn sm danger" data-trash-act="delete" data-id="${esc(entry.id)}">永久删除</button>
          </div>
        </div>`;
    }).join('');
  }

  listEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-trash-act]');
    if (!btn) return;
    setError('');
    const id = btn.dataset.id;
    const res = await app.dispatch({ type: btn.dataset.trashAct === 'restore' ? 'trash.restore' : 'trash.delete', payload: { trashId: id } });
    if (!res.ok) setError(res.error || '操作失败');
    render();
  });

  emptyBtn.addEventListener('click', async () => {
    if (!confirmEmpty) {
      confirmEmpty = true;
      emptyBtn.textContent = '再次点击确认清空';
      setTimeout(() => {
        if (confirmEmpty) {
          confirmEmpty = false;
          emptyBtn.textContent = '清空回收站';
        }
      }, 3000);
      return;
    }
    confirmEmpty = false;
    setError('');
    const res = await app.dispatch({ type: 'trash.empty', payload: {} });
    if (!res.ok) setError(res.error || '操作失败');
    render();
  });

  render();
}

/* ---------------- 全局搜索 ---------------- */

export function openSearchModal(app) {
  const backdrop = document.createElement('div');
  backdrop.className = 'search-backdrop';
  backdrop.innerHTML = `
    <div class="search-panel" role="dialog" aria-modal="true" aria-label="全局搜索">
      <div class="search-input-wrap">
        ${ICONS.search}
        <input class="search-input" id="searchInput" placeholder="搜索待办、已完成与项目子事项…" spellcheck="false" autocomplete="off">
        <button class="icon-btn sm" data-modal-close title="关闭">${ICONS.close}</button>
      </div>
      <div class="search-results" id="searchResults"></div>
      <div class="search-hint">↑↓ 选择 · Enter 定位 · Esc 关闭</div>
    </div>`;
  const close = () => {
    document.removeEventListener('keydown', onDocKey, true);
    backdrop.remove();
  };
  backdrop.__close = close;
  modalLayer().appendChild(backdrop);

  const input = backdrop.querySelector('#searchInput');
  const resultsEl = backdrop.querySelector('#searchResults');
  let results = [];
  let focusIndex = 0;

  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelector('[data-modal-close]').addEventListener('click', close);

  function collect(state, query) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const out = [];
    const match = (text) => String(text || '').toLowerCase().includes(q);
    for (const t of state.tasks) {
      if (match(t.title) || match(t.note)) {
        out.push({ kind: 'task', id: t.id, title: t.title, completed: t.completed, note: t.note, remindAt: t.remindAt, repeat: t.repeat, projectTitle: '' });
      }
    }
    for (const p of state.projects) {
      if (match(p.title) || match(p.note)) {
        out.push({ kind: 'project', id: p.id, title: p.title, completed: p.completed, note: p.note, projectTitle: '', childCount: p.children.length });
      }
      for (const c of p.children) {
        if (match(c.title) || match(c.note)) {
          out.push({ kind: 'child', id: c.id, projectId: p.id, title: c.title, completed: c.completed, note: c.note, remindAt: c.remindAt, repeat: c.repeat, projectTitle: p.title, projectCompleted: p.completed });
        }
      }
    }
    // 未完成的排在前面，其次按标题前缀命中优先
    out.sort((a, b) => {
      const ca = a.completed ? 1 : 0;
      const cb = b.completed ? 1 : 0;
      if (ca !== cb) return ca - cb;
      const pa = a.title.toLowerCase().startsWith(q) ? 0 : 1;
      const pb = b.title.toLowerCase().startsWith(q) ? 0 : 1;
      return pa - pb;
    });
    return out.slice(0, 60);
  }

  function renderResults() {
    const query = input.value;
    results = query.trim() ? collect(app.getState(), query) : [];
    if (!query.trim()) {
      resultsEl.innerHTML = '<div class="search-empty">输入关键词，实时搜索待办、已完成与项目子事项</div>';
      return;
    }
    if (!results.length) {
      resultsEl.innerHTML = '<div class="search-empty">没有找到匹配的事项</div>';
      return;
    }
    if (focusIndex >= results.length) focusIndex = 0;
    resultsEl.innerHTML = results.map((r, i) => {
      const typeLabel = r.kind === 'task' ? '待办' : r.kind === 'project' ? '项目' : '子事项';
      const sub = [
        `<span class="chip muted">${typeLabel}</span>`,
        r.projectTitle ? `<span class="chip muted">${esc(r.projectTitle)}</span>` : '',
        r.completed ? '<span class="chip muted">已完成</span>' : '',
        r.remindAt ? `<span class="chip">${ICONS.clock}<span>${esc(r.repeat ? Nlp.describeRepeat(r.repeat) : Nlp.formatReminder(r.remindAt, null))}</span></span>` : '',
      ].join('');
      return `
        <button class="search-result ${r.completed ? 'is-done' : ''} ${i === focusIndex ? 'is-focused' : ''}" data-search-index="${i}">
          <span class="row-main">
            <span class="sr-title">${esc(r.title)}</span>
            <span class="sr-sub">${sub}</span>
          </span>
        </button>`;
    }).join('');
  }

  resultsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-search-index]');
    if (!btn) return;
    const target = results[Number(btn.dataset.searchIndex)];
    close();
    if (target) app.jumpToResult(target);
  });

  function scrollFocused() {
    const el = resultsEl.querySelector('.search-result.is-focused');
    if (el) el.scrollIntoView({ block: 'nearest' });
  }

  input.addEventListener('input', () => {
    focusIndex = 0;
    renderResults();
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length) { focusIndex = (focusIndex + 1) % results.length; renderResults(); scrollFocused(); }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length) { focusIndex = (focusIndex - 1 + results.length) % results.length; renderResults(); scrollFocused(); }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = results[focusIndex];
      if (target) { close(); app.jumpToResult(target); }
    }
  });

  function onDocKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }
  document.addEventListener('keydown', onDocKey, true);
  renderResults();
  setTimeout(() => input.focus(), 20);
}

/* ---------------- 设置 ---------------- */

const SETTINGS_TABS = [
  { id: 'appearance', label: '外观' },
  { id: 'todo', label: '待办管理' },
  { id: 'window', label: '窗口行为' },
  { id: 'advanced', label: '高级设置' },
  { id: 'sync', label: '云同步' },
  { id: 'about', label: '关于' },
];

export function openSettingsModal(app, initialTab) {
  const init = app.getInitInfo();
  const draft = JSON.parse(JSON.stringify(app.getState().settings));
  let activeTab = SETTINGS_TABS.some((t) => t.id === initialTab) ? initialTab : 'appearance';
  let hotkeyError = '';
  let recording = false;
  let pendingPatch = {};
  let patchTimer = null;
  let statusMessage = '';
  let statusKind = '';
  let clearConfirm = false;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal settings-modal" role="dialog" aria-modal="true" aria-label="设置">
      <div class="modal-header">
        <h3 class="modal-title">设置</h3>
        <button class="icon-btn sm" data-modal-close title="关闭">${ICONS.close}</button>
      </div>
      <div class="settings-layout">
        <nav class="settings-nav" id="settingsNav" role="tablist">
          ${SETTINGS_TABS.map((t) => `<button type="button" role="tab" data-stab="${t.id}">${t.label}</button>`).join('')}
        </nav>
        <div class="settings-content" id="settingsContent"></div>
      </div>
    </div>`;
  let closed = false;
  const flushPatch = async () => {
    clearTimeout(patchTimer);
    patchTimer = null;
    const patch = pendingPatch;
    pendingPatch = {};
    if (Object.keys(patch).length) await app.dispatch({ type: 'settings.update', payload: { patch } });
  };
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyCapture, true);
    if (Object.keys(pendingPatch).length) {
      const patch = pendingPatch;
      pendingPatch = {};
      app.dispatch({ type: 'settings.update', payload: { patch } });
    }
    backdrop.remove();
  };
  backdrop.__close = close;
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.addEventListener('click', (e) => {
    if (e.target.closest('[data-modal-close]')) close();
  });
  modalLayer().appendChild(backdrop);

  const navEl = backdrop.querySelector('#settingsNav');
  const contentEl = backdrop.querySelector('#settingsContent');

  function patchSettings(patch, immediate) {
    Object.assign(draft, patch);
    app.previewSettings && app.previewSettings(Object.assign({}, draft));
    Object.assign(pendingPatch, patch);
    if (immediate) {
      flushPatch();
    } else {
      clearTimeout(patchTimer);
      patchTimer = setTimeout(() => { flushPatch(); }, 70);
    }
  }

  function settingRow(name, desc, controlHtml, extraClass) {
    return `
      <div class="setting-row ${extraClass || ''}">
        <div class="setting-info">
          <div class="setting-name">${esc(name)}</div>
          ${desc ? `<div class="setting-desc">${esc(desc)}</div>` : ''}
        </div>
        <div class="setting-control">${controlHtml}</div>
      </div>`;
  }

  function switchHtml(key, checked) {
    return `<button type="button" class="switch" role="switch" aria-checked="${checked ? 'true' : 'false'}" data-toggle="${key}" aria-label="${key}"></button>`;
  }

  function appearanceHtml() {
    const swatches = [
      { id: 'dark', label: '深色' },
      { id: 'light', label: '浅色' },
      { id: 'paper', label: '暖纸' },
    ];
    return `
      <div class="settings-section-title">主题</div>
      <div class="theme-cards">
        ${swatches.map((s) => `<button type="button" class="theme-card" data-theme-set="${s.id}" aria-pressed="${draft.theme === s.id ? 'true' : 'false'}"><span class="theme-swatch ${s.id}"></span><span>${s.label}</span></button>`).join('')}
      </div>
      <div class="settings-section-title">外观细节（实时生效）</div>
      ${settingRow('字号', '正文、设置项与标题整体字号', `<div class="setting-slider"><input type="range" class="range" data-range="fontSize" min="12" max="20" step="1" value="${draft.fontSize}"><span class="setting-value" data-value="fontSize">${draft.fontSize}px</span></div>`)}
      ${settingRow('窗口不透明度', '调节窗口背景的透明程度，文字始终清晰锐利', `<div class="setting-slider"><input type="range" class="range" data-range="opacity" min="10" max="100" step="1" value="${draft.opacity}"><span class="setting-value" data-value="opacity">${draft.opacity}%</span></div>`)}
      ${settingRow('毛玻璃模糊', '背景玻璃模糊质感强度', `<div class="setting-slider"><input type="range" class="range" data-range="blur" min="0" max="100" step="5" value="${draft.blur}"><span class="setting-value" data-value="blur">${draft.blur}%</span></div>`)}
      ${settingRow('事项间距', '按阅读密度习惯选择列表间距', `<div class="segmented" data-seg="spacing">${[['compact', '紧凑'], ['standard', '标准'], ['loose', '宽松']].map(([v, l]) => `<button type="button" data-seg-val="${v}" aria-pressed="${draft.spacing === v ? 'true' : 'false'}">${l}</button>`).join('')}</div>`)}
      ${settingRow('窗口圆角', '8px～48px，实时联动玻璃背景与四角留白', `<div class="setting-slider"><input type="range" class="range" data-range="cornerRadius" min="8" max="48" step="1" value="${draft.cornerRadius}"><span class="setting-value" data-value="cornerRadius">${draft.cornerRadius}px</span></div>`)}
    `;
  }

  function todoHtml() {
    const hotkeyLabel = recording ? '按下新快捷键…' : draft.quickCaptureHotkey;
    return `
      <div class="settings-section-title">快捷记录</div>
      ${settingRow('开启全局快捷记录', '在任意软件界面一键呼出悬浮输入窗；Enter 保存后自动把焦点归还给原窗口', switchHtml('quickCaptureEnabled', draft.quickCaptureEnabled))}
      <div class="setting-row">
        <div class="setting-info">
          <div class="setting-name">快捷记录热键</div>
          <div class="setting-desc">点击按钮后直接按下新的组合键（需包含 Ctrl / Alt / Shift，例如 Alt+Q、Ctrl+Shift+Space）</div>
        </div>
        <div class="setting-control">
          <button type="button" class="hotkey-btn ${recording ? 'recording' : ''}" id="hotkeyBtn">${esc(hotkeyLabel)}</button>
        </div>
      </div>
      <div class="hotkey-error" id="hotkeyError" ${hotkeyError ? '' : 'hidden'}>${esc(hotkeyError)}</div>
      <div class="settings-section-title">专注与提醒</div>
      ${settingRow('便捷番茄钟', '默认开启。在每条待办的星标旁显示番茄钟入口，一键设时长开启专注；到点轻提示一键完成并计入每周回顾', switchHtml('convenientPomodoro', draft.convenientPomodoro))}
      ${settingRow('番茄钟默认时长', '点击条目上的番茄钟图标时使用的时长', `<div class="segmented" data-seg="pomodoroDefaultMinutes">${[15, 25, 45, 60].map((m) => `<button type="button" data-seg-val="${m}" aria-pressed="${Number(draft.pomodoroDefaultMinutes) === m ? 'true' : 'false'}">${m} 分钟</button>`).join('')}</div>`)}
      ${settingRow('待办轻提示', '存在未完成待办时，按间隔以无焦点轻浮窗温和提醒；全屏、锁屏等专注状态下自动静默', switchHtml('quickReminderEnabled', draft.quickReminderEnabled))}
      ${settingRow('轻提示间隔', '每隔多久提示一次未完成待办', `<select class="field-select" data-select="quickReminderInterval" style="width:104px" ${draft.quickReminderEnabled ? '' : 'disabled'}>${[[30, '30 分钟'], [60, '1 小时'], [120, '2 小时'], [180, '3 小时']].map(([v, l]) => `<option value="${v}" ${Number(draft.quickReminderInterval) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
    `;
  }

  function windowHtml() {
    return `
      <div class="settings-section-title">窗口与桌面</div>
      ${settingRow('最小化按钮行为', '点击最小化按钮后默认收成桌面悬浮胶囊，也可切换为隐藏到托盘', `<div class="segmented" data-seg="minimizeAction">${[['capsule', '悬浮胶囊'], ['tray', '隐藏到托盘']].map(([v, l]) => `<button type="button" data-seg-val="${v}" aria-pressed="${draft.minimizeAction === v ? 'true' : 'false'}">${l}</button>`).join('')}</div>`)}
      ${settingRow('关闭时隐藏到托盘', '开启后关闭窗口仍在后台保持提醒与快捷键生效；关闭此项后关闭窗口直接退出程序', switchHtml('closeToTray', draft.closeToTray))}
      ${settingRow('窗口图钉模式', '右上角图钉可在三档间切换：普通、置顶、固定桌面', `<div class="segmented" data-seg="pinMode">${[['normal', '普通'], ['top', '置顶'], ['desktop', '固定桌面']].map(([v, l]) => `<button type="button" data-seg-val="${v}" aria-pressed="${draft.pinMode === v ? 'true' : 'false'}">${l}</button>`).join('')}</div>`)}
      ${settingRow('锁定窗口位置', '防误拖与缩放，不影响列表勾选、编辑与复制文字；固定桌面模式下自动锁定', switchHtml('positionLocked', Boolean(draft.positionLocked) || draft.pinMode === 'desktop'))}
      ${settingRow('开机自动启动', '写入当前用户启动项（Windows 启动项 / macOS 登录项 / Linux autostart）', switchHtml('autoStart', draft.autoStart))}
      <div class="form-hint" style="margin-top:8px">拖动窗口顶部可移动位置；拖动四边与四角可调整大小；窗口位置与大小会自动记忆。</div>
    `;
  }

  function advancedHtml() {
    const snapshotDir = draft.snapshotDir || `${init.dataDir}${init.platform === 'win32' ? '\\' : '/'}backups`;
    return `
      <div class="settings-section-title">导出与备份</div>
      <div class="settings-actions">
        <button type="button" class="btn sm" data-act="export-xlsx">导出全部待办（Excel）</button>
        <button type="button" class="btn sm" data-act="export-backup">备份当前数据…</button>
        <button type="button" class="btn sm" data-act="import-backup">从备份恢复…</button>
        <button type="button" class="btn sm" data-act="open-trash">回收站</button>
      </div>
      <div class="form-hint">Excel（.xlsx）为 13 列标准表格，仅用于查看和归档，不能用于恢复；换机迁移或完整还原请使用 .json 备份。</div>
      <div id="advancedStatus" class="${statusKind === 'error' ? 'hotkey-error' : 'form-hint'}" ${statusMessage ? '' : 'hidden'} style="${statusKind === 'ok' ? 'color:var(--accent-bright);word-break:break-all' : 'word-break:break-all'}">${esc(statusMessage)}</div>
      <div class="settings-section-title">已完成与快照</div>
      <div class="settings-actions">
        <button type="button" class="btn sm danger" id="clearDoneBtn">${clearConfirm ? '再次点击确认清空' : '清空已完成事项'}</button>
      </div>
      ${settingRow('清空时保留备份', '清空已完成事项前自动生成 JSON 快照，方便找回', switchHtml('keepBackupOnClear', draft.keepBackupOnClear))}
      <div class="setting-name" style="font-size:.88em;margin-top:6px">快照存放目录</div>
      <div class="path-box">${esc(snapshotDir)}</div>
      <div class="settings-actions">
        <button type="button" class="btn sm" data-act="choose-snapshot-dir">选择…</button>
        ${draft.snapshotDir ? '<button type="button" class="btn sm ghost" data-act="reset-snapshot-dir">恢复默认目录</button>' : ''}
      </div>
      <div class="settings-section-title">数据目录</div>
      <div class="path-box">${esc(init.dataDir)}</div>
      <div class="settings-actions">
        <button type="button" class="btn sm" data-act="open-data-dir">打开数据目录</button>
      </div>
      <div class="form-hint">主数据为 data.json（原子写入并保留 data.json.bak）；启动发现 data.json 损坏时会保留 data.corrupt-* 原件并尝试从 .bak 恢复。常规 Windows 路径为 %APPDATA%\\YiBu，可用环境变量 YIBU_DATA_DIR 覆盖。</div>
    `;
  }

  function syncHtml() {
    return `
      <div class="about-block">
        <h4>本地优先 · 数据只保存在本机</h4>
        <p>本软件「一步 · 极简待办」坚持本地优先，不包含远程账号、云同步服务器与支付/会员服务。所有待办、项目、分组、提醒、每周回顾与回收站数据都保存在本机数据目录，不联网、不上传、无广告。</p>
        <h4>换机与迁移</h4>
        <ul>
          <li>在「高级设置 → 备份当前数据…」导出完整 .json 备份，在新设备使用「从备份恢复…」还原；</li>
          <li>恢复前会自动生成 pre-restore 快照，恢复后仍可撤销；</li>
          <li>删除的记录在回收站保留 30 天，清空已完成事项前可自动保留 JSON 快照。</li>
        </ul>
        <h4>数据位置</h4>
        <div class="path-box">${esc(init.dataDir)}</div>
      </div>`;
  }

  function aboutHtml() {
    return `
      <div class="about-block">
        <h4>一步 · 极简待办 v${esc(init.version)}</h4>
        <p>一款本地优先、无广告的极简桌面待办与悬浮便签软件：支持液态玻璃三主题、全局快捷闪记、桌面悬浮胶囊、一键本机智能整理、自然语言与四类周期提醒、悬浮胶囊番茄钟、项目悬浮便签、每周回顾、回收站与 13 列 Excel 导出。</p>
        <h4>常用快捷键</h4>
        <ul>
          <li><strong>${esc(draft.quickCaptureHotkey)}</strong>：全局快捷记录（可在「待办管理」修改）</li>
          <li><strong>Ctrl + F</strong>：全局搜索</li>
          <li><strong>Ctrl + Z</strong>：撤销上一步操作（编辑文字时优先撤销输入）</li>
          <li><strong>Enter</strong>：保存编辑 / 添加；<strong>Esc</strong>：取消</li>
          <li><strong>Alt + Enter</strong>：编辑时换行；输入框粘贴多行文字可一键拆分</li>
        </ul>
        <h4>数据与隐私</h4>
        <p>所有数据仅保存在本机：<span class="text-muted">${esc(init.dataDir)}</span></p>
      </div>`;
  }

  function render() {
    navEl.querySelectorAll('[data-stab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.stab === activeTab ? 'true' : 'false'));
    if (activeTab === 'appearance') contentEl.innerHTML = appearanceHtml();
    else if (activeTab === 'todo') contentEl.innerHTML = todoHtml();
    else if (activeTab === 'window') contentEl.innerHTML = windowHtml();
    else if (activeTab === 'advanced') contentEl.innerHTML = advancedHtml();
    else if (activeTab === 'sync') contentEl.innerHTML = syncHtml();
    else contentEl.innerHTML = aboutHtml();
    bindContent();
  }

  function bindContent() {
    contentEl.querySelectorAll('[data-toggle]').forEach((sw) => {
      sw.addEventListener('click', () => {
        const key = sw.dataset.toggle;
        const next = sw.getAttribute('aria-checked') !== 'true';
        if (key === 'positionLocked' && draft.pinMode === 'desktop') return;
        sw.setAttribute('aria-checked', next ? 'true' : 'false');
        patchSettings({ [key]: next }, true);
        if (key === 'quickReminderEnabled') render();
      });
    });

    contentEl.querySelectorAll('[data-range]').forEach((range) => {
      range.addEventListener('input', () => {
        const key = range.dataset.range;
        const val = Number(range.value);
        const valEl = contentEl.querySelector(`[data-value="${key}"]`);
        if (valEl) valEl.textContent = key === 'blur' ? `${val}%` : key === 'opacity' ? `${val}%` : `${val}px`;
        patchSettings({ [key]: val }, false);
      });
      range.addEventListener('change', () => flushPatch());
    });

    contentEl.querySelectorAll('[data-seg]').forEach((seg) => {
      seg.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-seg-val]');
        if (!btn) return;
        const key = seg.dataset.seg;
        let val = btn.dataset.segVal;
        if (['pomodoroDefaultMinutes', 'quickReminderInterval'].includes(key)) val = Number(val);
        seg.querySelectorAll('[data-seg-val]').forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
        if (key === 'pinMode') {
          draft.pinMode = val;
          if (val === 'desktop') {
            draft.positionLocked = true;
            render();
          }
        }
        patchSettings({ [key]: val }, true);
      });
    });

    contentEl.querySelectorAll('[data-select]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const key = sel.dataset.select;
        patchSettings({ [key]: Number(sel.value) }, true);
      });
    });

    contentEl.querySelectorAll('[data-theme-set]').forEach((btn) => {
      btn.addEventListener('click', () => {
        contentEl.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
        patchSettings({ theme: btn.dataset.themeSet }, true);
      });
    });

    const hotkeyBtn = contentEl.querySelector('#hotkeyBtn');
    if (hotkeyBtn) {
      hotkeyBtn.addEventListener('click', () => {
        recording = true;
        hotkeyError = '';
        render();
        setTimeout(() => {
          const b = contentEl.querySelector('#hotkeyBtn');
          if (b) b.focus();
        }, 0);
      });
    }

    contentEl.querySelectorAll('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => handleAdvancedAction(btn.dataset.act));
    });

    const clearBtn = contentEl.querySelector('#clearDoneBtn');
    if (clearBtn) {
      clearBtn.addEventListener('click', async () => {
        if (!clearConfirm) {
          clearConfirm = true;
          clearBtn.textContent = '再次点击确认清空';
          setTimeout(() => { clearConfirm = false; if (clearBtn.isConnected) clearBtn.textContent = '清空已完成事项'; }, 3000);
          return;
        }
        clearConfirm = false;
        clearBtn.textContent = '清空已完成事项';
        await flushPatch();
        const res = await app.dispatch({ type: 'clearCompleted', payload: {} });
        if (res.ok) {
          const backup = res.data && res.data.backupPath ? `；已保留快照：${res.data.backupPath}` : '';
          statusKind = 'ok';
          statusMessage = `${res.toast || '已清空'}${backup}`;
          app.showSnackbar(res.toast || '已清空已完成事项', { undo: true });
        } else {
          statusKind = 'error';
          statusMessage = res.error || '清空失败';
        }
        render();
      });
    }
  }

  async function handleAdvancedAction(action) {
    statusKind = '';
    statusMessage = '';
    if (action === 'export-xlsx') {
      const res = await app.api.files.exportXlsx();
      if (res && res.ok) {
        statusKind = 'ok';
        statusMessage = `已导出 ${res.rows} 行 × ${res.columns} 列：${res.path}`;
        app.showSnackbar('已导出 Excel 表格');
      } else if (res && res.error) {
        statusKind = 'error';
        statusMessage = res.error;
      }
    } else if (action === 'export-backup') {
      const res = await app.api.files.exportBackup();
      if (res && res.ok) {
        statusKind = 'ok';
        statusMessage = `已保存完整 JSON 备份：${res.path}`;
        app.showSnackbar('已备份当前数据');
      } else if (res && res.error) {
        statusKind = 'error';
        statusMessage = res.error;
      }
    } else if (action === 'import-backup') {
      const res = await app.api.files.importBackup();
      if (res && res.ok) {
        app.applyStateSnapshot && app.applyStateSnapshot(res.state);
        statusKind = 'ok';
        const s = res.summary || {};
        statusMessage = `已从备份恢复：项目 ${s.projects || 0} 个、子事项 ${s.children || 0} 条、待办 ${s.tasks || 0} 条、回收站 ${s.trash || 0} 项${res.snapshotPath ? `；恢复前快照：${res.snapshotPath}` : ''}`;
        app.showSnackbar('已从备份恢复', { undo: true });
      } else if (res && res.error) {
        statusKind = 'error';
        statusMessage = res.error;
      }
    } else if (action === 'open-trash') {
      openTrashModal(app);
      return;
    } else if (action === 'choose-snapshot-dir') {
      const res = await app.api.files.chooseSnapshotDir();
      if (res && res.ok) {
        draft.snapshotDir = res.dir;
        statusKind = 'ok';
        statusMessage = `快照目录已设置为：${res.dir}`;
        app.showSnackbar('已更新快照目录');
      } else if (res && res.error) {
        statusKind = 'error';
        statusMessage = res.error;
      }
    } else if (action === 'reset-snapshot-dir') {
      patchSettings({ snapshotDir: '' }, true);
      statusKind = 'ok';
      statusMessage = '已恢复默认快照目录';
    } else if (action === 'open-data-dir') {
      const res = await app.api.files.openDataDir();
      if (res && res.error) {
        statusKind = 'error';
        statusMessage = res.error;
      }
    }
    render();
    if (statusMessage && activeTab === 'advanced') {
      const el = contentEl.querySelector('#advancedStatus');
      if (el) {
        el.hidden = false;
        el.className = statusKind === 'error' ? 'hotkey-error' : 'form-hint';
        el.style.color = statusKind === 'ok' ? 'var(--accent-bright)' : '';
        el.style.wordBreak = 'break-all';
        el.textContent = statusMessage;
      }
    }
  }

  async function onKeyCapture(e) {
    if (!recording) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') {
      recording = false;
      hotkeyError = '';
      render();
      return;
    }
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
    const accel = keyEventToAccelerator(e);
    if (!accel) {
      hotkeyError = '请同时按下 Ctrl / Alt / Shift 等修饰键与主键';
      recording = false;
      render();
      return;
    }
    recording = false;
    const res = await app.api.hotkey.set(accel);
    if (res && res.ok) {
      draft.quickCaptureHotkey = accel;
      draft.quickCaptureEnabled = true;
      hotkeyError = '';
    } else {
      hotkeyError = (res && res.error) || '快捷键注册失败，可能已被其他软件占用';
    }
    render();
  }

  navEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-stab]');
    if (!btn) return;
    flushPatch();
    activeTab = btn.dataset.stab;
    recording = false;
    statusMessage = '';
    render();
  });

  document.addEventListener('keydown', onKeyCapture, true);
  render();
}
