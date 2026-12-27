import { ICONS, esc, applyTheme } from './util.js';
import { openReminderPicker } from './picker.js';

const api = window.yibu;
const Nlp = window.YiBuNLP;

const shell = document.getElementById('shell');
const titleEl = document.getElementById('title');
const progressTextEl = document.getElementById('progressText');
const progressFillEl = document.getElementById('progressFill');
const metaHintEl = document.getElementById('metaHint');
const noteEl = document.getElementById('note');
const listEl = document.getElementById('list');
const addInput = document.getElementById('addInput');
const btnPin = document.getElementById('btnPin');
const btnClose = document.getElementById('btnClose');
const fxCanvas = document.getElementById('fx');
const resizeHandle = document.getElementById('resizeHandle');

btnPin.innerHTML = ICONS.pin;
btnClose.innerHTML = ICONS.close;

let projectId = null;
let state = null;
let pinned = false;
let editing = null; // { kind:'project'|'child', childId? }
let dissolving = false;
let wasCompleted = false;
let addComposing = false;

function project() {
  return state ? state.projects.find((p) => p.id === projectId) : null;
}

function renderPin() {
  btnPin.classList.toggle('is-active', pinned);
  btnPin.title = pinned ? '取消置顶便签' : '置顶便签';
}

function childChips(c) {
  const chips = [];
  if (c.remindAt) {
    const label = c.repeat ? Nlp.describeRepeat(c.repeat) : Nlp.formatReminder(c.remindAt, null);
    chips.push(`<span class="chip ${c.remindAt <= Date.now() ? 'warn' : ''}">${c.repeat ? ICONS.repeat : ICONS.clock}<span>${esc(label)}</span></span>`);
  }
  if (c.note) chips.push(`<span class="chip muted" title="${esc(c.note)}">${ICONS.note}<span>备注</span></span>`);
  if (!chips.length) return '';
  return `<div class="row-meta" style="margin-top:3px">${chips.join('')}</div>`;
}

function render() {
  const p = project();
  if (!p) {
    api.win.closeSticky(projectId);
    return;
  }
  document.title = `一步 · ${p.title}`;
  const done = p.children.filter((c) => c.completed).length;
  const total = p.children.length;
  progressTextEl.textContent = `${done}/${total}`;
  progressFillEl.style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
  metaHintEl.textContent = p.completed ? '已完成并归档' : '全部勾完自动归档';
  noteEl.textContent = p.note || '';

  if (editing && editing.kind === 'project') {
    titleEl.innerHTML = `<textarea class="sticky-inline-edit" id="editProject" rows="1">${esc(p.title)}</textarea>`;
    const ta = document.getElementById('editProject');
    sizeTextarea(ta);
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    bindEdit(ta, 'project');
  } else {
    titleEl.textContent = p.title;
  }

  if (!p.children.length) {
    listEl.innerHTML = '<div class="sticky-empty">还没有子事项，在下方添加第一条吧。</div>';
  } else {
    listEl.innerHTML = p.children.map((c) => {
      const isEditing = editing && editing.kind === 'child' && editing.childId === c.id;
      const titleHtml = isEditing
        ? `<textarea class="sticky-inline-edit" data-edit-child="${esc(c.id)}" rows="1">${esc(c.title)}</textarea>`
        : `<div class="sticky-child-title" data-child-title="${esc(c.id)}">${esc(c.title)}</div>`;
      return `
        <div class="sticky-child ${c.completed ? 'is-done' : ''}" data-child="${esc(c.id)}">
          <button class="check sm" role="checkbox" aria-checked="${c.completed ? 'true' : 'false'}" data-action="toggle-child" data-child="${esc(c.id)}" title="完成子事项">${ICONS.check}</button>
          <div class="sticky-child-main">${titleHtml}${childChips(c)}</div>
          <button class="row-btn" data-action="child-remind" data-child="${esc(c.id)}" title="设置时间提醒" style="opacity:.6">${ICONS.clock}</button>
          <button class="row-btn star" data-action="child-delete" data-child="${esc(c.id)}" title="删除子事项" style="opacity:.55">${ICONS.trash}</button>
        </div>`;
    }).join('');
    if (editing && editing.kind === 'child') {
      const ta = listEl.querySelector(`[data-edit-child="${CSS.escape(editing.childId)}"]`);
      if (ta) {
        sizeTextarea(ta);
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
        bindEdit(ta, 'child');
      }
    }
  }

  if (p.completed && !wasCompleted) {
    wasCompleted = true;
    playDissolve();
  }
}

