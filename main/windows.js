'use strict';

/*
 * 窗口管理：主窗口、快捷记录窗、悬浮胶囊、番茄钟胶囊、项目悬浮便签、轻提示浮窗。
 * 负责无边框透明窗口的创建、位置记忆、置顶/固定桌面/锁定、胶囊展开收起与自定义 8 方向缩放。
 */
const path = require('path');
const fs = require('fs');
const { BrowserWindow, screen } = require('electron');

const APP_URL = 'app://sui/renderer/';
const CAPSULE_W = 252;
const CAPSULE_H = 40;
const CAPSULE_EXPANDED_H = 372;
const POMO_W = 256;
const POMO_H = 48;
const POMO_EXPANDED_H = 178;
const QUICK_W = 560;
const QUICK_H = 250;

function intersectsEnough(b, wa) {
  const ix = Math.max(0, Math.min(b.x + b.width, wa.x + wa.width) - Math.max(b.x, wa.x));
  const iy = Math.max(0, Math.min(b.y + b.height, wa.y + wa.height) - Math.max(b.y, wa.y));
  return ix >= 60 && iy >= 30;
}

class WindowManager {
  constructor({ app, core, preloadPath, iconPath, dataDir }) {
    this.app = app;
    this.core = core;
    this.preloadPath = preloadPath;
    this.iconPath = iconPath;
    this.wsPath = path.join(dataDir, 'window-state.json');
    this.windowState = this._loadWindowState();

    this.mainWindow = null;
    this.quickWindow = null;
    this.capsuleWindow = null;
    this.pomodoroWindow = null;
    this.lightWindow = null;
    this.stickyWindows = new Map(); // projectId -> BrowserWindow
    this.wcKinds = new Map(); // webContents.id -> { kind, projectId, win }
    this.quitting = false;

    this.capsuleExpanded = false;
    this.capsuleCollapsed = null;
    this.pomodoroExpanded = false;
    this.pomodoroCollapsed = null;
    this.quickKeepOpen = false;
    this.quickExpanded = false;
    this.quickBaseBounds = null;

    this.lightReady = false;
    this.lightPending = null;
    this._lightTimer = null;

    this._resize = null;
    this._saveTimer = null;
    this._pinInfoKey = '';
  }

  _loadWindowState() {
    const empty = { main: null, capsule: null, pomodoro: null, sticky: {}, quick: null };
    try {
      const raw = JSON.parse(fs.readFileSync(this.wsPath, 'utf8'));
      if (!raw || typeof raw !== 'object') return empty;
      return {
        main: raw.main && typeof raw.main === 'object' ? raw.main : null,
        capsule: raw.capsule && typeof raw.capsule === 'object' ? raw.capsule : null,
        pomodoro: raw.pomodoro && typeof raw.pomodoro === 'object' ? raw.pomodoro : null,
        sticky: raw.sticky && typeof raw.sticky === 'object' ? raw.sticky : {},
        quick: raw.quick && typeof raw.quick === 'object' ? raw.quick : null,
      };
    } catch (err) {
      return empty;
    }
  }

