/* 渲染进程公共工具：图标、转义、主题变量、时间文案 */

export const ICONS = {
  check: '<svg viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 6.2 4.9 8.6 9.5 3.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  starOutline: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.9 9.85 5.65 14 6.25 11 9.17 11.71 13.3 8 11.35 4.29 13.3 5 9.17 2 6.25 6.15 5.65 8 1.9Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/></svg>',
  starFilled: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.9 9.85 5.65 14 6.25 11 9.17 11.71 13.3 8 11.35 4.29 13.3 5 9.17 2 6.25 6.15 5.65 8 1.9Z"/></svg>',
  pin: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M9.8 2.2a.75.75 0 0 1 .95.1l2.95 2.95a.75.75 0 0 1-.42 1.27l-2.06.34-2.2 2.2.36 1.94a.75.75 0 0 1-1.26.67L6.06 9.61 3.1 12.57a.65.65 0 1 1-.92-.92l2.96-2.96-2.06-2.06a.75.75 0 0 1 .67-1.26l1.94.36 2.2-2.2.34-2.06a.75.75 0 0 1 .57-.58l1-.29Z"/></svg>',
  gear: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="2.2" stroke="currentColor" stroke-width="1.35"/><path d="M8 1.8v1.3M8 12.9v1.3M1.8 8h1.3M12.9 8h1.3M3.6 3.6l.9.9M11.5 11.5l.9.9M12.4 3.6l-.9.9M4.5 11.5l-.9.9" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>',
  minus: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.5 8.5h9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  close: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4.2 4.2 7.6 7.6m0-7.6-7.6 7.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  folder: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2 4.4c0-.8.6-1.4 1.4-1.4h2.5l1.3 1.5h5.4c.8 0 1.4.6 1.4 1.4v5.7c0 .8-.6 1.4-1.4 1.4H3.4c-.8 0-1.4-.6-1.4-1.4V4.4Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M8 6.8v3.4M6.3 8.5h3.4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
  search: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="7.2" cy="7.2" r="4.3" stroke="currentColor" stroke-width="1.4"/><path d="m10.5 10.5 3 3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  chart: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 13.5h11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><rect x="3.5" y="8" width="2.2" height="3.8" rx=".6" fill="currentColor"/><rect x="7" y="4.5" width="2.2" height="7.3" rx=".6" fill="currentColor"/><rect x="10.4" y="6.4" width="2.2" height="5.4" rx=".6" fill="currentColor"/></svg>',
  plus: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 3.2v9.6M3.2 8h9.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  repeat: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 6.2a4 4 0 0 1 4-2.7h4.5M11.5 3.5 13.5 5l-2 1.5M13 9.8a4 4 0 0 1-4 2.7H4.5M4.5 12.5 2.5 11l2-1.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  clock: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="5.4" stroke="currentColor" stroke-width="1.3"/><path d="M8 4.9V8l2.1 1.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  note: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 2.5h6l2.5 2.5v7.5c0 .6-.4 1-1 1H4c-.6 0-1-.4-1-1V3.5c0-.6.4-1 1-1Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/><path d="M5.5 6.6h4.5M5.5 9h4.5M5.5 11.2h3" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>',
  link: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6.6 9.4a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-1 1M9.4 6.6a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l1-1" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/></svg>',
  dots: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.25"/><circle cx="8" cy="8" r="1.25"/><circle cx="12.5" cy="8" r="1.25"/></svg>',
  chevronDown: '<svg viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3.5 5.25 7 8.75l3.5-3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  trash: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 4.5h10M6.2 4.5V3.2c0-.4.3-.7.7-.7h2.2c.4 0 .7.3.7.7v1.3M4.4 4.5l.5 8.1c0 .5.4.9.9.9h4.4c.5 0 .9-.4.9-.9l.5-8.1M6.6 7v4M9.4 7v4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  timer: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="9" r="4.6" stroke="currentColor" stroke-width="1.4"/><path d="M8 9V6.4M8 2.2v1.2M4.2 3.4l.8.8M11.8 3.4l-.8.8M2.6 8.6h1.2M12.2 8.6h1.2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/></svg>',
  bell: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 7a4 4 0 0 1 8 0c0 2.4.7 3.4 1.3 4H2.7C3.3 10.4 4 9.4 4 7Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M6.4 13a1.8 1.8 0 0 0 3.2 0" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  lock: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="3.4" y="7" width="9.2" height="6.6" rx="1.6" stroke="currentColor" stroke-width="1.3"/><path d="M5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  calendar: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="10" rx="1.8" stroke="currentColor" stroke-width="1.3"/><path d="M2.5 6.5h11M5.5 2v2.6M10.5 2v2.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  info: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="5.6" stroke="currentColor" stroke-width="1.3"/><path d="M8 7.2v3.6M8 5.1v.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  restore: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.2 8a4.8 4.8 0 1 0 1.5-3.5M3.2 3.2v2.4h2.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  rocket: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M9.4 2.4c1.8-.5 3.3-.4 3.9-.1.3.6.4 2.1-.1 3.9-.8 2.7-3.5 4.7-6.4 5.3l-1.9-1.9c.6-2.9 2.6-5.6 4.5-7.2Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/><path d="M5.4 9.6 2.6 10l1.2-2.3M6.4 10.6l-.4 2.8 2.3-1.2M8 6.6l1.4 1.4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  sun: '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="2.6" stroke="currentColor" stroke-width="1.3"/><path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
};

