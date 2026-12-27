/*
 * 一步（YiBu）— 核心状态引擎（action 校验 / 撤销栈 / 事件广播）
 * 本程序为自由软件：你可以在 GNU 通用公共许可证（GPL）第 3 版或（按你的选择）
 * 任何更新的版本下重新发布和/或修改它。详情见仓库根目录的 LICENSE 文件。
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
'use strict';

/*
 * 业务状态引擎：所有窗口 / 客户端共用同一份状态。
 * 客户端通过 dispatch(action) 派发操作，Core 校验并修改状态、
 * 压入撤销栈、经存储适配器落盘，并对外广播状态与事件。
 * 本文件不依赖任何平台 API（Electron / Node 内置模块），存储与 NLP 均为依赖注入。
 */
const {
  normalizeState,
  normalizeSettings,
  defaultState,
  makeId,
  TRASH_RETENTION_MS,
} = require('./schema.js');

const MAX_UNDO = 50;

const ACTION_LABELS = {
  'task.add': '已添加待办',
  'tasks.addMany': '已添加多条待办',
  'project.add': '已新建项目',
  'project.addChild': '已添加子项',
  'task.toggle': '已更新待办',
  'project.toggle': '已更新项目',
  'project.toggleChild': '已更新子项',
  'task.update': '已修改待办',
  'project.update': '已修改项目',
  'child.update': '已修改子项',
  'task.delete': '已删除待办',
  'project.delete': '已删除项目',
  'child.delete': '已删除子项',
  'trash.restore': '已恢复',
  'trash.delete': '已永久删除',
  'trash.empty': '已清空回收站',
  'group.add': '已新建分组',
  'group.rename': '已重命名分组',
  'group.delete': '已删除分组',
  'items.setOrder': '已调整顺序',
  'items.moveIntoProject': '已移入项目',
  'organize.apply': '已智能整理',
  'yesterday.apply': '已处理昨日待办',
  'clearCompleted': '已清空已完成事项',
  'reminder.set': '已设置提醒',
  'reminder.clear': '已清除提醒',
  'pomodoro.complete': '已完成番茄钟任务',
};

const UNDOABLE = new Set([
  'task.add', 'tasks.addMany', 'project.add', 'project.addChild',
  'task.toggle', 'project.toggle', 'project.toggleChild',
  'task.update', 'project.update', 'child.update',
  'task.delete', 'project.delete', 'child.delete',
  'trash.restore', 'trash.delete', 'trash.empty',
  'group.add', 'group.rename', 'group.delete',
  'items.setOrder', 'items.moveIntoProject',
  'organize.apply', 'yesterday.apply', 'clearCompleted',
  'reminder.set', 'reminder.clear',
]);

// 只有这些操作的提示条会出现在主窗口并附带"撤销"按钮
const TOAST_ACTIONS = new Set([
  'task.delete', 'project.delete', 'child.delete',
  'trash.restore', 'trash.delete', 'trash.empty',
  'group.delete', 'items.moveIntoProject',
  'organize.apply', 'yesterday.apply', 'clearCompleted',
]);

function clampMinutes(n, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(180, Math.max(1, Math.round(v)));
}

function normalizeRepeatInput(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = raw.type;
  if (!['daily', 'workdays', 'weekly', 'monthly'].includes(type)) return null;
  const time = /^\d{2}:\d{2}$/.test(String(raw.time || '')) ? String(raw.time) : '09:00';
  const out = { type, time };
  if (type === 'weekly') out.weekday = Math.min(7, Math.max(1, Number(raw.weekday) || 1));
  if (type === 'monthly') out.day = Math.min(31, Math.max(1, Number(raw.day) || 1));
  if (Number(raw.advanceMinutes) > 0) out.advanceMinutes = Math.round(Number(raw.advanceMinutes));
  return out;
}

function nextOrder(items) {
  let max = -1;
  for (const it of items) if (Number.isFinite(it.order) && it.order > max) max = it.order;
  return max + 1;
}

function findTask(state, id) {
  return state.tasks.find((t) => t.id === id) || null;
}

function findProject(state, id) {
  return state.projects.find((p) => p.id === id) || null;
}

function findGroup(state, id) {
  return state.groups.find((g) => g.id === id) || null;
}

function pushHistory(state, entry) {
  state.history.push({
    id: makeId('h'),
    refType: entry.refType,
    refId: entry.refId,
    projectId: entry.projectId || null,
    title: String(entry.title || ''),
    projectTitle: String(entry.projectTitle || ''),
    completedAt: entry.completedAt || Date.now(),
    via: entry.via === 'pomodoro' ? 'pomodoro' : 'todo',
  });
}