  _scheduleSave() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.saveWindowStateNow(), 250);
  }

  saveWindowStateNow() {
    clearTimeout(this._saveTimer);
    try {
      fs.mkdirSync(path.dirname(this.wsPath), { recursive: true });
      fs.writeFileSync(this.wsPath, JSON.stringify(this.windowState, null, 2), 'utf8');
    } catch (err) {
      // 窗口状态保存失败不影响主流程
    }
  }

  _webPreferences(extra) {
    return Object.assign(
      {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        backgroundThrottling: false,
      },
      extra || {}
    );
  }

  _registerWin(win, kind, projectId) {
    this.wcKinds.set(win.webContents.id, { kind, projectId: projectId || null, win });
    win.on('closed', () => {
      this.wcKinds.delete(win.webContents.id);
    });
  }

  kindOf(webContents) {
    return this.wcKinds.get(webContents.id) || null;
  }

  _primaryWorkArea() {
    return screen.getPrimaryDisplay().workArea;
  }

  _fitBounds(b, defaults, minW, minH) {
    const width = Math.max(minW || 200, Math.round(Number(b && b.width) || defaults.width));
    const height = Math.max(minH || 120, Math.round(Number(b && b.height) || defaults.height));
    let x = b && Number.isFinite(b.x) ? Math.round(b.x) : defaults.x;
    let y = b && Number.isFinite(b.y) ? Math.round(b.y) : defaults.y;
    const displays = screen.getAllDisplays();
    const ok = displays.some((d) => intersectsEnough({ x, y, width, height }, d.workArea));
    if (!ok) {
      x = defaults.x;
      y = defaults.y;
    }
    return { x, y, width, height };
  }

  /* ---------------- 主窗口 ---------------- */

  createMain() {
    const wa = this._primaryWorkArea();
    const defaults = {
      width: 420,
      height: 660,
      x: Math.round(wa.x + (wa.width - 420) / 2),
      y: Math.round(wa.y + (wa.height - 660) / 2),
    };
    const bounds = this._fitBounds(this.windowState.main, defaults, 330, 440);
    const win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      minWidth: 330,
      minHeight: 440,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: true,
      maximizable: false,
      fullscreenable: false,
      show: false,
      title: '一步-极简待办',
      icon: this.iconPath,
      webPreferences: this._webPreferences(),
    });
    this.mainWindow = win;
    this._registerWin(win, 'main');
    win.loadURL(`${APP_URL}index.html`);
    win.once('ready-to-show', () => {
      this.applyPinMode(true);
      if (!win.isVisible()) win.show();
    });
    win.on('move', () => this._saveMainBounds());
    win.on('resize', () => this._saveMainBounds());
    win.on('close', (event) => {
      if (this.quitting) return;
      const settings = this.core.getState().settings;
      if (settings.closeToTray) {
        event.preventDefault();
        win.hide();
        this.hideQuick();
        this._dismissCapsule();
      } else {
        this.quitting = true;
        this.app.quit();
      }
    });
    win.on('closed', () => {
      this.mainWindow = null;
    });
    return win;
  }

  _saveMainBounds() {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
    const b = this.mainWindow.getBounds();
    this.windowState.main = { x: b.x, y: b.y, width: b.width, height: b.height };
    this._scheduleSave();
  }

  showMain() {
    this._dismissCapsule();
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
    if (this.mainWindow.isMinimized()) this.mainWindow.restore();
    this.mainWindow.show();
    this.mainWindow.focus();
  }

  /** 收起并销毁悬浮胶囊，释放其渲染进程 */
  _dismissCapsule() {
    if (this.capsuleWindow && !this.capsuleWindow.isDestroyed()) {
      this.capsuleExpanded = false;
      this.capsuleWindow.destroy();
    }
    this.capsuleWindow = null;
  }

  /** 窗口仍在加载时等待加载完成再显示，避免空白闪烁 */
  _showInactiveWhenReady(win) {
    if (win.isDestroyed()) return;
    if (win.webContents.isLoading()) {
      win.webContents.once('did-finish-load', () => {
        if (!win.isDestroyed()) win.showInactive();
      });
    } else {
      win.showInactive();
    }
  }

  minimizeMain() {
    const settings = this.core.getState().settings;
    if (settings.minimizeAction === 'capsule') {
      this.enterCapsule();
    } else if (this.mainWindow) {
      this.mainWindow.hide();
    }
  }

  cyclePinMode() {
    const cur = this.core.getState().settings.pinMode;
    const next = cur === 'normal' ? 'top' : cur === 'top' ? 'desktop' : 'normal';
    this.core.dispatch({ type: 'settings.update', payload: { patch: { pinMode: next } } });
    this.applyPinMode(true);
    return this.getMainWindowInfo();
  }

  setPinMode(mode) {
    if (!['normal', 'top', 'desktop'].includes(mode)) return this.getMainWindowInfo();
    this.core.dispatch({ type: 'settings.update', payload: { patch: { pinMode: mode } } });
    this.applyPinMode(true);
    return this.getMainWindowInfo();
  }

  setPositionLock(locked) {
    this.core.dispatch({ type: 'settings.update', payload: { patch: { positionLocked: Boolean(locked) } } });
    this.applyPinMode(true);
    return this.getMainWindowInfo();
  }

  getMainWindowInfo() {
    const s = this.core.getState().settings;
    return {
      pinMode: s.pinMode,
      positionLocked: s.positionLocked,
      locked: s.positionLocked || s.pinMode === 'desktop',
      alwaysOnTop: this.mainWindow ? this.mainWindow.isAlwaysOnTop() : false,
    };
  }

  applyPinMode(force) {
    const win = this.mainWindow;
    if (!win || win.isDestroyed()) return;
    const s = this.core.getState().settings;
    const top = s.pinMode === 'top' || s.pinMode === 'desktop';
    const locked = Boolean(s.positionLocked) || s.pinMode === 'desktop';
    if (win.isAlwaysOnTop() !== top) win.setAlwaysOnTop(top);
    try {
      win.setMovable(!locked);
      win.setResizable(!locked);
    } catch (err) {
      // 部分平台不支持动态切换可移动/可缩放
    }
    const info = this.getMainWindowInfo();
    const key = JSON.stringify(info);
    if (force || key !== this._pinInfoKey) {
      this._pinInfoKey = key;
      this.sendTo(win, 'win-info', info);
    }
  }

  /* ---------------- 快捷记录窗 ---------------- */

  createQuick() {
    const win = new BrowserWindow({
      width: QUICK_W,
      height: QUICK_H,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      title: '一步 · 快捷记录',
      icon: this.iconPath,
      webPreferences: this._webPreferences(),
    });
    this.quickWindow = win;
    this._registerWin(win, 'quick');
    win.loadURL(`${APP_URL}quick.html`);
    win.on('blur', () => {
      if (!this.quickKeepOpen) this.hideQuick();
    });
    win.on('closed', () => {
      this.quickWindow = null;
    });
    return win;
  }

  showQuick() {
    const settings = this.core.getState().settings;
    if (!settings.quickCaptureEnabled) return false;
    if (!this.quickWindow || this.quickWindow.isDestroyed()) this.createQuick();
    const win = this.quickWindow;
    if (this.quickExpanded) {
      this.quickExpanded = false;
      const b = win.getBounds();
      win.setBounds({ x: b.x, y: b.y, width: QUICK_W, height: QUICK_H });
    }
    this._positionQuick();
    this.quickKeepOpen = false;
    // 全局热键呼出要求"零等待聚焦"：窗口未加载完时等加载完成再显示，
    // 并把 quick:shown 事件延后发送，保证渲染进程一定收到并重置输入框
    const reveal = () => {
      if (win.isDestroyed()) return;
      win.show();
      win.focus();
      win.webContents.send('quick:shown');
    };
    if (win.webContents.isLoading()) {
      win.webContents.once('did-finish-load', reveal);
    } else {
      reveal();
    }
    return true;
  }

  toggleQuick() {
    if (this.quickWindow && this.quickWindow.isVisible()) this.hideQuick();
    else this.showQuick();
  }

  _positionQuick() {
    const win = this.quickWindow;
    if (!win || win.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    const wa = display.workArea;
    const b = win.getBounds();
    const width = b.width || QUICK_W;
    const height = b.height || QUICK_H;
    win.setBounds({
      x: Math.round(wa.x + (wa.width - width) / 2),
      y: Math.round(wa.y + Math.max(30, Math.min(wa.height - height - 20, wa.height * 0.24))),
      width,
      height,
    });
  }

  hideQuick() {
    this.quickKeepOpen = false;
    if (this.quickWindow && !this.quickWindow.isDestroyed()) {
      this.quickWindow.destroy();
    }
    this.quickWindow = null;
    this.quickExpanded = false;
  }

  setQuickKeepOpen(v) {
    this.quickKeepOpen = Boolean(v);
  }

  setQuickExpanded(expanded) {
    const win = this.quickWindow;
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    if (expanded === this.quickExpanded) return;
    const b = win.getBounds();
    const wa = screen.getDisplayMatching(b).workArea;
    if (expanded) {
      this.quickBaseBounds = { x: b.x, y: b.y, width: QUICK_W, height: QUICK_H };
      this.quickExpanded = true;
      const h = Math.min(480, wa.height - 20);
      let y = b.y;
      if (y + h > wa.y + wa.height) y = Math.max(wa.y, wa.y + wa.height - h);
      win.setBounds({ x: b.x, y, width: QUICK_W, height: h });
    } else {
      this.quickExpanded = false;
      const base = this.quickBaseBounds || { x: b.x, y: b.y, width: QUICK_W, height: QUICK_H };
      let y = base.y;
      if (y + QUICK_H > wa.y + wa.height) y = Math.max(wa.y, wa.y + wa.height - QUICK_H);
      win.setBounds({ x: b.x, y, width: QUICK_W, height: QUICK_H });
    }
  }

  /* ---------------- 悬浮胶囊 ---------------- */

  createCapsule() {
    const wa = this._primaryWorkArea();
    const defaults = { x: Math.round(wa.x + wa.width - CAPSULE_W - 18), y: Math.round(wa.y + wa.height * 0.26), width: CAPSULE_W, height: CAPSULE_H };
    const bounds = this._fitBounds(this.windowState.capsule, defaults, CAPSULE_W, CAPSULE_H);
    const win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: CAPSULE_W,
      height: CAPSULE_H,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      focusable: true,
      title: '一步 · 悬浮胶囊',
      icon: this.iconPath,
      webPreferences: this._webPreferences(),
    });
    this.capsuleWindow = win;
    this._registerWin(win, 'capsule');
    win.loadURL(`${APP_URL}capsule.html`);
    win.on('move', () => {
      if (!this.capsuleExpanded && win.isVisible()) {
        const [x, y] = win.getPosition();
        this.windowState.capsule = { x, y };
        this._scheduleSave();
      }
    });
    win.on('closed', () => {
      this.capsuleWindow = null;
    });
    return win;
  }

  enterCapsule() {
    if (!this.capsuleWindow || this.capsuleWindow.isDestroyed()) this.createCapsule();
    const win = this.capsuleWindow;
    if (this.mainWindow) this.mainWindow.hide();
    this.hideQuick();
    // 校验胶囊位置仍可见
    const wa = this._primaryWorkArea();
    const defaults = { x: Math.round(wa.x + wa.width - CAPSULE_W - 18), y: Math.round(wa.y + wa.height * 0.26), width: CAPSULE_W, height: CAPSULE_H };
    const bounds = this._fitBounds(this.windowState.capsule, defaults, CAPSULE_W, CAPSULE_H);
    this.capsuleExpanded = false;
    win.setBounds({ x: bounds.x, y: bounds.y, width: CAPSULE_W, height: CAPSULE_H });
    this._showInactiveWhenReady(win);
  }

  restoreFromCapsule() {
    this._dismissCapsule();
    this.showMain();
  }

  setCapsuleExpanded(expanded) {
    const win = this.capsuleWindow;
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    const b = win.getBounds();
    const wa = screen.getDisplayMatching(b).workArea;
    if (expanded) {
      if (this.capsuleExpanded) return;
      this.capsuleCollapsed = { x: b.x, y: b.y };
      this.capsuleExpanded = true;
      let y = b.y;
      if (y + CAPSULE_EXPANDED_H > wa.y + wa.height) y = Math.max(wa.y, wa.y + wa.height - CAPSULE_EXPANDED_H);
      win.setBounds({ x: b.x, y, width: CAPSULE_W, height: CAPSULE_EXPANDED_H });
    } else {
      if (!this.capsuleExpanded) return;
      this.capsuleExpanded = false;
      const cy = this.capsuleCollapsed ? this.capsuleCollapsed.y : b.y;
      let y = Math.min(cy, wa.y + wa.height - CAPSULE_H);
      win.setBounds({ x: b.x, y, width: CAPSULE_W, height: CAPSULE_H });
      this.windowState.capsule = { x: b.x, y };
      this._scheduleSave();
    }
  }

  /* ---------------- 番茄钟胶囊 ---------------- */

  createPomodoro() {
    const wa = this._primaryWorkArea();
    const defaults = { x: Math.round(wa.x + wa.width - POMO_W - 20), y: Math.round(wa.y + wa.height - POMO_H - 24), width: POMO_W, height: POMO_H };
    const bounds = this._fitBounds(this.windowState.pomodoro, defaults, POMO_W, POMO_H);
    const win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: POMO_W,
      height: POMO_H,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      title: '一步 · 番茄钟',
      icon: this.iconPath,
      webPreferences: this._webPreferences(),
    });
    this.pomodoroWindow = win;
    this._registerWin(win, 'pomodoro');
    win.loadURL(`${APP_URL}pomodoro.html`);
    win.on('move', () => {
      if (!this.pomodoroExpanded && win.isVisible()) {
        const [x, y] = win.getPosition();
        this.windowState.pomodoro = { x, y };
        this._scheduleSave();
      }
    });
    win.on('closed', () => {
      this.pomodoroWindow = null;
    });
    return win;
  }

  showPomodoro() {
    if (!this.pomodoroWindow || this.pomodoroWindow.isDestroyed()) this.createPomodoro();
    const win = this.pomodoroWindow;
    if (win.isVisible()) return;
    const wa = this._primaryWorkArea();
    const defaults = { x: Math.round(wa.x + wa.width - POMO_W - 20), y: Math.round(wa.y + wa.height - POMO_H - 24), width: POMO_W, height: POMO_H };
    const bounds = this._fitBounds(this.windowState.pomodoro, defaults, POMO_W, POMO_H);
    this.pomodoroExpanded = false;
    win.setBounds({ x: bounds.x, y: bounds.y, width: POMO_W, height: POMO_H });
    this._showInactiveWhenReady(win);
    win.webContents.send('pomodoro:activated');
  }

  hidePomodoro() {
    if (this.pomodoroWindow && !this.pomodoroWindow.isDestroyed()) {
      this.pomodoroWindow.destroy();
    }
    this.pomodoroWindow = null;
    this.pomodoroExpanded = false;
  }

  setPomodoroExpanded(expanded) {
    const win = this.pomodoroWindow;
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    const b = win.getBounds();
    const wa = screen.getDisplayMatching(b).workArea;
    if (expanded) {
      if (this.pomodoroExpanded) return;
      this.pomodoroCollapsed = { x: b.x, y: b.y };
      this.pomodoroExpanded = true;
      let y = b.y;
      if (y + POMO_EXPANDED_H > wa.y + wa.height) y = Math.max(wa.y, wa.y + wa.height - POMO_EXPANDED_H);
      win.setBounds({ x: b.x, y, width: POMO_W, height: POMO_EXPANDED_H });
    } else {
      if (!this.pomodoroExpanded) return;
      this.pomodoroExpanded = false;
      const cy = this.pomodoroCollapsed ? this.pomodoroCollapsed.y : b.y;
      win.setBounds({ x: b.x, y: Math.min(cy, wa.y + wa.height - POMO_H), width: POMO_W, height: POMO_H });
      this.windowState.pomodoro = { x: b.x, y: this.pomodoroCollapsed ? this.pomodoroCollapsed.y : b.y };
      this._scheduleSave();
    }
  }

  /* ---------------- 项目悬浮便签 ---------------- */

  _stickyEntry(projectId) {
    if (!this.windowState.sticky[projectId] || typeof this.windowState.sticky[projectId] !== 'object') {
      this.windowState.sticky[projectId] = { open: false, pinned: false, bounds: null };
    }
    return this.windowState.sticky[projectId];
  }

  openSticky(projectId) {
    const project = this.core.getState().projects.find((p) => p.id === projectId);
    if (!project) return { ok: false, error: '项目不存在' };
    if (project.completed) return { ok: false, error: '已完成的项目无需悬浮到桌面' };
    const entry = this._stickyEntry(projectId);
    entry.open = true;
    const existing = this.stickyWindows.get(projectId);
    if (existing && !existing.isDestroyed()) {
      existing.show();
      existing.focus();
      this._saveEntryBounds(projectId);
      return { ok: true };
    }
    const wa = this._primaryWorkArea();
    const count = this.stickyWindows.size;
    const defaults = {
      width: 340,
      height: 300,
      x: Math.round(wa.x + wa.width - 360 - count * 26),
      y: Math.round(wa.y + 90 + count * 26),
    };
    const bounds = this._fitBounds(entry.bounds, defaults, 260, 200);
    const win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      minWidth: 260,
      minHeight: 200,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: Boolean(entry.pinned),
      show: false,
      title: `一步 · ${project.title}`,
      icon: this.iconPath,
      webPreferences: this._webPreferences(),
    });
    this.stickyWindows.set(projectId, win);
    this._registerWin(win, 'sticky', projectId);
    win.loadURL(`${APP_URL}sticky.html?id=${encodeURIComponent(projectId)}`);
    win.once('ready-to-show', () => {
      win.show();
    });
    win.on('move', () => this._saveEntryBounds(projectId));
    win.on('resize', () => this._saveEntryBounds(projectId));
    win.on('closed', () => {
      this.stickyWindows.delete(projectId);
      const e = this._stickyEntry(projectId);
      e.open = false;
      this._scheduleSave();
    });
    this.loadedProject = projectId;
    this.saveWindowStateNow();
    return { ok: true };
  }

  _saveEntryBounds(projectId) {
    const win = this.stickyWindows.get(projectId);
    if (!win || win.isDestroyed()) return;
    const entry = this._stickyEntry(projectId);
    const b = win.getBounds();
    entry.bounds = { x: b.x, y: b.y, width: b.width, height: b.height };
    this._scheduleSave();
  }

  closeSticky(projectId, hideOnly) {
    const win = this.stickyWindows.get(projectId);
    if (win && !win.isDestroyed()) {
      if (hideOnly) win.hide();
      else win.destroy();
    }
    const entry = this._stickyEntry(projectId);
    entry.open = false;
    this._scheduleSave();
  }

  setStickyPin(projectId, pinned) {
    const entry = this._stickyEntry(projectId);
    entry.pinned = Boolean(pinned);
    const win = this.stickyWindows.get(projectId);
    if (win && !win.isDestroyed()) win.setAlwaysOnTop(Boolean(pinned));
    this._scheduleSave();
    return { pinned: entry.pinned };
  }

  getStickyInfo(projectId) {
    const entry = this._stickyEntry(projectId);
    return { pinned: Boolean(entry.pinned) };
  }

  restoreStickies() {
    const state = this.core.getState();
    for (const [projectId, entry] of Object.entries(this.windowState.sticky || {})) {
      if (!entry || !entry.open) continue;
      const project = state.projects.find((p) => p.id === projectId);
      if (project && !project.completed) this.openSticky(projectId);
      else entry.open = false;
    }
  }

  /* ---------------- 无焦点轻提示窗 ---------------- */

  createLight() {
    this.lightReady = false;
    const wa = this._primaryWorkArea();
    const win = new BrowserWindow({
      x: Math.round(wa.x + wa.width - 380),
      y: Math.round(wa.y + wa.height - 190),
      width: 360,
      height: 150,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: false,
      show: false,
      title: '一步 · 轻提示',
      icon: this.iconPath,
      webPreferences: this._webPreferences(),
    });
    this.lightWindow = win;
    this._registerWin(win, 'light');
    win.loadURL(`${APP_URL}light.html`);
    win.on('closed', () => {
      this.lightWindow = null;
      this.lightReady = false;
    });
    return win;
  }

  showLight(payload) {
    if (!this.lightWindow || this.lightWindow.isDestroyed()) this.createLight();
    const win = this.lightWindow;
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    win.setBounds({ x: Math.round(wa.x + wa.width - 380), y: Math.round(wa.y + wa.height - 190), width: 360, height: 150 });
    this.lightPending = payload;
    if (this.lightReady) this._flushLight();
    clearTimeout(this._lightTimer);
    this._lightTimer = setTimeout(() => this.hideLight(), (payload && payload.duration) || 10000);
  }

  _flushLight() {
    if (!this.lightPending || !this.lightWindow || this.lightWindow.isDestroyed()) return;
    const win = this.lightWindow;
    win.webContents.send('light:show', this.lightPending);
    if (!win.isVisible()) win.showInactive();
  }

  onLightReady() {
    this.lightReady = true;
    this._flushLight();
  }

  hideLight() {
    clearTimeout(this._lightTimer);
    if (this.lightWindow && !this.lightWindow.isDestroyed()) {
      this.lightWindow.destroy();
    }
    this.lightWindow = null;
    this.lightReady = false;
    this.lightPending = null;
  }

  /* ---------------- 自定义缩放（主窗口 / 便签） ---------------- */

  beginResize(webContents, edge) {
    const win = BrowserWindow.fromWebContents(webContents);
    if (!win || win.isDestroyed()) return;
    if (!['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].includes(edge)) return;
    const kind = this.kindOf(webContents);
    if (!kind) return;
    if (kind.kind === 'main') {
      const s = this.core.getState().settings;
      if (s.positionLocked || s.pinMode === 'desktop') return;
      this._resize = { win, edge, startCursor: screen.getCursorScreenPoint(), startBounds: win.getBounds(), minW: 330, minH: 440, projectId: null };
    } else if (kind.kind === 'sticky') {
      this._resize = { win, edge, startCursor: screen.getCursorScreenPoint(), startBounds: win.getBounds(), minW: 260, minH: 200, projectId: kind.projectId };
    } else {
      return;
    }
    // 主进程按屏幕光标位置轮询更新边界，即使指针移出窗口也能顺滑缩放
    clearInterval(this._resizeTimer);
    this._resizeTimer = setInterval(() => this.updateResize(null), 16);
  }

  updateResize(webContents) {
    const r = this._resize;
    if (!r || !r.win || r.win.isDestroyed()) return;
    if (webContents) {
      const kind = this.kindOf(webContents);
      if (!kind || kind.win !== r.win) return;
    }
    const c = screen.getCursorScreenPoint();
    const dx = c.x - r.startCursor.x;
    const dy = c.y - r.startCursor.y;
    const sb = r.startBounds;
    let { x, y, width, height } = sb;
    if (r.edge.includes('e')) width = Math.max(r.minW, sb.width + dx);
    if (r.edge.includes('s')) height = Math.max(r.minH, sb.height + dy);
    if (r.edge.includes('w')) {
      width = Math.max(r.minW, sb.width - dx);
      x = sb.x + (sb.width - width);
    }
    if (r.edge.includes('n')) {
      height = Math.max(r.minH, sb.height - dy);
      y = sb.y + (sb.height - height);
    }
    r.win.setBounds({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) });
  }

  endResize() {
    clearInterval(this._resizeTimer);
    this._resizeTimer = null;
    const r = this._resize;
    if (!r) return;
    if (r.projectId) this._saveEntryBounds(r.projectId);
    else if (r.win === this.mainWindow) this._saveMainBounds();
    this._resize = null;
  }

  /* ---------------- 广播与状态同步 ---------------- */

  _allDataWindows() {
    const list = [];
    if (this.mainWindow && !this.mainWindow.isDestroyed()) list.push(this.mainWindow);
    if (this.quickWindow && !this.quickWindow.isDestroyed()) list.push(this.quickWindow);
    if (this.capsuleWindow && !this.capsuleWindow.isDestroyed()) list.push(this.capsuleWindow);
    if (this.pomodoroWindow && !this.pomodoroWindow.isDestroyed()) list.push(this.pomodoroWindow);
    for (const w of this.stickyWindows.values()) if (w && !w.isDestroyed()) list.push(w);
    return list;
  }

  sendTo(win, channel, payload) {
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }

  sendToMain(channel, payload) {
    this.sendTo(this.mainWindow, channel, payload);
  }

  broadcast(channel, payload) {
    for (const w of this._allDataWindows()) this.sendTo(w, channel, payload);
  }

  broadcastState(state) {
    this.broadcast('state', state);
  }

  onStateChanged(state) {
    this.broadcastState(state);
    this.applyPinMode(false);

    const pomo = state.meta && state.meta.pomodoro;
    if (pomo) this.showPomodoro();
    else this.hidePomodoro();

    for (const [projectId, win] of Array.from(this.stickyWindows.entries())) {
      if (!win || win.isDestroyed()) {
        this.stickyWindows.delete(projectId);
        continue;
      }
      const project = state.projects.find((p) => p.id === projectId);
      if (!project) {
        this.closeSticky(projectId);
        continue;
      }
      const entry = this._stickyEntry(projectId);
      if (win.isAlwaysOnTop() !== Boolean(entry.pinned)) win.setAlwaysOnTop(Boolean(entry.pinned));
    }
  }

  refitAll() {
    const wa = this._primaryWorkArea();
    const windowsToFit = [
      [this.capsuleWindow, { width: CAPSULE_W, height: CAPSULE_H, x: wa.x + wa.width - CAPSULE_W - 18, y: wa.y + wa.height * 0.26 }],
      [this.pomodoroWindow, { width: POMO_W, height: POMO_H, x: wa.x + wa.width - POMO_W - 20, y: wa.y + wa.height - POMO_H - 24 }],
    ];
    for (const [win, defaults] of windowsToFit) {
      if (!win || win.isDestroyed() || !win.isVisible()) continue;
      const b = win.getBounds();
      const ok = screen.getAllDisplays().some((d) => intersectsEnough(b, d.workArea));
      if (!ok) {
        win.setPosition(Math.round(defaults.x), Math.round(defaults.y));
      }
    }
    for (const [projectId, win] of this.stickyWindows) {
      if (!win || win.isDestroyed()) continue;
      const b = win.getBounds();
      const ok = screen.getAllDisplays().some((d) => intersectsEnough(b, d.workArea));
      if (!ok) {
        win.setPosition(Math.round(wa.x + wa.width - 360), Math.round(wa.y + 90));
      }
    }
  }

  cleanup() {
    this.saveWindowStateNow();
    clearTimeout(this._lightTimer);
    clearTimeout(this._saveTimer);
  }
}

module.exports = { WindowManager, CAPSULE_W, CAPSULE_H, CAPSULE_EXPANDED_H, POMO_W, POMO_H, POMO_EXPANDED_H, QUICK_W, QUICK_H };
