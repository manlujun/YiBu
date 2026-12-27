/* 列表 HTML 渲染：待办（含分组与项目卡片）与已完成视图 */
import { ICONS, esc, dayLabel, doneDayLabel, formatClock, extractLinks } from './util.js';

const Nlp = window.YiBuNLP;

export function sortByDisplay(items) {
  return items.slice().sort((a, b) => (
    ((b.starred ? 1 : 0) - (a.starred ? 1 : 0)) ||
    ((a.order ?? 0) - (b.order ?? 0)) ||
    ((a.createdAt ?? 0) - (b.createdAt ?? 0))
  ));
}

function reminderChipHtml(item, refAttrs) {
  if (!item.remindAt && !item.repeat) return '';
  const now = Date.now();
  const label = item.repeat ? Nlp.describeRepeat(item.repeat) : Nlp.formatReminder(item.remindAt, null, now);
  const overdue = !item.completed && item.remindAt && item.remindAt <= now;
  const title = item.repeat
    ? `周期提醒：${Nlp.describeRepeat(item.repeat)}${item.repeat.advanceMinutes ? `（提前${item.repeat.advanceMinutes}分钟）` : ''}\n下一次：${Nlp.formatFullDateTime(item.remindAt)}`
    : `提醒时间：${Nlp.formatFullDateTime(item.remindAt)}`;
  return `<span class="chip ${overdue ? 'warn' : ''} clickable" data-action="remind" ${refAttrs} title="${esc(title)}">${item.repeat ? ICONS.repeat : ICONS.clock}<span>${esc(label)}</span></span>`;
}

function doneMetaHtml(item, refAttrs) {
  const parts = [];
  if (item.repeat) {
    const tip = `周期：${Nlp.describeRepeat(item.repeat)}\n创建：${Nlp.formatFullDateTime(item.createdAt)}\n完成：${Nlp.formatFullDateTime(item.completedAt)}`;
    parts.push(`<span class="chip muted" title="${esc(tip)}">${ICONS.repeat}<span>${esc(Nlp.describeRepeat(item.repeat))}</span></span>`);
  }
  if (item.completedAt) parts.push(`<span class="chip muted" title="${esc(Nlp.formatFullDateTime(item.completedAt))}">${esc(formatClock(item.completedAt))} 完成</span>`);
  if (item.completedVia === 'pomodoro') parts.push('<span class="chip" title="通过番茄钟完成">番茄钟</span>');
  void refAttrs;
  return parts.join('');
}

function linksHtml(item) {
  const links = extractLinks(`${item.title || ''}\n${item.note || ''}`);
  return links.map((l) => {
    const tip = l.kind === 'url' ? `打开链接：${l.value}` : `本地路径：${l.value}`;
    return `<span class="chip muted link-chip clickable" data-action="open-link" data-link-kind="${l.kind}" data-value="${esc(l.value)}" title="${esc(tip)}">${ICONS.link}<span>${esc(l.label)}</span></span>`;
  }).join('');
}

function notePreviewHtml(item, refAttrs) {
  if (!item.note) return '';
  return `<div class="row-note" data-action="note" ${refAttrs} title="点击编辑备注">${esc(item.note)}</div>`;
}

function editingTextarea(kind, value, attrs) {
  return `<textarea class="inline-edit" rows="1" data-inline-edit="${kind}" ${attrs} spellcheck="false">${esc(value)}</textarea>`;
}

function titleHtml({ kind, item, ui, attrs }) {
  const isEditing = ui.editing && ui.editing.kind === kind && ui.editing.id === item.id &&
    (kind !== 'child' || ui.editing.projectId === (attrs.projectId || ui.editing.projectId));
  const cls = kind === 'child' ? 'child-title' : 'row-title';
  if (isEditing) {
    return editingTextarea(kind, ui.editing.draft !== undefined ? ui.editing.draft : item.title, `data-project-id="${esc(ui.editing.projectId || '')}" data-item-id="${esc(item.id)}"`);
  }
  return `<div class="${cls}" data-action="edit" data-kind="${kind}" data-id="${esc(item.id)}" ${attrs.editAttrs || ''}>${esc(item.title)}</div>`;
}