function sizeTextarea(ta) {
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(110, Math.max(22, ta.scrollHeight))}px`;
}

function bindEdit(ta, kind) {
  ta.addEventListener('input', () => sizeTextarea(ta));
  ta.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      await commitEdit(ta.value, kind);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      editing = null;
      render();
    }
  });
  ta.addEventListener('blur', () => {
    if (editing) commitEdit(ta.value, kind);
  });
}

async function commitEdit(value, kind) {
  const p = project();
  const text = String(value || '').trim();
  const current = editing;
  editing = null;
  if (!p || !current) { render(); return; }
  if (kind === 'project') {
    if (text && text !== p.title) {
      await api.dispatch({ type: 'project.update', payload: { id: p.id, patch: { title: text } } });
    }
  } else if (current.childId) {
    const child = p.children.find((c) => c.id === current.childId);
    if (child && text && text !== child.title) {
      await api.dispatch({ type: 'child.update', payload: { projectId: p.id, childId: child.id, patch: { title: text } } });
    }
  }
  render();
}

titleEl.addEventListener('dblclick', () => {
  editing = { kind: 'project' };
  render();
});

listEl.addEventListener('click', async (e) => {
  const check = e.target.closest('[data-action="toggle-child"]');
  if (check) {
    const childId = check.dataset.child;
    await api.dispatch({ type: 'project.toggleChild', payload: { projectId, childId, via: 'todo' } });
    return;
  }
  const del = e.target.closest('[data-action="child-delete"]');
  if (del) {
    await api.dispatch({ type: 'child.delete', payload: { projectId, childId: del.dataset.child } });
    return;
  }
  const remind = e.target.closest('[data-action="child-remind"]');
  if (remind) {
    const childId = remind.dataset.child;
    const p = project();
    const child = p && p.children.find((c) => c.id === childId);
    if (!child) return;
    openReminderPicker({
      existing: { remindAt: child.remindAt, repeat: child.repeat, remindQueue: child.remindQueue },
      taskTitle: `${p.title} · ${child.title}`,
      container: document.body,
      allowClear: Boolean(child.remindAt || child.repeat),
      onApply: async (result) => {
        await api.dispatch({
          type: 'reminder.set',
          payload: { kind: 'child', id: childId, projectId, remindAt: result.remindAt, repeat: result.repeat, remindQueue: result.remindQueue },
        });
      },
      onClear: async () => {
        await api.dispatch({ type: 'reminder.clear', payload: { kind: 'child', id: childId, projectId } });
      },
      onClose: () => render(),
    });
  }
});

listEl.addEventListener('dblclick', (e) => {
  const t = e.target.closest('[data-child-title]');
  if (!t) return;
  editing = { kind: 'child', childId: t.dataset.childTitle };
  render();
});

async function addChild() {
  const raw = addInput.value.trim();
  if (!raw) return;
  const parsed = Nlp.parseNaturalLanguage(raw);
  const payload = { projectId, title: parsed.hasReminder ? parsed.title : raw };
  if (parsed.hasReminder) {
    if (parsed.repeat) payload.repeat = parsed.repeat;
    else {
      payload.remindAt = parsed.remindAt;
      if (parsed.remindQueue && parsed.remindQueue.length) payload.remindQueue = parsed.remindQueue;
    }
  }
  const res = await api.dispatch({ type: 'project.addChild', payload });
  if (res && res.ok) {
    addInput.value = '';
    addInput.focus();
  }
}

addInput.addEventListener('compositionstart', () => { addComposing = true; });
addInput.addEventListener('compositionend', () => { addComposing = false; });
addInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing && !addComposing) {
    e.preventDefault();
    addChild();
  }
});
document.getElementById('addBtn').addEventListener('click', addChild);

btnPin.addEventListener('click', async () => {
  const res = await api.win.setStickyPin(projectId, !pinned);
  pinned = Boolean(res && res.pinned);
  renderPin();
});

btnClose.addEventListener('click', () => {
  api.win.closeSticky(projectId);
});

/* 粒子消散归档动画 */
function playDissolve() {
  if (dissolving) return;
  dissolving = true;
  const rect = shell.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  fxCanvas.width = Math.max(1, Math.round(rect.width * dpr));
  fxCanvas.height = Math.max(1, Math.round(rect.height * dpr));
  const ctx = fxCanvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const colors = ['#4fd18b', '#8fe3b8', '#f0b63f', '#ffffff', '#6fd3a1'];
  const particles = [];
  const count = 46;
  for (let i = 0; i < count; i += 1) {
    const row = (i / count) * rect.height * 0.7 + rect.height * 0.15;
    particles.push({
      x: rect.width * (0.1 + Math.random() * 0.8),
      y: row + (Math.random() - 0.5) * 14,
      vx: (Math.random() - 0.5) * 0.9,
      vy: -0.4 - Math.random() * 1.1,
      r: 1.2 + Math.random() * 2.4,
      color: colors[i % colors.length],
      alpha: 1,
      phase: Math.random() * Math.PI * 2,
    });
  }
  const start = performance.now();
  const duration = 1350;
  setTimeout(() => shell.classList.add('is-dissolving'), 180);

  function frame(now) {
    const t = Math.min(1, (now - start) / duration);
    ctx.clearRect(0, 0, rect.width, rect.height);
    for (const p of particles) {
      p.x += p.vx + Math.sin(p.phase + t * 5) * 0.35;
      p.y += p.vy - t * 0.6;
      p.alpha = Math.max(0, 1 - t * 1.05);
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (1 - t * 0.35), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (t < 1) {
      requestAnimationFrame(frame);
    } else {
      api.win.closeSticky(projectId);
    }
  }
  requestAnimationFrame(frame);
}

/* 右下角拖拽缩放 */
resizeHandle.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  resizeHandle.setPointerCapture(e.pointerId);
  api.win.resizeStart('se');
  const move = () => api.win.resizeMove();
  const up = () => {
    resizeHandle.removeEventListener('pointermove', move);
    resizeHandle.removeEventListener('pointerup', up);
    resizeHandle.removeEventListener('pointercancel', up);
    api.win.resizeEnd();
  };
  resizeHandle.addEventListener('pointermove', move);
  resizeHandle.addEventListener('pointerup', up);
  resizeHandle.addEventListener('pointercancel', up);
});

api.onState((next) => {
  state = next;
  applyTheme(next.settings);
  render();
});

(async () => {
  try {
    const init = await api.init();
    projectId = init.projectId;
    state = init.state;
    applyTheme(state.settings);
    const info = await api.win.stickyInfo(projectId);
    pinned = Boolean(info && info.pinned);
    renderPin();
    const p = project();
    if (!p || p.completed) {
      api.win.closeSticky(projectId);
      return;
    }
    render();
    addInput.focus();
  } catch (err) {
    // 忽略
  }
})();
