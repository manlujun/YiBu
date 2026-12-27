'use strict';

/* 预加载脚本：通过 contextBridge 暴露最小化、白名单化的 IPC 接口 */
const { contextBridge, ipcRenderer } = require('electron');

function invoke(channel, ...args) {
  return ipcRenderer.invoke(channel, ...args);
}

function send(channel, ...args) {
  ipcRenderer.send(channel, ...args);
}

function on(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('yibu', {
  init: () => invoke('app:init'),
  dispatch: (action) => invoke('core:dispatch', action),
  undo: () => invoke('core:undo'),
  getState: () => invoke('core:get-state'),
  onState: (callback) => on('state', callback),
  onEvent: (callback) => on('event', callback),
  onQuickShown: (callback) => on('quick:shown', callback),
  onLightShow: (callback) => on('light:show', callback),
  onWinInfo: (callback) => on('win-info', callback),
  onPomodoroActivated: (callback) => on('pomodoro:activated', callback),

  win: {
    minimizeMain: () => send('win:minimize-main'),
    closeMain: () => send('win:close-main'),
    restoreMain: () => send('win:restore-main'),
    cyclePin: () => invoke('win:cycle-pin'),
    setPinMode: (mode) => invoke('win:set-pin-mode', mode),
    setPositionLock: (locked) => invoke('win:set-position-lock', locked),
    info: () => invoke('win:info'),
    hideSelf: () => send('win:hide-self'),
    openSticky: (projectId) => invoke('win:open-sticky', projectId),
    closeSticky: (projectId) => send('win:close-sticky', projectId),
    setStickyPin: (projectId, pinned) => invoke('win:set-sticky-pin', { projectId, pinned }),
    stickyInfo: (projectId) => invoke('win:sticky-info', projectId),
    resizeStart: (edge) => send('win:resize-start', edge),
    resizeMove: () => send('win:resize-move'),
    resizeEnd: () => send('win:resize-end'),
  },

  capsule: {
    expand: (expanded) => send('capsule:expand', Boolean(expanded)),
  },

  pomodoro: {
    expand: (expanded) => send('pomodoro:expand', Boolean(expanded)),
  },

  quick: {
    show: () => send('quick:show'),
    hide: () => send('quick:hide'),
    keepOpen: (keep) => send('quick:keep-open', Boolean(keep)),
    setExpanded: (expanded) => send('quick:expand', Boolean(expanded)),
  },

  light: {
    ready: () => send('light:ready'),
    action: (payload) => send('light:action', payload),
    hide: () => send('light:hide'),
  },

  files: {
    exportXlsx: () => invoke('files:export-xlsx'),
    exportBackup: () => invoke('files:export-backup'),
    importBackup: () => invoke('files:import-backup'),
    chooseSnapshotDir: () => invoke('files:choose-snapshot-dir'),
    openExternal: (url) => invoke('files:open-external', url),
    openPath: (target) => invoke('files:open-path', target),
    openDataDir: () => invoke('files:open-data-dir'),
  },

  hotkey: {
    set: (accelerator) => invoke('hotkey:set', accelerator),
  },

  app: {
    quit: () => send('app:quit'),
  },
});