function removeHistory(state, refType, refId) {
  for (let i = state.history.length - 1; i >= 0; i -= 1) {
    const h = state.history[i];
    if (h.refType === refType && h.refId === refId) {
      state.history.splice(i, 1);
      return;
    }
  }
}

function stopPomodoroIfTask(state, taskId) {
  if (state.meta.pomodoro && state.meta.pomodoro.taskId === taskId) {
    state.meta.pomodoro = null;
  }
}

function completeTask(state, task, { via = 'todo', at = Date.now() } = {}) {
  task.completed = true;
  task.completedAt = at;
  task.completedVia = via === 'pomodoro' ? 'pomodoro' : 'todo';
  pushHistory(state, {
    refType: 'task',
    refId: task.id,
    title: task.title,
    completedAt: at,
    via: task.completedVia,
  });
  stopPomodoroIfTask(state, task.id);
}

function uncompleteTask(state, task) {
  task.completed = false;
  task.completedAt = null;
  task.completedVia = null;
  removeHistory(state, 'task', task.id);
}

function completeChild(state, project, child, { via = 'todo', at = Date.now() } = {}) {
  child.completed = true;
  child.completedAt = at;
  child.completedVia = via === 'pomodoro' ? 'pomodoro' : 'todo';
  pushHistory(state, {
    refType: 'child',
    refId: child.id,
    projectId: project.id,
    projectTitle: project.title,
    title: child.title,
    completedAt: at,
    via: child.completedVia,
  });
}

function uncompleteChild(state, project, child) {
  child.completed = false;
  child.completedAt = null;
  child.completedVia = null;
  removeHistory(state, 'child', child.id);
}

function archiveProject(state, project, { via = 'todo', at = Date.now() } = {}) {
  if (project.completed) return;
  for (const child of project.children) {
    if (!child.completed) completeChild(state, project, child, { via, at });
  }
  project.completed = true;
  project.completedAt = at;
  project.completedVia = via === 'pomodoro' ? 'pomodoro' : 'todo';
  pushHistory(state, {
    refType: 'project',
    refId: project.id,
    title: project.title,
    completedAt: at,
    via: project.completedVia,
  });
}

function unarchiveProject(state, project) {
  project.completed = false;
  project.completedAt = null;
  project.completedVia = null;
  removeHistory(state, 'project', project.id);
}

function locateReminderTarget(state, payload) {
  if (payload.kind === 'task') {
    const item = findTask(state, payload.id);
    return item ? { item } : { error: '待办不存在' };
  }
  if (payload.kind === 'child') {
    const project = findProject(state, payload.projectId);
    if (!project) return { error: '项目不存在' };
    const child = project.children.find((c) => c.id === (payload.childId || payload.id));
    return child ? { item: child, project } : { error: '子事项不存在' };
  }
  return { error: '未知的提醒对象' };
}

function normalizeTaskTitle(raw) {
  return String(raw === null || raw === undefined ? '' : raw).replace(/\r\n?/g, '\n').trim();
}