function taskRowHtml(task, state, ui, { done = false } = {}) {
  const refAttrs = `data-kind="task" data-id="${esc(task.id)}"`;
  const title = titleHtml({ kind: 'task', item: task, ui, attrs: {} });
  const metaChips = [];
  if (done) {
    const doneMeta = doneMetaHtml(task, refAttrs);
    if (doneMeta) metaChips.push(doneMeta);
  } else {
    const rc = reminderChipHtml(task, refAttrs);
    if (rc) metaChips.push(rc);
  }
  const links = linksHtml(task);
  if (links) metaChips.push(links);
  const note = notePreviewHtml(task, refAttrs);
  const meta = metaChips.length ? `<div class="row-meta">${metaChips.join('')}</div>` : '';

  let actions;
  if (done) {
    actions = `
      <button class="row-btn undo-btn" data-action="toggle" ${refAttrs} title="撤销完成">撤销</button>
      <button class="row-btn more" data-action="more" ${refAttrs} title="更多">${ICONS.dots}</button>`;
  } else {
    const pomoBtn = state.settings.convenientPomodoro
      ? `<button class="row-btn pomo" data-action="pomodoro" ${refAttrs} title="番茄钟（${state.settings.pomodoroDefaultMinutes} 分钟）">${ICONS.timer}</button>`
      : '';
    actions = `
      ${pomoBtn}
      <button class="row-btn star ${ui.starPopKey === `task:${task.id}` ? 'pop' : ''}" data-action="star" ${refAttrs} aria-pressed="${task.starred ? 'true' : 'false'}" title="${task.starred ? '取消星标' : '设为星标'}">${task.starred ? ICONS.starFilled : ICONS.starOutline}</button>
      <button class="row-btn" data-action="remind" ${refAttrs} title="设置时间提醒">${ICONS.clock}</button>
      <button class="row-btn more" data-action="more" ${refAttrs} title="更多">${ICONS.dots}</button>`;
  }

  const cls = ['row', 'task-row'];
  if (done) cls.push('done-row', 'is-done');
  if (task.starred && !done) cls.push('is-starred');
  if (ui.highlightKey === `task:${task.id}`) cls.push('flash');

  return `
    <div class="${cls.join(' ')}" data-kind="task" data-id="${esc(task.id)}" draggable="${done ? 'false' : 'true'}">
      <button class="check" role="checkbox" aria-checked="${task.completed ? 'true' : 'false'}" data-action="toggle" ${refAttrs} title="${task.completed ? '标记为未完成' : '完成待办'}">${ICONS.check}</button>
      <div class="row-main">
        ${title}
        ${note}
        ${meta}
      </div>
      <div class="row-actions">${actions}</div>
    </div>`;
}

function childRowHtml(project, child, ui, { done = false } = {}) {
  const refAttrs = `data-kind="child" data-id="${esc(child.id)}" data-project-id="${esc(project.id)}"`;
  const isEditing = ui.editing && ui.editing.kind === 'child' && ui.editing.id === child.id && ui.editing.projectId === project.id;
  const title = isEditing
    ? editingTextarea('child', ui.editing.draft !== undefined ? ui.editing.draft : child.title, `data-project-id="${esc(project.id)}" data-item-id="${esc(child.id)}"`)
    : `<div class="child-title" data-action="edit" data-kind="child" data-id="${esc(child.id)}" data-project-id="${esc(project.id)}">${esc(child.title)}</div>`;
  const metaChips = [];
  if (done) {
    const dm = doneMetaHtml(child, refAttrs);
    if (dm) metaChips.push(dm);
  } else {
    const rc = reminderChipHtml(child, refAttrs);
    if (rc) metaChips.push(rc);
  }
  const links = linksHtml(child);
  if (links) metaChips.push(links);
  const note = notePreviewHtml(child, refAttrs);
  const meta = metaChips.length ? `<div class="row-meta">${metaChips.join('')}</div>` : '';
  const actions = done
    ? `<button class="row-btn more" data-action="more" ${refAttrs} title="更多">${ICONS.dots}</button>`
    : `
      <button class="row-btn" data-action="remind" ${refAttrs} title="设置时间提醒">${ICONS.clock}</button>
      <button class="row-btn more" data-action="more" ${refAttrs} title="更多">${ICONS.dots}</button>`;
  const cls = ['child-row'];
  if (child.completed || done) cls.push('is-done');
  if (ui.highlightKey === `child:${child.id}`) cls.push('flash');
  return `
    <div class="${cls.join(' ')}" data-kind="child" data-id="${esc(child.id)}" data-project-id="${esc(project.id)}">
      <button class="check sm" role="checkbox" aria-checked="${child.completed ? 'true' : 'false'}" data-action="toggle-child" ${refAttrs} title="${child.completed ? '标记为未完成' : '完成子事项'}">${ICONS.check}</button>
      <div class="row-main">
        ${title}
        ${note}
        ${meta}
      </div>
      <div class="row-actions">${actions}</div>
    </div>`;
}

