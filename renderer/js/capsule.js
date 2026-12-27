import { ICONS, esc, applyTheme } from './util.js';

const api = window.yibu;
const badgeEl = document.getElementById('badge');
const countEl = document.getElementById('count');
const subEl = document.getElementById('sub');
const listEl = document.getElementById('list');
const previewTitleEl = document.getElementById('previewTitle');

badgeEl.innerHTML = ICONS.check;

let state = null;
let expanded = false;

function collectIncomplete(s) {
  const items = [];
  for (const t of s.tasks) {
    if (!t.completed) items.push({ kind: 'task', id: t.id, title: t.title, starred: t.starred, order: t.order, createdAt: t.createdAt });
  }
  for (const p of s.projects) {
    if (!p.completed) {
      items.push({
        kind: 'project',
        id: p.id,
        title: p.title,
        starred: p.starred,
        order: p.order,
        createdAt: p.createdAt,
        done: p.children.filter((c) => c.completed).length,
        total: p.children.length,
      });
    }
  }
  items.sort((a, b) => ((b.starred ? 1 : 0) - (a.starred ? 1 : 0)) || (a.order - b.order) || (a.createdAt - b.createdAt));
  return items;
}

function render() {
  if (!state) return;
  const items = collectIncomplete(state);
  countEl.textContent = String(items.length);
  subEl.textContent = items.length ? `· ${items[0].title}` : '· 全部完成';
  previewTitleEl.textContent = `一步 · 待办 ${items.length}`;
  if (!items.length) {
    listEl.innerHTML = '<div class="capsule-empty">太棒了，当前没有未完成的待办。<br>双击桌面或按快捷键记一条吧。</div>';
    return;
  }
  listEl.innerHTML = items.map((it) => {
    const progress = it.kind === 'project' ? `<span class="cap-progress">${it.done}/${it.total}</span>` : '';
    const star = it.starred ? `<span class="chip" style="height:18px;padding:0 5px">星标</span>` : '';
    return `
      <div class="capsule-item" data-kind="${it.kind}" data-id="${esc(it.id)}">
        <button class="check sm" role="checkbox" aria-checked="false" data-action="toggle" data-kind="${it.kind}" data-id="${esc(it.id)}" title="完成">${ICONS.check}</button>
        <div class="capsule-item-title">${esc(it.title)}</div>
        ${star}${progress}
      </div>`;
  }).join('');
}

function setExpanded(next) {
  if (next === expanded) return;
  expanded = next;
  document.body.classList.toggle('is-expanded', expanded);
  api.capsule.expand(expanded);
}

document.body.addEventListener('mouseenter', () => setExpanded(true));
document.body.addEventListener('mouseleave', () => setExpanded(false));

document.getElementById('pillText').addEventListener('click', () => api.win.restoreMain());
document.getElementById('btnOpen').addEventListener('click', () => api.win.restoreMain());
document.getElementById('btnOpenTop').addEventListener('click', () => api.win.restoreMain());

listEl.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-action="toggle"]');
  if (!btn) return;
  e.stopPropagation();
  const kind = btn.dataset.kind;
  const id = btn.dataset.id;
  if (kind === 'task') await api.dispatch({ type: 'task.toggle', payload: { id, via: 'todo' } });
  else if (kind === 'project') await api.dispatch({ type: 'project.toggle', payload: { id } });
});

api.onState((next) => {
  state = next;
  applyTheme(next.settings);
  render();
});

(async () => {
  try {
    const init = await api.init();
    state = init.state;
    applyTheme(state.settings);
    render();
  } catch (err) {
    // 忽略
  }
})();