function applyAction(core, state, action, ctx) {
  const p = action.payload || {};
  const now = Date.now();

  switch (action.type) {
    case 'task.add': {
      const title = normalizeTaskTitle(p.title);
      if (!title) return { error: '待办内容不能为空' };
      let groupId = p.groupId && findGroup(state, p.groupId) ? p.groupId : null;
      const task = {
        id: makeId('t'),
        title,
        note: String(p.note || ''),
        completed: false,
        starred: Boolean(p.starred),
        createdAt: now,
        completedAt: null,
        completedVia: null,
        remindAt: null,
        repeat: null,
        remindQueue: [],
        reminderFiredAt: null,
        groupId,
        order: nextOrder(state.tasks.concat(state.projects)),
      };
      if (p.remindAt || p.repeat) {
        const repeat = normalizeRepeatInput(p.repeat);
        if (repeat) {
          task.repeat = repeat;
          const next = core.nlp.nextRepeatOccurrence(repeat, new Date(now));
          task.remindAt = next ? next.getTime() : null;
          task.remindQueue = [];
        } else if (Number.isFinite(Number(p.remindAt))) {
          task.remindAt = Number(p.remindAt);
          task.remindQueue = Array.isArray(p.remindQueue)
            ? p.remindQueue.filter((n) => Number.isFinite(Number(n))).map(Number).sort((a, b) => a - b)
            : [];
        }
      }
      state.tasks.push(task);
      return { label: '已添加待办', data: { id: task.id } };
    }

    case 'tasks.addMany': {
      const list = Array.isArray(p.items) ? p.items : [];
      const added = [];
      for (const raw of list) {
        const title = normalizeTaskTitle(typeof raw === 'string' ? raw : raw && raw.title);
        if (!title) continue;
        const task = {
          id: makeId('t'),
          title,
          note: String((raw && raw.note) || ''),
          completed: false,
          starred: false,
          createdAt: now,
          completedAt: null,
          completedVia: null,
          remindAt: null,
          repeat: null,
          remindQueue: [],
          reminderFiredAt: null,
          groupId: null,
          order: nextOrder(state.tasks.concat(state.projects)),
        };
        if (raw && typeof raw === 'object') {
          const repeat = normalizeRepeatInput(raw.repeat);
          if (repeat) {
            task.repeat = repeat;
            const next = core.nlp.nextRepeatOccurrence(repeat, new Date(now));
            task.remindAt = next ? next.getTime() : null;
          } else if (Number.isFinite(Number(raw.remindAt)) && Number(raw.remindAt) > 0) {
            task.remindAt = Number(raw.remindAt);
          }
        }
        state.tasks.push(task);
        added.push(task.id);
      }
      if (!added.length) return { error: '没有可添加的待办' };
      return { label: `已添加 ${added.length} 条待办`, data: { ids: added, count: added.length } };
    }

    case 'project.add': {
      const title = normalizeTaskTitle(p.title);
      if (!title) return { error: '项目名称不能为空' };
      const project = {
        id: makeId('p'),
        title,
        note: String(p.note || ''),
        starred: Boolean(p.starred),
        expanded: true,
        createdAt: now,
        completed: false,
        completedAt: null,
        completedVia: null,
        groupId: p.groupId && findGroup(state, p.groupId) ? p.groupId : null,
        order: nextOrder(state.tasks.concat(state.projects)),
        children: [],
      };
      const rawChildren = Array.isArray(p.children) ? p.children : [];
      for (const raw of rawChildren) {
        const childTitle = normalizeTaskTitle(typeof raw === 'string' ? raw : raw && raw.title);
        if (!childTitle) continue;
        const child = {
          id: makeId('c'),
          title: childTitle,
          note: '',
          completed: false,
          createdAt: now,
          completedAt: null,
          completedVia: null,
          remindAt: null,
          repeat: null,
          remindQueue: [],
          reminderFiredAt: null,
        };
        if (raw && typeof raw === 'object') {
          if (Number.isFinite(Number(raw.remindAt)) && Number(raw.remindAt) > 0) child.remindAt = Number(raw.remindAt);
          const repeat = normalizeRepeatInput(raw.repeat);
          if (repeat && !child.remindAt) {
            child.repeat = repeat;
            const next = core.nlp.nextRepeatOccurrence(repeat, new Date(now));
            child.remindAt = next ? next.getTime() : null;
          }
        }
        project.children.push(child);
      }
      state.projects.push(project);
      return { label: '已新建项目', data: { id: project.id } };
    }

    case 'project.addChild': {
      const project = findProject(state, p.projectId);
      if (!project) return { error: '项目不存在' };
      if (project.completed) return { error: '已完成的项目不能添加子项' };
      const title = normalizeTaskTitle(p.title);
      if (!title) return { error: '子事项内容不能为空' };
      const child = {
        id: makeId('c'),
        title,
        note: '',
        completed: false,
        createdAt: now,
        completedAt: null,
        completedVia: null,
        remindAt: null,
        repeat: null,
        remindQueue: [],
        reminderFiredAt: null,
      };
      const repeat = normalizeRepeatInput(p.repeat);
      if (repeat) {
        child.repeat = repeat;
        const next = core.nlp.nextRepeatOccurrence(repeat, new Date(now));
        child.remindAt = next ? next.getTime() : null;
      } else if (Number.isFinite(Number(p.remindAt)) && Number(p.remindAt) > 0) {
        child.remindAt = Number(p.remindAt);
      }
      project.children.push(child);
      project.expanded = true;
      return { label: '已添加子项', data: { id: child.id } };
    }

    case 'task.toggle': {
      const task = findTask(state, p.id);
      if (!task) return { error: '待办不存在' };
      if (task.completed) uncompleteTask(state, task);
      else completeTask(state, task, { via: p.via, at: Number.isFinite(p.at) ? p.at : now });
      return { label: task.completed ? '已完成待办' : '已恢复为未完成' };
    }

    case 'project.toggle': {
      const project = findProject(state, p.id);
      if (!project) return { error: '项目不存在' };
      if (project.completed) unarchiveProject(state, project);
      else archiveProject(state, project, { via: p.via, at: now });
      return { label: project.completed ? '已完成项目' : '已恢复项目为未完成' };
    }

    case 'project.toggleChild': {
      const project = findProject(state, p.projectId);
      if (!project) return { error: '项目不存在' };
      const child = project.children.find((c) => c.id === p.childId);
      if (!child) return { error: '子事项不存在' };
      let archived = false;
      if (child.completed) {
        uncompleteChild(state, project, child);
        if (project.completed) unarchiveProject(state, project);
      } else {
        completeChild(state, project, child, { via: p.via, at: now });
        if (!project.completed && project.children.length > 0 && project.children.every((c) => c.completed)) {
          archiveProject(state, project, { via: p.via, at: now });
          archived = true;
        }
      }
      return { label: archived ? '项目已全部完成并归档' : '已更新子项', data: { archived } };
    }

    case 'task.update': {
      const task = findTask(state, p.id);
      if (!task) return { error: '待办不存在' };
      const patch = p.patch || {};
      if ('title' in patch) {
        const title = normalizeTaskTitle(patch.title);
        if (!title) return { error: '待办内容不能为空' };
        task.title = title;
        if (state.meta.pomodoro && state.meta.pomodoro.taskId === task.id) state.meta.pomodoro.title = title;
      }
      if ('note' in patch) task.note = String(patch.note || '');
      if ('starred' in patch) task.starred = Boolean(patch.starred);
      if ('groupId' in patch) task.groupId = patch.groupId && findGroup(state, patch.groupId) ? patch.groupId : null;
      return {};
    }

    case 'project.update': {
      const project = findProject(state, p.id);
      if (!project) return { error: '项目不存在' };
      const patch = p.patch || {};
      if ('title' in patch) {
        const title = normalizeTaskTitle(patch.title);
        if (!title) return { error: '项目名称不能为空' };
        project.title = title;
      }
      if ('note' in patch) project.note = String(patch.note || '');
      if ('starred' in patch) project.starred = Boolean(patch.starred);
      if ('groupId' in patch) project.groupId = patch.groupId && findGroup(state, patch.groupId) ? patch.groupId : null;
      if ('expanded' in patch) project.expanded = Boolean(patch.expanded);
      return {};
    }

    case 'child.update': {
      const project = findProject(state, p.projectId);
      if (!project) return { error: '项目不存在' };
      const child = project.children.find((c) => c.id === p.childId);
      if (!child) return { error: '子事项不存在' };
      const patch = p.patch || {};
      if ('title' in patch) {
        const title = normalizeTaskTitle(patch.title);
        if (!title) return { error: '子事项内容不能为空' };
        child.title = title;
      }
      if ('note' in patch) child.note = String(patch.note || '');
      return {};
    }

    case 'task.delete': {
      const idx = state.tasks.findIndex((t) => t.id === p.id);
      if (idx < 0) return { error: '待办不存在' };
      const [task] = state.tasks.splice(idx, 1);
      state.trash.push({
        id: makeId('r'),
        itemType: 'task',
        item: task,
        deletedAt: now,
        origin: { groupId: task.groupId },
      });
      stopPomodoroIfTask(state, task.id);
      return { label: '已删除待办', data: { trashId: state.trash[state.trash.length - 1].id } };
    }

    case 'project.delete': {
      const idx = state.projects.findIndex((pr) => pr.id === p.id);
      if (idx < 0) return { error: '项目不存在' };
      const [project] = state.projects.splice(idx, 1);
      state.trash.push({
        id: makeId('r'),
        itemType: 'project',
        item: project,
        deletedAt: now,
        origin: { groupId: project.groupId },
      });
      if (state.meta.pomodoro) {
        const has = project.children.some((c) => c.id === state.meta.pomodoro.taskId) || project.id === state.meta.pomodoro.taskId;
        if (has) state.meta.pomodoro = null;
      }
      return { label: '已删除项目', data: { trashId: state.trash[state.trash.length - 1].id } };
    }

    case 'child.delete': {
      const project = findProject(state, p.projectId);
      if (!project) return { error: '项目不存在' };
      const idx = project.children.findIndex((c) => c.id === p.childId);
      if (idx < 0) return { error: '子事项不存在' };
      const [child] = project.children.splice(idx, 1);
      state.trash.push({
        id: makeId('r'),
        itemType: 'child',
        item: child,
        deletedAt: now,
        origin: { projectId: project.id, projectTitle: project.title, projectCompleted: project.completed },
      });
      return { label: '已删除子项', data: { trashId: state.trash[state.trash.length - 1].id } };
    }

    case 'trash.restore': {
      const idx = state.trash.findIndex((e) => e.id === p.trashId);
      if (idx < 0) return { error: '回收站中找不到该记录' };
      const entry = state.trash[idx];
      if (entry.itemType === 'task') {
        if (findTask(state, entry.item.id)) return { error: '该待办已存在' };
        const task = entry.item;
        task.groupId = task.groupId && findGroup(state, task.groupId) ? task.groupId : null;
        task.order = nextOrder(state.tasks.concat(state.projects));
        state.tasks.push(task);
      } else if (entry.itemType === 'project') {
        if (findProject(state, entry.item.id)) return { error: '该项目已存在' };
        const project = entry.item;
        project.groupId = project.groupId && findGroup(state, project.groupId) ? project.groupId : null;
        project.order = nextOrder(state.tasks.concat(state.projects));
        state.projects.push(project);
      } else if (entry.itemType === 'child') {
        const project = findProject(state, entry.origin && entry.origin.projectId);
        if (!project) return { error: '所属项目已被删除，请先恢复该项目' };
        if (project.children.some((c) => c.id === entry.item.id)) return { error: '该子事项已存在' };
        project.children.push(entry.item);
        project.expanded = true;
        if (project.completed && !entry.item.completed) unarchiveProject(state, project);
      }
      state.trash.splice(idx, 1);
      return { label: '已恢复', data: { itemType: entry.itemType } };
    }

    case 'trash.delete': {
      const idx = state.trash.findIndex((e) => e.id === p.trashId);
      if (idx < 0) return { error: '回收站中找不到该记录' };
      state.trash.splice(idx, 1);
      return { label: '已永久删除' };
    }

    case 'trash.empty': {
      if (!state.trash.length) return { error: '回收站已是空的' };
      state.trash = [];
      return { label: '已清空回收站' };
    }

    case 'group.add': {
      const name = String(p.name == null ? '' : p.name).trim();
      if (!name) return { error: '分组名称不能为空' };
      if (state.groups.some((g) => g.name === name)) return { error: '已存在同名分组' };
      const group = {
        id: makeId('g'),
        name,
        collapsed: false,
        order: nextOrder(state.groups),
        createdAt: now,
      };
      state.groups.push(group);
      return { label: '已新建分组', data: { id: group.id } };
    }

    case 'group.rename': {
      const group = findGroup(state, p.id);
      if (!group) return { error: '分组不存在' };
      const name = String(p.name == null ? '' : p.name).trim();
      if (!name) return { error: '分组名称不能为空' };
      if (state.groups.some((g) => g.id !== group.id && g.name === name)) return { error: '已存在同名分组' };
      group.name = name;
      return { label: '已重命名分组' };
    }

    case 'group.delete': {
      const group = findGroup(state, p.id);
      if (!group) return { error: '分组不存在' };
      state.groups = state.groups.filter((g) => g.id !== group.id);
      for (const t of state.tasks) if (t.groupId === group.id) t.groupId = null;
      for (const pr of state.projects) if (pr.groupId === group.id) pr.groupId = null;
      return { label: `已删除分组「${group.name}」，其中的事项已保留` };
    }

    case 'group.toggle': {
      const group = findGroup(state, p.id);
      if (!group) return { error: '分组不存在' };
      group.collapsed = typeof p.collapsed === 'boolean' ? p.collapsed : !group.collapsed;
      return {};
    }

    case 'project.expand': {
      const project = findProject(state, p.id);
      if (!project) return { error: '项目不存在' };
      project.expanded = typeof p.expanded === 'boolean' ? p.expanded : !project.expanded;
      return {};
    }

    case 'group.reorder': {
      const ids = Array.isArray(p.ids) ? p.ids : [];
      let order = 0;
      for (const id of ids) {
        const g = findGroup(state, id);
        if (g) g.order = order++;
      }
      for (const g of state.groups) {
        if (!ids.includes(g.id)) g.order = order++;
      }
      return { label: '已调整分组顺序' };
    }

    case 'items.setOrder': {
      const kind = p.kind === 'project' ? 'project' : 'task';
      const item = kind === 'project' ? findProject(state, p.id) : findTask(state, p.id);
      if (!item) return { error: '事项不存在' };
      const targetGroupId = p.targetGroupId && findGroup(state, p.targetGroupId) ? p.targetGroupId : null;
      item.groupId = targetGroupId;
      // 同分组内所有未完成的顶层事项（含被拖动项所在的目标范围）
      const scope = []
        .concat(state.tasks.map((t) => ({ kind: 'task', item: t })))
        .concat(state.projects.map((pr) => ({ kind: 'project', item: pr })))
        .filter((x) => !x.item.completed && (x.item.groupId || null) === targetGroupId && x.item.id !== item.id)
        .sort((a, b) => (a.item.order - b.item.order) || (a.item.createdAt - b.item.createdAt));
      let beforeItem = null;
      if (p.beforeId) {
        const found = scope.find((x) => x.item.id === p.beforeId && (!p.beforeKind || x.kind === p.beforeKind));
        if (found) beforeItem = found.item;
      }
      if (beforeItem) {
        // 插到目标项之前：取比目标项略小的序值，避免全量重排
        const prev = scope
          .filter((x) => x.item.order < beforeItem.order)
          .reduce((max, x) => Math.max(max, x.item.order), beforeItem.order - 2);
        item.order = (prev + beforeItem.order) / 2;
      } else {
        const maxOrder = scope.reduce((max, x) => Math.max(max, x.item.order), -1);
        item.order = maxOrder + 1;
      }
      return { label: '已调整顺序' };
    }

    case 'items.moveIntoProject': {
      const taskIdx = state.tasks.findIndex((t) => t.id === p.taskId);
      if (taskIdx < 0) return { error: '待办不存在' };
      const project = findProject(state, p.projectId);
      if (!project) return { error: '项目不存在' };
      if (project.completed) return { error: '已完成的项目不能移入待办' };
      const [task] = state.tasks.splice(taskIdx, 1);
      const child = {
        id: makeId('c'),
        title: task.title,
        note: task.note,
        completed: false,
        createdAt: task.createdAt,
        completedAt: null,
        completedVia: null,
        remindAt: task.remindAt,
        repeat: task.repeat,
        remindQueue: task.remindQueue || [],
        reminderFiredAt: task.reminderFiredAt,
      };
      project.children.push(child);
      project.expanded = true;
      stopPomodoroIfTask(state, task.id);
      return { label: '已移入项目', data: { childId: child.id, projectId: project.id } };
    }

    case 'reminder.set': {
      const located = locateReminderTarget(state, p);
      if (located.error) return { error: located.error };
      const item = located.item;
      const repeat = normalizeRepeatInput(p.repeat);
      if (repeat) {
        const next = Number.isFinite(Number(p.remindAt)) ? Number(p.remindAt) : (core.nlp.nextRepeatOccurrence(repeat, new Date(now)) || { getTime: () => null }).getTime();
        item.repeat = repeat;
        item.remindAt = next;
        item.remindQueue = [];
      } else {
        if (!Number.isFinite(Number(p.remindAt))) return { error: '提醒时间无效' };
        item.repeat = null;
        item.remindAt = Number(p.remindAt);
        item.remindQueue = Array.isArray(p.remindQueue)
          ? p.remindQueue.filter((n) => Number.isFinite(Number(n)) && Number(n) > item.remindAt).map(Number).sort((a, b) => a - b)
          : [];
      }
      item.reminderFiredAt = null;
      return { label: '已设置提醒' };
    }

    case 'reminder.clear': {
      const located = locateReminderTarget(state, p);
      if (located.error) return { error: located.error };
      const item = located.item;
      item.remindAt = null;
      item.repeat = null;
      item.remindQueue = [];
      item.reminderFiredAt = null;
      return { label: '已清除提醒' };
    }

    case 'reminder.fire': {
      const located = locateReminderTarget(state, p);
      if (located.error) return {};
      const item = located.item;
      if (!item.remindAt) return {};
      if (item.repeat) {
        const baseMs = Math.max(now, item.remindAt || now);
        const next = core.nlp.nextRepeatOccurrence(item.repeat, new Date(baseMs));
        item.remindAt = next ? next.getTime() : null;
      } else if (Array.isArray(item.remindQueue) && item.remindQueue.length) {
        item.remindAt = item.remindQueue.shift();
      } else {
        item.remindAt = null;
        item.reminderFiredAt = now;
      }
      return {};
    }

    case 'organize.apply': {
      const groups = Array.isArray(p.groups) ? p.groups : [];
      let moved = 0;
      for (const g of groups) {
        const name = String(g.name == null ? '' : g.name).trim();
        if (!name) continue;
        const keys = Array.isArray(g.itemKeys) ? g.itemKeys : [];
        if (!keys.length) continue;
        let group = g.existingId ? findGroup(state, g.existingId) : null;
        if (!group) group = state.groups.find((x) => x.name === name) || null;
        if (!group) {
          group = {
            id: makeId('g'),
            name,
            collapsed: false,
            order: nextOrder(state.groups),
            createdAt: now,
          };
          state.groups.push(group);
        }
        for (const key of keys) {
          const target = key.kind === 'project' ? findProject(state, key.id) : findTask(state, key.id);
          if (target && !target.completed) {
            target.groupId = group.id;
            moved += 1;
          }
        }
      }
      if (!moved) return { error: '没有可整理的待办' };
      return { label: `已智能整理 ${moved} 项`, data: { moved } };
    }

    case 'yesterday.apply': {
      const completeKeys = Array.isArray(p.completeKeys) ? p.completeKeys : [];
      const snoozeKeys = Array.isArray(p.snoozeKeys) ? p.snoozeKeys : [];
      for (const key of completeKeys) {
        const task = findTask(state, key.id);
        if (task && !task.completed) completeTask(state, task, { via: 'todo', at: now });
      }
      for (const key of snoozeKeys) {
        const task = findTask(state, key.id);
        if (task && !task.completed) task.createdAt = now;
      }
      state.meta.yesterdayReviewedFor = core.nlp.dateKey(now);
      return { label: '已处理昨日待办' };
    }

    case 'yesterday.dismiss': {
      state.meta.yesterdayReviewedFor = typeof p.dateKey === 'string' ? p.dateKey : core.nlp.dateKey(now);
      return {};
    }

    case 'clearCompleted': {
      const before = state.tasks.length + state.projects.length;
      state.tasks = state.tasks.filter((t) => !t.completed);
      state.projects = state.projects.filter((pr) => !pr.completed);
      const removed = before - state.tasks.length - state.projects.length;
      if (!removed) return { error: '没有已完成事项' };
      return { label: `已清空 ${removed} 项已完成事项`, data: { removed } };
    }

    case 'settings.update': {
      const patch = p.patch && typeof p.patch === 'object' ? p.patch : {};
      const merged = Object.assign({}, state.settings, patch);
      if (patch.autoStart === true) merged.autoStartHintDismissed = true;
      state.settings = normalizeSettings(merged);
      return { data: { changed: Object.keys(patch) } };
    }

    case 'pomodoro.start': {
      const task = findTask(state, p.taskId);
      if (!task) return { error: '待办不存在' };
      if (task.completed) return { error: '已完成的待办不能开启番茄钟' };
      const minutes = clampMinutes(p.minutes, state.settings.pomodoroDefaultMinutes || 25);
      state.meta.pomodoro = {
        taskId: task.id,
        title: task.title,
        durationMin: minutes,
        startedAt: now,
        endAt: now + minutes * 60000,
        status: 'running',
      };
      return { data: { pomodoro: state.meta.pomodoro } };
    }

    case 'pomodoro.stop': {
      state.meta.pomodoro = null;
      return {};
    }

    case 'pomodoro.finish': {
      if (state.meta.pomodoro && state.meta.pomodoro.status === 'running' && now >= state.meta.pomodoro.endAt) {
        state.meta.pomodoro.status = 'done';
      }
      return {};
    }

    case 'pomodoro.complete': {
      const pomo = state.meta.pomodoro;
      if (!pomo) return { error: '当前没有进行中的番茄钟' };
      const task = findTask(state, pomo.taskId);
      if (task && !task.completed) {
        completeTask(state, task, { via: 'pomodoro', at: now });
        state.meta.pomodoro = null;
        return { label: '已完成番茄钟任务' };
      }
      state.meta.pomodoro = null;
      return { label: '番茄钟已结束' };
    }

    case 'meta.quickReminderShown': {
      state.meta.lastQuickReminderAt = now;
      return {};
    }

    default:
      return { error: `未知操作：${action.type}` };
  }
}