function projectCardHtml(project, state, ui, { done = false } = {}) {
  const refAttrs = `data-kind="project" data-id="${esc(project.id)}"`;
  const total = project.children.length;
  const doneCount = project.children.filter((c) => c.completed).length;
  const isEditingTitle = ui.editing && ui.editing.kind === 'project' && ui.editing.id === project.id;
  const title = isEditingTitle
    ? editingTextarea('project', ui.editing.draft !== undefined ? ui.editing.draft : project.title, `data-item-id="${esc(project.id)}"`)
    : `<div class="row-title" data-action="edit" data-kind="project" data-id="${esc(project.id)}">${esc(project.title)}</div>`;

  const metaChips = [];
  if (done) {
    const dm = doneMetaHtml(project, refAttrs);
    if (dm) metaChips.push(dm);
  }
  const links = linksHtml(project);
  if (links) metaChips.push(links);
  const note = notePreviewHtml(project, refAttrs);
  const meta = metaChips.length ? `<div class="row-meta">${metaChips.join('')}</div>` : '';

  let actions;
  if (done) {
    actions = `
      <button class="row-btn undo-btn" data-action="toggle" ${refAttrs} title="撤销完成">撤销</button>
      <button class="row-btn more" data-action="more" ${refAttrs} title="更多">${ICONS.dots}</button>`;
  } else {
    actions = `
      <button class="row-btn" data-action="sticky" ${refAttrs} title="悬浮到桌面">${ICONS.pin}</button>
      <button class="row-btn star ${ui.starPopKey === `project:${project.id}` ? 'pop' : ''}" data-action="star" ${refAttrs} aria-pressed="${project.starred ? 'true' : 'false'}" title="${project.starred ? '取消星标' : '设为星标'}">${project.starred ? ICONS.starFilled : ICONS.starOutline}</button>
      <button class="row-btn more" data-action="more" ${refAttrs} title="更多">${ICONS.dots}</button>`;
  }

  const childrenHtml = project.children.map((c) => childRowHtml(project, c, ui, { done })).join('');
  let addRow = '';
  if (!done) {
    const isAdding = ui.addingChild === project.id;
    addRow = isAdding
      ? `<div class="add-child-row"><div class="add-child-composer"><input type="text" data-add-child-input="${esc(project.id)}" placeholder="输入子待办后回车…" maxlength="200" spellcheck="false"><button data-add-child-submit="${esc(project.id)}">添加</button></div></div>`
      : `<div class="add-child-row"><button class="add-child-btn" data-action="add-child" ${refAttrs}>+ 添加子项</button></div>`;
  }

  const classes = ['project-card'];
  if (project.expanded) classes.push('is-expanded');
  if (!done && project.starred) classes.push('is-starred');
  if (ui.highlightKey === `project:${project.id}`) classes.push('flash');
  if (done) classes.push('done-row');

  return `
    <div class="${classes.join(' ')}" data-kind="project" data-id="${esc(project.id)}" draggable="${done ? 'false' : 'true'}">
      <div class="row project-head" data-project-head="${esc(project.id)}">
        <button class="check" role="checkbox" aria-checked="${project.completed ? 'true' : 'false'}" data-action="toggle" ${refAttrs} title="${project.completed ? '恢复项目为未完成' : '完成整个项目'}">${ICONS.check}</button>
        <button class="expand-btn" data-action="expand" ${refAttrs} title="${project.expanded ? '收起子事项' : '展开子事项'}">${ICONS.chevronDown}</button>
        <div class="row-main">
          ${title}
          ${note}
          ${meta}
        </div>
        <span class="progress" title="已完成 ${doneCount}/${total}">${doneCount}/${total}</span>
        <div class="row-actions">${actions}</div>
      </div>
      <div class="children">
        ${childrenHtml}
        ${addRow}
      </div>
    </div>`;
}

function emptyTodoHtml(state) {
  const total = state.tasks.length + state.projects.length + state.history.length;
  if (total === 0) {
    return `
      <div class="list-empty">
        <div class="empty-icon">${ICONS.check}</div>
        <strong>从一件小事开始</strong>
        在下方输入框记下第一件事。<br>试试输入「明天下午3点开会」或「30分钟后喝水」，<br>会自动识别时间并设好提醒。
      </div>`;
  }
  return `
    <div class="list-empty">
      <div class="empty-icon">${ICONS.check}</div>
      <strong>太棒了，当前待办已全部完成！</strong>
      切到「已完成」看看本周成果，或在下方再记一条。
    </div>`;
}

