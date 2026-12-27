import { ICONS, esc, applyTheme } from './util.js';

const api = window.yibu;
const timeEl = document.getElementById('time');
const titleEl = document.getElementById('title');
const pillActionsEl = document.getElementById('pillActions');
const panelLabelEl = document.getElementById('panelLabel');
const panelTitleEl = document.getElementById('panelTitle');
const panelTimeEl = document.getElementById('panelTime');
const progressFillEl = document.getElementById('progressFill');
const btnDone = document.getElementById('btnDone');
const btnGiveUp = document.getElementById('btnGiveUp');

document.getElementById('pomoIcon').innerHTML = ICONS.timer;

let state = null;
let expanded = false;
let ticker = null;
let pillMode = '';

function formatMs(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function renderPill(pomo) {
  if (!pomo) return;
  const done = pomo.status === 'done';
  timeEl.textContent = done ? '时间到' : formatMs(pomo.endAt - Date.now());
  titleEl.textContent = pomo.title;
  const mode = done ? 'done' : 'running';
  if (mode !== pillMode) {
    pillMode = mode;
    pillActionsEl.innerHTML = done
      ? `<button class="pomo-mini-btn accent" id="pillDone">完成</button>`
      : '';
    const pillDone = document.getElementById('pillDone');
    if (pillDone) pillDone.addEventListener('click', (e) => { e.stopPropagation(); complete(); });
  }
}

function renderPanel(pomo) {
  panelLabelEl.textContent = pomo.status === 'done' ? '番茄钟到点' : '番茄专注中';
  panelTitleEl.textContent = pomo.title;
  panelTimeEl.textContent = pomo.status === 'done' ? '时间到' : formatMs(pomo.endAt - Date.now());
  const total = Math.max(1, pomo.durationMin * 60000);
  const elapsed = Math.min(total, Math.max(0, Date.now() - pomo.startedAt));
  const pct = pomo.status === 'done' ? 100 : Math.round((elapsed / total) * 100);
  progressFillEl.style.width = `${pct}%`;
  btnDone.textContent = pomo.status === 'done' ? '完成待办' : '完成';
  btnGiveUp.textContent = pomo.status === 'done' ? '关闭' : '放弃';
}

function tick() {
  const pomo = state && state.meta && state.meta.pomodoro;
  if (!pomo) return;
  renderPill(pomo);
  if (expanded) renderPanel(pomo);
}

async function complete() {
  await api.dispatch({ type: 'pomodoro.complete', payload: {} });
}

btnDone.addEventListener('click', (e) => {
  e.stopPropagation();
  complete();
});

btnGiveUp.addEventListener('click', (e) => {
  e.stopPropagation();
  api.dispatch({ type: 'pomodoro.stop', payload: {} });
});

function setExpanded(next) {
  if (next === expanded) return;
  expanded = next;
  document.body.classList.toggle('is-expanded', expanded);
  api.pomodoro.expand(expanded);
  if (expanded && state && state.meta.pomodoro) renderPanel(state.meta.pomodoro);
}

document.body.addEventListener('mouseenter', () => setExpanded(true));
document.body.addEventListener('mouseleave', () => setExpanded(false));

api.onState((next) => {
  state = next;
  applyTheme(next.settings);
  const pomo = next.meta && next.meta.pomodoro;
  pillMode = '';
  if (pomo) {
    renderPill(pomo);
    renderPanel(pomo);
  }
});

api.onPomodoroActivated(() => {
  // 每次重新显示时重置展开状态
  expanded = false;
  document.body.classList.remove('is-expanded');
  pillMode = '';
  tick();
});

(async () => {
  try {
    const init = await api.init();
    state = init.state;
    applyTheme(state.settings);
    if (state.meta.pomodoro) {
      renderPill(state.meta.pomodoro);
      renderPanel(state.meta.pomodoro);
    }
  } catch (err) {
    // 忽略
  }
  ticker = setInterval(tick, 250);
})();

void esc;