/**
 * 极简事件发射器：替代 Node 的 events 模块，
 * 保证本包零依赖，可直接在浏览器 / 移动端 WebView 中打包使用。
 */
class TinyEmitter {
  constructor() {
    this._handlers = new Map();
  }

  on(event, listener) {
    if (!this._handlers.has(event)) this._handlers.set(event, []);
    this._handlers.get(event).push(listener);
    return this;
  }

  off(event, listener) {
    const list = this._handlers.get(event);
    if (!list) return this;
    const idx = list.indexOf(listener);
    if (idx >= 0) list.splice(idx, 1);
    return this;
  }

  emit(event, ...args) {
    const list = this._handlers.get(event);
    if (!list || !list.length) return false;
    for (const listener of list.slice()) listener(...args);
    return true;
  }
}

class Core extends TinyEmitter {
  /**
   * @param {object} options
   * @param {object} options.store 存储适配器：需实现 load() 与 save(state)，桌面端为文件实现，移动端可替换
   * @param {object} options.nlp   自然语言依赖：需实现 nextRepeatOccurrence(repeat, from) 与 dateKey(date)
   */
  constructor({ store, nlp }) {
    super();
    if (!store || typeof store.load !== 'function' || typeof store.save !== 'function') {
      throw new Error('Core 需要注入存储适配器 store（实现 load / save 接口）');
    }
    if (!nlp || typeof nlp.nextRepeatOccurrence !== 'function' || typeof nlp.dateKey !== 'function') {
      throw new Error('Core 需要注入 nlp 依赖（实现 nextRepeatOccurrence / dateKey 接口）');
    }
    this.store = store;
    this.nlp = nlp;
    this.state = defaultState();
    this.undoStack = [];
    this.loadInfo = null;
  }

