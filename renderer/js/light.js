import { ICONS, esc, applyTheme } from './util.js';

const api = window.yibu;
const card = document.getElementById('card');

function render(payload) {
  if (!payload) {
    card.innerHTML = '';
    return;
  }
  if (payload.type === 'reminder') {
    const title = payload.projectTitle ? `${payload.projectTitle} · ${payload.title}` : payload.title;
    card.innerHTML = `
      <div class="light-head">
        <span class="light-icon">${ICONS.bell}</span>
        <span class="light-kicker">${payload.missed ? '错过的提醒' : '待办提醒'}</span>
        <button class="light-close" data-act="hide" title="知道了">${ICONS.close}</button>
      </div>
      <div class="light-title">${esc(title)}</div>
      <div class="light-sub">${esc(payload.detail || '')}</div>
      <div class="light-actions">
        <button class="btn primary" data-act="complete">完成待办</button>
        <button class="btn" data-act="open">打开一步</button>
      </div>`;
    card.querySelector('[data-act="complete"]').addEventListener('click', () => {
      api.light.action({ type: 'complete-task', ref: payload.ref });
    });
    card.querySelector('[data-act="open"]').addEventListener('click', () => {
      api.light.action({ type: 'open-main' });
    });
    card.querySelector('[data-act="hide"]').addEventListener('click', () => api.light.hide());
    return;
  }
  if (payload.type === 'pomodoro-done') {
    card.innerHTML = `
      <div class="light-head">
        <span class="light-icon pomo">${ICONS.timer}</span>
        <span class="light-kicker">番茄钟到点</span>
        <button class="light-close" data-act="hide" title="关闭">${ICONS.close}</button>
      </div>
      <div class="light-title">${esc(payload.title || '专注时间到')}</div>
      <div class="light-sub">已专注 ${esc(String(payload.durationMin || 25))} 分钟，完成这件事吧</div>
      <div class="light-actions">
        <button class="btn primary" data-act="complete">完成待办</button>
        <button class="btn" data-act="open">打开一步</button>
      </div>`;
    card.querySelector('[data-act="complete"]').addEventListener('click', () => {
      api.light.action({ type: 'complete-pomodoro' });
    });
    card.querySelector('[data-act="open"]').addEventListener('click', () => {
      api.light.action({ type: 'open-main' });
    });
    card.querySelector('[data-act="hide"]').addEventListener('click', () => api.light.hide());
    return;
  }
  if (payload.type === 'quick-reminder') {
    const titles = Array.isArray(payload.titles) ? payload.titles : [];
    card.innerHTML = `
      <div class="light-head">
        <span class="light-icon">${ICONS.bell}</span>
        <span class="light-kicker">待办轻提示</span>
        <button class="light-close" data-act="hide" title="关闭">${ICONS.close}</button>
      </div>
      <div class="light-title">还有 ${esc(String(payload.count || 0))} 项待办未完成</div>
      <div class="light-list">${titles.map((t) => `<div>· ${esc(t)}</div>`).join('')}</div>
      <div class="light-actions">
        <button class="btn primary" data-act="open">打开一步</button>
        <button class="btn ghost" data-act="hide">知道了</button>
      </div>`;
    card.querySelector('[data-act="open"]').addEventListener('click', () => api.light.action({ type: 'open-main' }));
    card.querySelectorAll('[data-act="hide"]').forEach((b) => b.addEventListener('click', () => api.light.hide()));
    return;
  }
  card.innerHTML = '';
}

api.onLightShow(render);
api.onState((state) => applyTheme(state.settings));

(async () => {
  try {
    const init = await api.init();
    applyTheme(init.state.settings);
  } catch (err) {
    // 忽略
  }
  api.light.ready();
})();