export function esc(value) {
  return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

let themeFrame = 0;
export function applyTheme(settings) {
  const s = settings || {};
  const root = document.documentElement;
  root.dataset.theme = ['dark', 'light', 'paper'].includes(s.theme) ? s.theme : 'dark';
  root.style.setProperty('--fs', `${clamp(s.fontSize, 12, 20, 14)}px`);
  root.style.setProperty('--radius', `${clamp(s.cornerRadius, 8, 48, 16)}px`);
  const opacity = clamp(s.opacity, 10, 100, 40);
  const alpha = 0.26 + (opacity / 100) * 0.62;
  root.style.setProperty('--alpha', String(Math.round(alpha * 1000) / 1000));
  root.style.setProperty('--blur', `${Math.round(clamp(s.blur, 0, 100, 80) * 0.32)}px`);
  const spacing = s.spacing === 'compact' ? { gap: '3px', py: '5px' } : s.spacing === 'loose' ? { gap: '10px', py: '10px' } : { gap: '6px', py: '7px' };
  root.style.setProperty('--row-gap', spacing.gap);
  root.style.setProperty('--row-py', spacing.py);
  void themeFrame;
}

function clamp(n, min, max, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

export function formatClock(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function dayStart(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function dayDiff(ts, now) {
  return Math.round((dayStart(ts) - dayStart(now)) / 86400000);
}

export function dayLabel(ts, now) {
  const nowVal = now || Date.now();
  const diff = dayDiff(ts, nowVal);
  const d = new Date(ts);
  const n = new Date(nowVal);
  if (diff === 0) return `今天 ${formatClock(ts)}`;
  if (diff === 1) return `明天 ${formatClock(ts)}`;
  if (diff === 2) return `后天 ${formatClock(ts)}`;
  if (diff === -1) return `昨天 ${formatClock(ts)}`;
  if (d.getFullYear() === n.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日 ${formatClock(ts)}`;
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${formatClock(ts)}`;
}

export function doneDayLabel(ts, now) {
  const diff = dayDiff(ts, now || Date.now());
  const d = new Date(ts);
  if (diff === 0) return '今天';
  if (diff === -1) return '昨天';
  if (diff === -2) return '前天';
  const wd = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
  const y = d.getFullYear() !== new Date().getFullYear() ? `${d.getFullYear()}年` : '';
  return `${y}${d.getMonth() + 1}月${d.getDate()}日 周${wd}`;
}

/** 从标题和备注中提取网页链接与本地路径 */
export function extractLinks(text) {
  const out = [];
  const src = String(text || '');
  const urlRe = /https?:\/\/[^\s，。；;、）)】\]>"'<>]+/g;
  let m;
  while ((m = urlRe.exec(src)) !== null) {
    const url = m[0].replace(/[.,;，。；]+$/, '');
    if (!out.some((x) => x.value === url)) out.push({ kind: 'url', value: url, label: url.replace(/^https?:\/\//, '') });
  }
  const pathRe = /(?:[A-Za-z]:\\[^\s，。；;、）)】\]<>"|?*]+|\/(?:Users|home|opt|var|tmp)\/[^\s，。；;、）)】\]<>"']+)/g;
  while ((m = pathRe.exec(src)) !== null) {
    const p = m[0].replace(/[.,;，。；]+$/, '');
    if (!out.some((x) => x.value === p)) out.push({ kind: 'path', value: p, label: p.split(/[\\/]/).pop() || p });
  }
  return out.slice(0, 4);
}

export function debounce(fn, wait) {
  let timer = null;
  return function debounced(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
}

/** 将键盘事件转换为 Electron Accelerator 字符串 */
export function keyEventToAccelerator(e) {
  const key = e.key;
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) return null;
  const parts = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Command');
  let main = '';
  if (key === ' ') main = 'Space';
  else if (key === 'Enter') main = 'Enter';
  else if (key === 'Escape') main = 'Esc';
  else if (key === 'Backspace') main = 'Backspace';
  else if (key === 'Tab') main = 'Tab';
  else if (/^F\d{1,2}$/.test(key)) main = key;
  else if (/^[a-zA-Z]$/.test(key)) main = key.toUpperCase();
  else if (/^[0-9]$/.test(key)) main = key;
  else if (key === '`' || key === '-' || key === '=' || key === '[' || key === ']' || key === '\\' || key === ';' || key === "'" || key === ',' || key === '.' || key === '/') main = key;
  else if (key.startsWith('Arrow')) main = key.replace('Arrow', '');
  else return null;
  if (!parts.length) return null;
  parts.push(main);
  return parts.join('+');
}