  load() {
    const res = this.store.load();
    this.state = res.state;
    this.loadInfo = res;
    this._purgeExpiredTrash();
    this._saveNow();
    return res;
  }

  getState() {
    return this.state;
  }

  _saveNow() {
    try {
      this.store.save(this.state);
    } catch (err) {
      this.emit('save-error', err);
    }
  }

  _purgeExpiredTrash() {
    const now = Date.now();
    const before = this.state.trash.length;
    this.state.trash = this.state.trash.filter((e) => now - e.deletedAt <= TRASH_RETENTION_MS);
    return before !== this.state.trash.length;
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  undo() {
    const entry = this.undoStack.pop();
    if (!entry) return { ok: false, error: '没有可撤销的操作', state: this.state };
    this.state = entry.snapshot;
    this._saveNow();
    const payload = {
      ok: true,
      state: this.state,
      canUndo: this.canUndo(),
      undoLabel: entry.label,
      toast: `已撤销：${entry.label}`,
    };
    this.emit('state', this.state, { type: 'undo' });
    this.emit('event', { type: 'undo', label: entry.label });
    return payload;
  }

  /** 用外部状态替换当前状态（从备份恢复时使用），保留撤销入口 */
  replaceState(newState, { label = '已从备份恢复' } = {}) {
    const snapshot = structuredClone(this.state);
    this.undoStack.push({ snapshot, label });
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.state = normalizeState(newState);
    this._purgeExpiredTrash();
    this._saveNow();
    const payload = {
      ok: true,
      state: this.state,
      canUndo: this.canUndo(),
      undoLabel: label,
      toast: label,
    };
    this.emit('state', this.state, { type: 'replaceState' });
    return payload;
  }

  dispatch(action, { internal = false } = {}) {
    if (!action || typeof action.type !== 'string') {
      return { ok: false, error: '无效操作', state: this.state };
    }
    if (action.type === 'undo') return this.undo();

    const undoable = !internal && UNDOABLE.has(action.type);
    const snapshot = undoable ? structuredClone(this.state) : null;
    let backupPath = null;

    try {
      if (action.type === 'clearCompleted' && !internal && this.state.settings.keepBackupOnClear) {
        try {
          backupPath = this.store.snapshot('clear-done', this.state);
        } catch (err) {
          backupPath = null;
        }
      }
      const result = applyAction(this, this.state, action, { internal }) || {};
      if (result.error) {
        return { ok: false, error: result.error, state: this.state };
      }
      if (undoable) {
        this.undoStack.push({ snapshot, label: result.label || ACTION_LABELS[action.type] || '操作' });
        if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
      }
      this._purgeExpiredTrash();
      this._saveNow();
      const payload = {
        ok: true,
        state: this.state,
        canUndo: this.canUndo(),
        undoLabel: result.label || ACTION_LABELS[action.type] || '',
      };
      if (result.data) payload.data = result.data;
      if (result.label) payload.toast = result.label;
      if (backupPath) {
        payload.data = Object.assign({}, payload.data || {}, { backupPath });
      }
      this.emit('state', this.state, action);
      if (result.label && TOAST_ACTIONS.has(action.type) && !internal) {
        this.emit('event', { type: 'toast', message: result.label, undoable: undoable });
      }
      return payload;
    } catch (err) {
      this.emit('action-error', { action, error: err });
      return { ok: false, error: err && err.message ? err.message : String(err), state: this.state };
    }
  }
}

module.exports = { Core, ACTION_LABELS, UNDOABLE, TOAST_ACTIONS };