/** 渲染待办列表（含分组） */
export function renderTodoList(state, ui) {
  const groups = state.groups.slice().sort((a, b) => (a.order - b.order) || (a.createdAt - b.createdAt));
  const incompleteTasks = state.tasks.filter((t) => !t.completed);
  const incompleteProjects = state.projects.filter((p) => !p.completed);

  if (!groups.length) {
    if (!incompleteTasks.length && !incompleteProjects.length) return emptyTodoHtml(state);
    const items = sortByDisplay(
      incompleteTasks.map((t) => ({ kind: 'task', item: t })).concat(incompleteProjects.map((p) => ({ kind: 'project', item: p })))
    );
    return items.map((x) => (x.kind === 'task' ? taskRowHtml(x.item, state, ui) : projectCardHtml(x.item, state, ui))).join('');
  }

  const parts = [];
  for (const g of groups) {
    const tasks = sortByDisplay(incompleteTasks.filter((t) => t.groupId === g.id));
    const projects = sortByDisplay(incompleteProjects.filter((p) => p.groupId === g.id));
    const items = sortByDisplay(tasks.map((t) => ({ kind: 'task', item: t })).concat(projects.map((p) => ({ kind: 'project', item: p }))));
    const count = items.length;
    const body = items.length
      ? items.map((x) => (x.kind === 'task' ? taskRowHtml(x.item, state, ui) : projectCardHtml(x.item, state, ui))).join('')
      : '<div class="group-empty">拖动待办或项目到这里</div>';
    parts.push(`
      <section class="group-section ${g.collapsed ? 'is-collapsed' : ''}" data-group-id="${esc(g.id)}">
        <header class="group-header" draggable="true" data-drag-kind="group" data-group-id="${esc(g.id)}">
          <button class="group-chevron" data-action="toggle-group" data-group-id="${esc(g.id)}" title="${g.collapsed ? '展开分组' : '折叠分组'}">${ICONS.chevronDown}</button>
          <span class="group-name" data-action="rename-group" data-group-id="${esc(g.id)}" title="双击重命名分组">${esc(g.name)}</span>
          <span class="group-count">${count}</span>
          <span class="group-spacer"></span>
          <button class="group-del" data-action="delete-group" data-group-id="${esc(g.id)}" title="删除分组（保留其中的事项）">${ICONS.close}</button>
        </header>
        <div class="group-body" data-drop-group="${esc(g.id)}">${body}</div>
      </section>`);
  }

  // 未分组区域
  const ungroupedTasks = sortByDisplay(incompleteTasks.filter((t) => !t.groupId));
  const ungroupedProjects = sortByDisplay(incompleteProjects.filter((p) => !p.groupId));
  const ungroupedItems = sortByDisplay(
    ungroupedTasks.map((t) => ({ kind: 'task', item: t })).concat(ungroupedProjects.map((p) => ({ kind: 'project', item: p })))
  );
  const ungroupedBody = ungroupedItems.length
    ? ungroupedItems.map((x) => (x.kind === 'task' ? taskRowHtml(x.item, state, ui) : projectCardHtml(x.item, state, ui))).join('')
    : '<div class="group-empty">拖动待办到这里可移出分组</div>';
  parts.push(`
    <section class="group-section group-ungrouped" data-group-id="">
      <div class="group-ungrouped-header"><span>未分组</span><span class="group-count">${ungroupedItems.length}</span></div>
      <div class="group-body" data-drop-group="">${ungroupedBody}</div>
    </section>`);
  return parts.join('');
}

/** 渲染已完成列表（按完成日期分组） */
export function renderDoneList(state, ui) {
  const doneTasks = state.tasks.filter((t) => t.completed);
  const doneProjects = state.projects.filter((p) => p.completed);
  const entries = doneTasks.map((t) => ({ kind: 'task', item: t, at: t.completedAt || t.createdAt }))
    .concat(doneProjects.map((p) => ({ kind: 'project', item: p, at: p.completedAt || p.createdAt })))
    .sort((a, b) => b.at - a.at);
  if (!entries.length) {
    return `
      <div class="list-empty">
        <div class="empty-icon">${ICONS.chart}</div>
        <strong>暂无已完成事项</strong>
        勾选左侧待办即可在这里留下记录，按时间回顾每一步。
      </div>`;
  }
  const parts = [];
  let lastDay = null;
  for (const entry of entries) {
    const day = doneDayLabel(entry.at, Date.now());
    if (day !== lastDay) {
      lastDay = day;
      parts.push(`<div class="done-day">${esc(day)}</div>`);
    }
    parts.push(entry.kind === 'task' ? taskRowHtml(entry.item, state, ui, { done: true }) : projectCardHtml(entry.item, state, ui, { done: true }));
  }
  return parts.join('');
}

export { taskRowHtml, projectCardHtml, childRowHtml, reminderChipHtml };
