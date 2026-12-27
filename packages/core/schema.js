/*
 * 一步（YiBu）— 核心数据模型与规范化（纯函数，零平台依赖）
 * 本程序为自由软件：你可以在 GNU 通用公共许可证（GPL）第 3 版或（按你的选择）
 * 任何更新的版本下重新发布和/或修改它。详情见仓库根目录的 LICENSE 文件。
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
'use strict';

const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const APP_TAG = 'YiBuReplica';
const DATA_VERSION = 1;

const THEMES = ['dark', 'light', 'paper'];
const SPACINGS = ['compact', 'standard', 'loose'];

function defaultSettings() {
  return {
    theme: 'dark',
    fontSize: 14,
    opacity: 40,
    blur: 80,
    spacing: 'standard',
    cornerRadius: 16,
    quickCaptureEnabled: true,
    quickCaptureHotkey: 'Alt+Q',
    convenientPomodoro: true,
    pomodoroDefaultMinutes: 25,
    quickReminderEnabled: false,
    quickReminderInterval: 60,
    minimizeAction: 'capsule',
    closeToTray: true,
    autoStart: false,
    autoStartHintDismissed: false,
    pinMode: 'normal',
    positionLocked: false,
    keepBackupOnClear: true,
    snapshotDir: '',
  };
}

function defaultState() {
  return {
    version: DATA_VERSION,
    tasks: [],
    projects: [],
    groups: [],
    trash: [],
    history: [],
    settings: defaultSettings(),
    meta: {
      createdAt: Date.now(),
      yesterdayReviewedFor: null,
      pomodoro: null,
      lastQuickReminderAt: 0,
    },
  };
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function toNumberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeRepeat(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = raw.type;
  if (!['daily', 'workdays', 'weekly', 'monthly'].includes(type)) return null;
  const time = /^\d{2}:\d{2}$/.test(String(raw.time || '')) ? String(raw.time) : '09:00';
  const out = { type, time };
  if (type === 'weekly') out.weekday = clampNumber(raw.weekday, 1, 7, 1);
  if (type === 'monthly') out.day = clampNumber(raw.day, 1, 31, 1);
  if (Number(raw.advanceMinutes) > 0) out.advanceMinutes = Math.round(Number(raw.advanceMinutes));
  return out;
}

function normalizeQueue(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((n) => typeof n === 'number' && Number.isFinite(n)).sort((a, b) => a - b);
}

function normalizeReminderFields(item) {
  item.remindAt = toNumberOrNull(item.remindAt);
  item.repeat = normalizeRepeat(item.repeat);
  item.remindQueue = normalizeQueue(item.remindQueue);
  item.reminderFiredAt = toNumberOrNull(item.reminderFiredAt);
  if (item.repeat) item.remindQueue = [];
  return item;
}

function normalizeChild(raw, index) {
  const now = Date.now();
  const item = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : makeId('child'),
    title: String(raw.title == null ? '' : raw.title),
    note: String(raw.note == null ? '' : raw.note),
    completed: Boolean(raw.completed),
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    completedAt: toNumberOrNull(raw.completedAt),
    completedVia: raw.completedVia === 'pomodoro' ? 'pomodoro' : raw.completed ? 'todo' : null,
    remindAt: null,
    repeat: null,
    remindQueue: [],
    reminderFiredAt: null,
  };
  normalizeReminderFields(Object.assign(item, {
    remindAt: raw.remindAt,
    repeat: raw.repeat,
    remindQueue: raw.remindQueue,
    reminderFiredAt: raw.reminderFiredAt,
  }));
  if (item.completed && !item.completedAt) item.completedAt = now;
  return item;
}

function normalizeTask(raw, index) {
  const now = Date.now();
  const item = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : makeId('task'),
    title: String(raw.title == null ? '' : raw.title),
    note: String(raw.note == null ? '' : raw.note),
    completed: Boolean(raw.completed),
    starred: Boolean(raw.starred),
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    completedAt: toNumberOrNull(raw.completedAt),
    completedVia: raw.completedVia === 'pomodoro' ? 'pomodoro' : raw.completed ? 'todo' : null,
    remindAt: null,
    repeat: null,
    remindQueue: [],
    reminderFiredAt: null,
    groupId: typeof raw.groupId === 'string' && raw.groupId ? raw.groupId : null,
    order: Number.isFinite(raw.order) ? raw.order : index,
  };
  normalizeReminderFields(Object.assign(item, {
    remindAt: raw.remindAt,
    repeat: raw.repeat,
    remindQueue: raw.remindQueue,
    reminderFiredAt: raw.reminderFiredAt,
  }));
  if (item.completed && !item.completedAt) item.completedAt = now;
  return item;
}

function normalizeProject(raw, index) {
  const now = Date.now();
  const children = Array.isArray(raw.children) ? raw.children.filter((c) => c && typeof c === 'object').map(normalizeChild) : [];
  const item = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : makeId('project'),
    title: String(raw.title == null ? '' : raw.title),
    note: String(raw.note == null ? '' : raw.note),
    starred: Boolean(raw.starred),
    expanded: raw.expanded !== false,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    completed: Boolean(raw.completed),
    completedAt: toNumberOrNull(raw.completedAt),
    completedVia: raw.completedVia === 'pomodoro' ? 'pomodoro' : raw.completed ? 'todo' : null,
    groupId: typeof raw.groupId === 'string' && raw.groupId ? raw.groupId : null,
    order: Number.isFinite(raw.order) ? raw.order : index,
    children,
  };
  if (item.completed && !item.completedAt) item.completedAt = now;
  return item;
}

function normalizeGroup(raw, index) {
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : makeId('group'),
    name: String(raw.name == null ? '未命名分组' : raw.name).trim() || '未命名分组',
    collapsed: Boolean(raw.collapsed),
    order: Number.isFinite(raw.order) ? raw.order : index,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
  };
}

function normalizeTrashEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const itemType = raw.itemType;
  if (!['task', 'project', 'child'].includes(itemType)) return null;
  const deletedAt = Number.isFinite(raw.deletedAt) ? raw.deletedAt : Date.now();
  if (Date.now() - deletedAt > TRASH_RETENTION_MS) return null;
  let item;
  if (itemType === 'task') item = normalizeTask(raw.item || {}, 0);
  else if (itemType === 'project') item = normalizeProject(raw.item || {}, 0);
  else item = normalizeChild(raw.item || {}, 0);
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : makeId('trash'),
    itemType,
    item,
    deletedAt,
    origin: raw.origin && typeof raw.origin === 'object' ? raw.origin : {},
  };
}

function normalizeHistoryEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!['task', 'project', 'child'].includes(raw.refType)) return null;
  if (typeof raw.refId !== 'string' || !raw.refId) return null;
  if (!Number.isFinite(raw.completedAt)) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : makeId('hist'),
    refType: raw.refType,
    refId: raw.refId,
    projectId: typeof raw.projectId === 'string' ? raw.projectId : null,
    title: String(raw.title == null ? '' : raw.title),
    projectTitle: raw.projectTitle ? String(raw.projectTitle) : '',
    completedAt: raw.completedAt,
    via: raw.via === 'pomodoro' ? 'pomodoro' : 'todo',
  };
}

function normalizeSettings(raw) {
  const d = defaultSettings();
  const s = raw && typeof raw === 'object' ? raw : {};
  d.theme = THEMES.includes(s.theme) ? s.theme : d.theme;
  d.fontSize = clampNumber(s.fontSize, 12, 20, d.fontSize);
  d.opacity = clampNumber(s.opacity, 10, 100, d.opacity);
  d.blur = clampNumber(s.blur, 0, 100, d.blur);
  d.spacing = SPACINGS.includes(s.spacing) ? s.spacing : d.spacing;
  d.cornerRadius = clampNumber(s.cornerRadius, 8, 48, d.cornerRadius);
  d.quickCaptureEnabled = s.quickCaptureEnabled !== false;
  d.quickCaptureHotkey = typeof s.quickCaptureHotkey === 'string' && s.quickCaptureHotkey ? s.quickCaptureHotkey : d.quickCaptureHotkey;
  d.convenientPomodoro = s.convenientPomodoro !== false;
  d.pomodoroDefaultMinutes = clampNumber(s.pomodoroDefaultMinutes, 1, 180, d.pomodoroDefaultMinutes);
  d.quickReminderEnabled = Boolean(s.quickReminderEnabled);
  d.quickReminderInterval = [30, 60, 120, 180].includes(Number(s.quickReminderInterval)) ? Number(s.quickReminderInterval) : d.quickReminderInterval;
  d.minimizeAction = s.minimizeAction === 'tray' ? 'tray' : 'capsule';
  d.closeToTray = s.closeToTray !== false;
  d.autoStart = Boolean(s.autoStart);
  d.autoStartHintDismissed = Boolean(s.autoStartHintDismissed);
  d.pinMode = ['normal', 'top', 'desktop'].includes(s.pinMode) ? s.pinMode : 'normal';
  d.positionLocked = Boolean(s.positionLocked);
  d.keepBackupOnClear = s.keepBackupOnClear !== false;
  d.snapshotDir = typeof s.snapshotDir === 'string' ? s.snapshotDir : '';
  return d;
}

function normalizeState(raw) {
  const out = defaultState();
  if (!raw || typeof raw !== 'object') return out;
  out.tasks = Array.isArray(raw.tasks) ? raw.tasks.filter((t) => t && typeof t === 'object').map(normalizeTask) : [];
  out.projects = Array.isArray(raw.projects) ? raw.projects.filter((p) => p && typeof p === 'object').map(normalizeProject) : [];
  out.groups = Array.isArray(raw.groups) ? raw.groups.filter((g) => g && typeof g === 'object').map(normalizeGroup) : [];
  // 去掉指向不存在分组的 groupId
  const groupIds = new Set(out.groups.map((g) => g.id));
  for (const t of out.tasks) if (t.groupId && !groupIds.has(t.groupId)) t.groupId = null;
  for (const p of out.projects) if (p.groupId && !groupIds.has(p.groupId)) p.groupId = null;

  const seenTrash = new Set();
  out.trash = Array.isArray(raw.trash)
    ? raw.trash.map(normalizeTrashEntry).filter((e) => {
        if (!e || seenTrash.has(e.id)) return false;
        seenTrash.add(e.id);
        return true;
      })
    : [];
  const seenHist = new Set();
  out.history = Array.isArray(raw.history)
    ? raw.history.map(normalizeHistoryEntry).filter((e) => {
        if (!e || seenHist.has(e.id)) return false;
        seenHist.add(e.id);
        return true;
      })
    : [];
  out.settings = normalizeSettings(raw.settings);
  const meta = raw.meta && typeof raw.meta === 'object' ? raw.meta : {};
  out.meta.createdAt = Number.isFinite(meta.createdAt) ? meta.createdAt : Date.now();
  out.meta.yesterdayReviewedFor = typeof meta.yesterdayReviewedFor === 'string' ? meta.yesterdayReviewedFor : null;
  out.meta.lastQuickReminderAt = Number.isFinite(meta.lastQuickReminderAt) ? meta.lastQuickReminderAt : 0;
  out.meta.pomodoro = null;
  if (meta.pomodoro && typeof meta.pomodoro === 'object' && typeof meta.pomodoro.taskId === 'string') {
    const task = out.tasks.find((t) => t.id === meta.pomodoro.taskId);
    if (task && !task.completed) {
      out.meta.pomodoro = {
        taskId: task.id,
        title: task.title,
        durationMin: clampNumber(meta.pomodoro.durationMin, 1, 180, 25),
        startedAt: Number.isFinite(meta.pomodoro.startedAt) ? meta.pomodoro.startedAt : Date.now(),
        endAt: Number.isFinite(meta.pomodoro.endAt) ? meta.pomodoro.endAt : Date.now() + 25 * 60000,
        status: meta.pomodoro.status === 'done' ? 'done' : 'running',
      };
    }
  }
  out.version = DATA_VERSION;
  return out;
}

/** 从备份文件内容中提取状态对象（兼容信封格式与裸状态格式） */
function extractBackupState(json) {
  if (!json || typeof json !== 'object') return null;
  const candidate = json.data && typeof json.data === 'object' && !Array.isArray(json.data) ? json.data : json;
  if (!Array.isArray(candidate.tasks) && !Array.isArray(candidate.projects)) return null;
  return normalizeState(candidate);
}


module.exports = {
  TRASH_RETENTION_MS,
  APP_TAG,
  DATA_VERSION,
  defaultSettings,
  defaultState,
  makeId,
  normalizeState,
  normalizeSettings,
  extractBackupState,
};
