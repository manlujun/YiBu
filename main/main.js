'use strict';

const {
  app,
  BrowserWindow,
  protocol,
  net,
  ipcMain,
  Tray,
  Menu,
  globalShortcut,
  Notification,
  dialog,
  shell,
  screen,
  powerMonitor,
  nativeImage,
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');

const { DataStore, resolveDataDir, timestampForFile } = require('./store');
const { Core, extractBackupState } = require('../packages/core');
const { WindowManager } = require('./windows');
const Nlp = require('../shared/nlp.js');

const ROOT = path.resolve(__dirname, '..');
const ALLOWED_DIRS = ['renderer', 'shared', 'assets'];

app.setName('YiBu');
// Chromium 缓存/配置放到数据目录下独立的 Profile 子目录，避免与业务数据（data.json 等）混在同一层；
// 跟随数据目录解析，使 YIBU_DATA_DIR 指向不同目录的实例（如自动化测试）彼此完全隔离
app.setPath('userData', path.join(resolveDataDir(), 'Profile'));
if (process.platform === 'win32') {
  app.setAppUserModelId('cn.yibu.replica');
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  main();
}

function main() {
  // 全局异常兜底：记录日志而不是让 Electron 弹出
  // "A JavaScript error occurred in the main process" 系统错误对话框
  process.on('uncaughtException', (err) => {
    console.error('[main] 未捕获异常：', err && err.stack ? err.stack : err);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('[main] 未处理的 Promise 拒绝：', reason instanceof Error && reason.stack ? reason.stack : reason);
  });

  let core = null;
  let wm = null;
  let store = null;
  let dataDir = '';
  let tray = null;
  let loadInfo = null;
  let appStartedAt = Date.now();
  let currentHotkey = null;
  let lastHotkeyStatus = { ok: true, registered: false };
  let prevSettings = null;
  let lockedScreen = false;
  let timers = [];

  app.on('second-instance', () => {
    if (wm) wm.showMain();
  });

  app.whenReady().then(() => {
    registerProtocol();
    bootstrap();
  });

  app.on('activate', () => {
    if (wm) wm.showMain();
  });

  app.on('window-all-closed', () => {
    // 托盘常驻应用：关闭所有窗口不退出（退出逻辑由托盘/关闭设置控制）
  });

  app.on('before-quit', () => {
    if (wm) {
      wm.quitting = true;
      wm.cleanup();
    }
    for (const t of timers) clearInterval(t);
    timers = [];
    // 主动销毁托盘图标，避免退出瞬间残留无法点击的"幽灵图标"
    try {
      if (tray) {
        tray.destroy();
        tray = null;
      }
    } catch (err) {
      // 忽略
    }
    try {
      globalShortcut.unregisterAll();
    } catch (err) {
      // 忽略
    }
  });

  function registerProtocol() {
    protocol.handle('app', async (request) => {
      try {
        const url = new URL(request.url);
        if (url.host !== 'sui') return new Response('Not Found', { status: 404 });
        const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
        const filePath = path.normalize(path.join(ROOT, rel));
        const allowed = ALLOWED_DIRS.some((dir) => filePath.startsWith(path.join(ROOT, dir) + path.sep));
        if (!allowed) return new Response('Forbidden', { status: 403 });
        let stat;
        try {
          stat = fs.statSync(filePath);
        } catch (err) {
          return new Response('Not Found', { status: 404 });
        }
        if (!stat.isFile()) return new Response('Not Found', { status: 404 });
        return net.fetch(pathToFileURL(filePath).toString());
      } catch (err) {
        return new Response('Bad Request', { status: 400 });
      }
    });
  }

  /** 一次性迁移：新数据目录还没有 data.json 时，若存在旧 %APPDATA%\SuiJi 数据则整体搬过来 */
  function migrateLegacyDataDir(targetDir) {
    try {
      if (process.env.YIBU_DATA_DIR && process.env.YIBU_DATA_DIR.trim()) return;
      if (fs.existsSync(path.join(targetDir, 'data.json'))) return;
      const legacy = process.env.APPDATA
        ? path.join(process.env.APPDATA, 'SuiJi')
        : path.join(os.homedir(), 'SuiJi');
      if (legacy === targetDir || !fs.existsSync(path.join(legacy, 'data.json'))) return;
      for (const name of ['data.json', 'data.json.bak', 'window-state.json']) {
        const src = path.join(legacy, name);
        if (fs.existsSync(src)) fs.copyFileSync(src, path.join(targetDir, name));
      }
      const legacyBackups = path.join(legacy, 'backups');
      if (fs.existsSync(legacyBackups)) {
        fs.cpSync(legacyBackups, path.join(targetDir, 'backups'), { recursive: true, force: true });
      }
      console.log('[main] 已将旧数据目录迁移到新位置：', legacy, '->', targetDir);
    } catch (err) {
      console.error('[main] 旧数据目录迁移失败（不影响新建数据）：', err && err.message ? err.message : err);
    }
  }

  function bootstrap() {
    appStartedAt = Date.now();
    dataDir = resolveDataDir();
    migrateLegacyDataDir(dataDir);
    store = new DataStore(dataDir);
    core = new Core({ store, nlp: Nlp });
    loadInfo = core.load();

    wm = new WindowManager({
      app,
      core,
      preloadPath: path.join(__dirname, 'preload.js'),
      iconPath: path.join(ROOT, 'assets', 'icon.png'),
      dataDir,
    });

    // 内存优化：只预创建主窗口；快捷记录 / 胶囊 / 番茄钟 / 轻提示窗
    // 均在首次使用时按需创建，隐藏后销毁以释放渲染进程（见 windows.js）
    wm.createMain();
    wm.restoreStickies();

    prevSettings = JSON.parse(JSON.stringify(core.getState().settings));
    setupIpc();
    setupCoreEvents();
    setupTray();
    setupSchedulers();
    registerQuickHotkeyFromSettings();
    applyAutoStart(core.getState().settings.autoStart);

    try {
      screen.on('display-removed', () => wm.refitAll());
      screen.on('display-metrics-changed', () => wm.refitAll());
    } catch (err) {
      // 忽略
    }
    powerMonitor.on('lock-screen', () => { lockedScreen = true; });
    powerMonitor.on('unlock-screen', () => { lockedScreen = false; });

    // 首次加载完成后的提示（数据损坏恢复等）
    wm.mainWindow.webContents.once('did-finish-load', () => {
      if (loadInfo && loadInfo.recovered) {
        wm.sendToMain('event', {
          type: 'info',
          message: `检测到主数据文件损坏，已从 data.json.bak 备份恢复${loadInfo.corruptPath ? '（损坏原件已保留）' : ''}`,
          duration: 6000,
        });
      }
    });
  }

  /* ---------------- IPC ---------------- */

  function setupIpc() {
    const fromWindow = (sender) => wm.kindOf(sender);

    ipcMain.handle('app:init', (event) => {
      const kind = fromWindow(event.sender);
      return {
        windowKind: kind ? kind.kind : 'unknown',
        projectId: kind ? kind.projectId : null,
        state: core.getState(),
        dataDir,
        version: app.getVersion(),
        platform: process.platform,
        appName: '一步-极简待办',
        loadInfo: loadInfo
          ? { recovered: Boolean(loadInfo.recovered), corruptPath: loadInfo.corruptPath || null, fresh: Boolean(loadInfo.fresh) }
          : null,
        hotkeyStatus: lastHotkeyStatus,
      };
    });

    ipcMain.handle('core:get-state', (event) => {
      if (!fromWindow(event.sender)) return null;
      return core.getState();
    });

    ipcMain.handle('core:dispatch', (event, action) => {
      const kind = fromWindow(event.sender);
      if (!kind) return { ok: false, error: '未授权的窗口', state: core.getState() };
      return core.dispatch(action);
    });

    ipcMain.handle('core:undo', (event) => {
      if (!fromWindow(event.sender)) return { ok: false, error: '未授权的窗口', state: core.getState() };
      return core.undo();
    });

    ipcMain.on('win:minimize-main', () => wm.minimizeMain());

    ipcMain.on('win:close-main', () => {
      const settings = core.getState().settings;
      if (settings.closeToTray) {
        if (wm.mainWindow) wm.mainWindow.hide();
        wm.hideQuick();
        if (wm.capsuleWindow) wm.capsuleWindow.hide();
      } else {
        quitApp();
      }
    });

    ipcMain.on('win:restore-main', () => wm.restoreFromCapsule());
    ipcMain.handle('win:cycle-pin', () => wm.cyclePinMode());
    ipcMain.handle('win:set-pin-mode', (_event, mode) => wm.setPinMode(mode));
    ipcMain.handle('win:set-position-lock', (_event, locked) => wm.setPositionLock(Boolean(locked)));
    ipcMain.handle('win:info', () => wm.getMainWindowInfo());

    ipcMain.on('win:hide-self', (event) => {
      const kind = fromWindow(event.sender);
      if (!kind) return;
      if (kind.kind === 'quick') wm.hideQuick();
      else if (kind.kind === 'light') wm.hideLight();
      else if (kind.kind === 'sticky') wm.closeSticky(kind.projectId);
    });

    ipcMain.handle('win:open-sticky', (_event, projectId) => wm.openSticky(String(projectId || '')));
    ipcMain.on('win:close-sticky', (_event, projectId) => wm.closeSticky(String(projectId || '')));
    ipcMain.handle('win:set-sticky-pin', (_event, payload) => {
      const p = payload || {};
      return wm.setStickyPin(String(p.projectId || ''), Boolean(p.pinned));
    });
    ipcMain.handle('win:sticky-info', (_event, projectId) => wm.getStickyInfo(String(projectId || '')));

    ipcMain.on('win:resize-start', (event, edge) => wm.beginResize(event.sender, String(edge || '')));
    ipcMain.on('win:resize-move', (event) => wm.updateResize(event.sender));
    ipcMain.on('win:resize-end', () => wm.endResize());

    ipcMain.on('capsule:expand', (_event, expanded) => wm.setCapsuleExpanded(Boolean(expanded)));
    ipcMain.on('pomodoro:expand', (_event, expanded) => wm.setPomodoroExpanded(Boolean(expanded)));

    ipcMain.on('quick:show', () => wm.showQuick());
    ipcMain.on('quick:hide', () => wm.hideQuick());
    ipcMain.on('quick:keep-open', (_event, keep) => wm.setQuickKeepOpen(Boolean(keep)));
    ipcMain.on('quick:expand', (_event, expanded) => wm.setQuickExpanded(Boolean(expanded)));

    ipcMain.on('light:ready', () => wm.onLightReady());
    ipcMain.on('light:hide', () => wm.hideLight());
    ipcMain.on('light:action', (_event, payload) => handleLightAction(payload || {}));

    ipcMain.handle('files:export-xlsx', async () => {
      const state = core.getState();
      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
      const res = await dialog.showSaveDialog(wm.mainWindow, {
        title: '导出全部待办',
        defaultPath: path.join(app.getPath('documents'), `一步导出-${stamp}.xlsx`),
        filters: [{ name: 'Excel 表格', extensions: ['xlsx'] }],
      });
      if (res.canceled || !res.filePath) return { ok: false, canceled: true };
      try {
        // 按需加载 xlsx 依赖，避免启动时占用主进程内存
        const exporter = require('./exporter');
        const info = exporter.exportXlsx(state, res.filePath);
        return { ok: true, path: res.filePath, rows: info.rows, columns: info.columns };
      } catch (err) {
        return { ok: false, error: `导出失败：${err.message}` };
      }
    });

    ipcMain.handle('files:export-backup', async () => {
      const state = core.getState();
      const res = await dialog.showSaveDialog(wm.mainWindow, {
        title: '备份当前数据',
        defaultPath: path.join(app.getPath('documents'), `一步备份-${timestampForFile()}.json`),
        filters: [{ name: '一步 JSON 备份', extensions: ['json'] }],
      });
      if (res.canceled || !res.filePath) return { ok: false, canceled: true };
      try {
        const envelope = {
          app: 'YiBuReplica',
          version: 1,
          exportedAt: new Date().toISOString(),
          data: state,
        };
        fs.writeFileSync(res.filePath, JSON.stringify(envelope, null, 2), 'utf8');
        return { ok: true, path: res.filePath };
      } catch (err) {
        return { ok: false, error: `备份失败：${err.message}` };
      }
    });

    ipcMain.handle('files:import-backup', async () => {
      const res = await dialog.showOpenDialog(wm.mainWindow, {
        title: '从备份恢复',
        properties: ['openFile'],
        filters: [{ name: '一步 JSON 备份', extensions: ['json'] }],
      });
      if (res.canceled || !res.filePaths || !res.filePaths.length) return { ok: false, canceled: true };
      const filePath = res.filePaths[0];
      let parsed;
      try {
        const stat = fs.statSync(filePath);
        if (stat.size > 50 * 1024 * 1024) return { ok: false, error: '备份文件过大（超过 50MB）' };
        parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      } catch (err) {
        return { ok: false, error: '备份文件无法解析，请确认选择的是一步 JSON 备份' };
      }
      const restored = extractBackupState(parsed);
      if (!restored) return { ok: false, error: '备份文件格式不正确' };
      const summary = {
        tasks: restored.tasks.length,
        projects: restored.projects.length,
        children: restored.projects.reduce((n, p) => n + p.children.length, 0),
        trash: restored.trash.length,
      };
      const confirm = await dialog.showMessageBox(wm.mainWindow, {
        type: 'question',
        title: '从备份恢复',
        message: '确认用该备份替换当前数据？',
        detail: `备份内容：项目 ${summary.projects} 个、子事项 ${summary.children} 条、待办 ${summary.tasks} 条、回收站 ${summary.trash} 项。\n恢复前会自动保存当前数据快照，恢复后仍可撤销。`,
        buttons: ['取消', '确认恢复'],
        defaultId: 1,
        cancelId: 0,
      });
      if (confirm.response !== 1) return { ok: false, canceled: true };
      let snapshotPath = null;
      try {
        snapshotPath = store.snapshot('pre-restore', core.getState());
      } catch (err) {
        snapshotPath = null;
      }
      const result = core.replaceState(restored, { label: '已从备份恢复' });
      return { ok: true, path: filePath, summary, snapshotPath, state: result.state };
    });

    ipcMain.handle('files:choose-snapshot-dir', async () => {
      const res = await dialog.showOpenDialog(wm.mainWindow, {
        title: '选择快照存放目录',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || !res.filePaths || !res.filePaths.length) return { ok: false, canceled: true };
      core.dispatch({ type: 'settings.update', payload: { patch: { snapshotDir: res.filePaths[0] } } });
      return { ok: true, dir: res.filePaths[0] };
    });

    ipcMain.handle('files:open-external', async (_event, url) => {
      try {
        const parsed = new URL(String(url || ''));
        if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) {
          return { ok: false, error: '仅支持打开 http / https 链接' };
        }
        await shell.openExternal(parsed.toString());
        return { ok: true };
      } catch (err) {
        return { ok: false, error: '链接无效' };
      }
    });

    ipcMain.handle('files:open-path', async (_event, target) => {
      const p = String(target || '').trim();
      if (!p || !path.isAbsolute(p)) return { ok: false, error: '本地路径无效' };
      const confirm = await dialog.showMessageBox({
        type: 'question',
        title: '打开本地路径',
        message: '确认打开该本地路径？',
        detail: p,
        buttons: ['取消', '打开'],
        defaultId: 1,
        cancelId: 0,
      });
      if (confirm.response !== 1) return { ok: false, canceled: true };
      const err = await shell.openPath(p);
      if (err) return { ok: false, error: err };
      return { ok: true };
    });

    ipcMain.handle('files:open-data-dir', async () => {
      try {
        fs.mkdirSync(dataDir, { recursive: true });
        await shell.openPath(dataDir);
        return { ok: true, dir: dataDir };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    });

    ipcMain.handle('hotkey:set', (_event, accelerator) => {
      const accel = String(accelerator || '').trim();
      if (!accel || !/[+]/.test(accel)) return { ok: false, error: '快捷键需要包含修饰键（Ctrl / Alt / Shift）' };
      const old = core.getState().settings.quickCaptureHotkey;
      const wasEnabled = core.getState().settings.quickCaptureEnabled;
      if (currentHotkey) {
        try { globalShortcut.unregister(currentHotkey); } catch (err) { /* 忽略 */ }
        currentHotkey = null;
      }
      let ok = false;
      try {
        ok = globalShortcut.register(accel, () => wm.toggleQuick());
      } catch (err) {
        ok = false;
      }
      if (!ok) {
        // 回退旧快捷键
        currentHotkey = null;
        registerQuickHotkeyFromSettings();
        lastHotkeyStatus = { ok: false, registered: Boolean(currentHotkey), accelerator: accel, error: '快捷键注册失败，可能已被其他软件占用' };
        return { ok: false, error: lastHotkeyStatus.error };
      }
      currentHotkey = accel;
      // 写入设置时避免触发重复注册
      core.dispatch({ type: 'settings.update', payload: { patch: { quickCaptureHotkey: accel, quickCaptureEnabled: true } } });
      lastHotkeyStatus = { ok: true, registered: true, accelerator: accel };
      updateTrayMenu();
      return { ok: true, accelerator: accel };
    });

    ipcMain.handle('hotkey:status', () => {
      const s = core.getState().settings;
      return {
        accelerator: s.quickCaptureHotkey,
        enabled: s.quickCaptureEnabled,
        registered: Boolean(currentHotkey) && currentHotkey === s.quickCaptureHotkey,
        activeHotkey: currentHotkey,
        error: lastHotkeyStatus.ok === false ? lastHotkeyStatus.error : null,
      };
    });

    ipcMain.on('app:quit', () => quitApp());
  }

  function handleLightAction(payload) {
    const type = payload && payload.type;
    if (type === 'complete-task' && payload.ref) {
      const ref = payload.ref;
      if (ref.kind === 'task') {
        const task = core.getState().tasks.find((t) => t.id === ref.id);
        if (task && !task.completed) core.dispatch({ type: 'task.toggle', payload: { id: ref.id, via: 'todo' } });
      } else if (ref.kind === 'child') {
        const project = core.getState().projects.find((pr) => pr.id === ref.projectId);
        const child = project && project.children.find((c) => c.id === ref.childId);
        if (project && child && !child.completed) {
          core.dispatch({ type: 'project.toggleChild', payload: { projectId: ref.projectId, childId: ref.childId, via: 'todo' } });
        }
      }
      wm.hideLight();
    } else if (type === 'complete-pomodoro') {
      core.dispatch({ type: 'pomodoro.complete', payload: {} });
      wm.hideLight();
    } else if (type === 'open-main') {
      wm.showMain();
      wm.hideLight();
    } else {
      wm.hideLight();
    }
  }

  /* ---------------- 核心事件与设置副作用 ---------------- */

  function setupCoreEvents() {
    core.on('state', (state) => {
      handleSettingsChange(state);
      wm.onStateChanged(state);
    });
    core.on('event', (evt) => {
      wm.sendToMain('event', evt);
    });
    core.on('save-error', (err) => {
      wm.sendToMain('event', { type: 'info', message: `数据保存失败：${err && err.message ? err.message : err}` });
    });
  }

  function handleSettingsChange(state) {
    const s = state.settings;
    const prev = prevSettings || {};
    if (prev.autoStart !== s.autoStart) applyAutoStart(s.autoStart);
    if (prev.quickCaptureEnabled !== s.quickCaptureEnabled || prev.quickCaptureHotkey !== s.quickCaptureHotkey) {
      registerQuickHotkeyFromSettings();
      updateTrayMenu();
    }
    prevSettings = JSON.parse(JSON.stringify(s));
  }

  function applyAutoStart(enabled) {
    try {
      if (process.platform === 'linux') {
        const dir = path.join(os.homedir(), '.config', 'autostart');
        const file = path.join(dir, 'yibu.desktop');
        if (enabled) {
          fs.mkdirSync(dir, { recursive: true });
          const exec = process.defaultApp ? `"${process.execPath}" "${app.getAppPath()}"` : `"${process.execPath}"`;
          fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=一步\nComment=一步-极简待办\nExec=${exec}\nX-GNOME-Autostart-enabled=true\n`, 'utf8');
        } else if (fs.existsSync(file)) {
          fs.unlinkSync(file);
        }
      } else {
        const opts = { openAtLogin: Boolean(enabled) };
        if (process.defaultApp) {
          opts.path = process.execPath;
          opts.args = [app.getAppPath()];
        }
        app.setLoginItemSettings(opts);
      }
    } catch (err) {
      console.error('设置开机自启失败：', err && err.message ? err.message : err);
    }
  }

  function registerQuickHotkeyFromSettings() {
    const s = core.getState().settings;
    if (!s.quickCaptureEnabled) {
      if (currentHotkey) {
        try { globalShortcut.unregister(currentHotkey); } catch (err) { /* 忽略 */ }
        currentHotkey = null;
      }
      lastHotkeyStatus = { ok: true, registered: false, accelerator: s.quickCaptureHotkey };
      return lastHotkeyStatus;
    }
    if (currentHotkey && currentHotkey === s.quickCaptureHotkey && globalShortcut.isRegistered(currentHotkey)) {
      lastHotkeyStatus = { ok: true, registered: true, accelerator: currentHotkey };
      return lastHotkeyStatus;
    }
    if (currentHotkey) {
      try { globalShortcut.unregister(currentHotkey); } catch (err) { /* 忽略 */ }
      currentHotkey = null;
    }
    let ok = false;
    try {
      ok = globalShortcut.register(s.quickCaptureHotkey, () => wm.toggleQuick());
    } catch (err) {
      ok = false;
    }
    if (ok) {
      currentHotkey = s.quickCaptureHotkey;
      lastHotkeyStatus = { ok: true, registered: true, accelerator: s.quickCaptureHotkey };
    } else {
      lastHotkeyStatus = { ok: false, registered: false, accelerator: s.quickCaptureHotkey, error: `快捷键 ${s.quickCaptureHotkey} 注册失败，可能已被其他软件占用` };
    }
    return lastHotkeyStatus;
  }

  /* ---------------- 托盘 ---------------- */

  function setupTray() {
    const iconPath = path.join(ROOT, 'assets', 'tray.png');
    let image = nativeImage.createFromPath(iconPath);
    if (image.isEmpty()) image = nativeImage.createFromPath(path.join(ROOT, 'assets', 'icon.png'));
    try {
      tray = new Tray(image);
    } catch (err) {
      tray = null;
      return;
    }
    tray.setToolTip('一步 · 极简待办');
    tray.on('click', () => wm.showMain());
    tray.on('double-click', () => wm.showMain());
    updateTrayMenu();
  }

  function updateTrayMenu() {
    if (!tray) return;
    const s = core.getState().settings;
    const menu = Menu.buildFromTemplate([
      { label: '显示一步', click: () => wm.showMain() },
      { label: `快捷记录（${s.quickCaptureHotkey}）`, click: () => wm.showQuick() },
      { label: '悬浮胶囊', click: () => wm.enterCapsule() },
      { type: 'separator' },
      { label: '退出一步', click: () => quitApp() },
    ]);
    tray.setContextMenu(menu);
  }

  /* ---------------- 定时器：提醒、番茄钟、待办轻提示 ---------------- */

  function setupSchedulers() {
    checkReminders();
    checkPomodoro();
    checkQuickReminder();
    timers.push(setInterval(checkReminders, 3000));
    timers.push(setInterval(checkPomodoro, 400));
    timers.push(setInterval(checkQuickReminder, 20000));
  }

  function findReminderTarget(ref) {
    const state = core.getState();
    if (ref.kind === 'task') {
      const t = state.tasks.find((x) => x.id === ref.id);
      return t && !t.completed ? t : null;
    }
    if (ref.kind === 'child') {
      const p = state.projects.find((x) => x.id === ref.projectId);
      if (!p || p.completed) return null;
      const c = p.children.find((x) => x.id === ref.childId);
      return c && !c.completed ? c : null;
    }
    return null;
  }

  function checkReminders() {
    const state = core.getState();
    const now = Date.now();
    const due = [];
    for (const t of state.tasks) {
      if (!t.completed && t.remindAt && t.remindAt <= now) {
        due.push({ kind: 'task', id: t.id, title: t.title, projectTitle: '', remindAt: t.remindAt, repeat: t.repeat });
      }
    }
    for (const p of state.projects) {
      if (p.completed) continue;
      for (const c of p.children) {
        if (!c.completed && c.remindAt && c.remindAt <= now) {
          due.push({ kind: 'child', id: c.id, childId: c.id, projectId: p.id, title: c.title, projectTitle: p.title, remindAt: c.remindAt, repeat: c.repeat });
        }
      }
    }
    for (const d of due) fireReminder(d);
  }

  function fireReminder(d) {
    const missed = d.remindAt < appStartedAt - 15000;
    const repeat = d.repeat;
    const ref = { kind: d.kind, id: d.id, childId: d.childId, projectId: d.projectId };
    const res = core.dispatch({ type: 'reminder.fire', payload: ref }, { internal: true });
    if (!res || !res.ok) return;
    const detail = repeat ? `周期提醒：${Nlp.describeRepeat(repeat)}` : Nlp.formatFullDateTime(d.remindAt);
    const body = d.projectTitle ? `${d.projectTitle} · ${d.title}` : d.title;
    showSystemNotification(missed ? '一步 · 错过的提醒' : '一步 · 提醒', `${body}\n${detail}`);
    const payload = {
      type: 'reminder',
      title: d.title,
      projectTitle: d.projectTitle,
      detail,
      missed,
      ref,
    };
    wm.showLight(payload);
    wm.broadcast('event', { type: 'reminder-fired', reminder: payload });
  }

  function checkPomodoro() {
    const p = core.getState().meta && core.getState().meta.pomodoro;
    if (!p) return;
    if (p.status === 'running' && Date.now() >= p.endAt) {
      const res = core.dispatch({ type: 'pomodoro.finish' }, { internal: true });
      if (!res || !res.ok) return;
      const payload = {
        type: 'pomodoro-done',
        title: p.title,
        ref: { kind: 'pomodoro', taskId: p.taskId },
        durationMin: p.durationMin,
      };
      showSystemNotification('一步 · 番茄钟到点', p.title);
      wm.showLight(payload);
      wm.broadcast('event', { type: 'pomodoro-done', title: p.title });
    }
  }

  function checkQuickReminder() {
    const state = core.getState();
    const s = state.settings;
    if (!s.quickReminderEnabled || lockedScreen) return;
    const now = Date.now();
    const last = state.meta.lastQuickReminderAt || 0;
    const interval = s.quickReminderInterval * 60000;
    if (now - last < interval) return;
    const incomplete = [];
    for (const t of state.tasks) if (!t.completed) incomplete.push(t.title);
    for (const p of state.projects) if (!p.completed) incomplete.push(p.title);
    if (!incomplete.length) return;
    if (state.meta.pomodoro) return;
    if (wm.mainWindow && wm.mainWindow.isVisible() && wm.mainWindow.isFocused()) return;
    core.dispatch({ type: 'meta.quickReminderShown' }, { internal: true });
    wm.showLight({
      type: 'quick-reminder',
      count: incomplete.length,
      titles: incomplete.slice(0, 3),
      duration: 8000,
    });
  }

  function showSystemNotification(title, body) {
    try {
      // 自动化测试环境（YIBU_NO_NOTIFY=1）不发系统通知，避免打扰桌面
      if (process.env.YIBU_NO_NOTIFY === '1') return;
      if (!Notification.isSupported()) return;
      const n = new Notification({
        title,
        body,
        icon: path.join(ROOT, 'assets', 'icon.png'),
      });
      n.on('click', () => wm.showMain());
      n.show();
    } catch (err) {
      // 系统通知失败时仍有应用内轻提示
    }
  }

  function quitApp() {
    if (wm) wm.quitting = true;
    app.quit();
  }
}
