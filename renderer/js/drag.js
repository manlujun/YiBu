/* 列表拖拽：任务/项目排序、拖入分组、拖入项目成为子事项、分组排序、项目拖出窗口变悬浮便签 */
import { projectCardHtml } from './list.js';

export function bindDragAndDrop(listEl, app) {
  let drag = null;
  let dropPlan = null;
  let dropped = false;
  let lastDragEndAt = 0;

  function clearVisual() {
    listEl.querySelectorAll('.is-dragging, .drop-before, .drop-after, .drop-into, .drag-over').forEach((el) => {
      el.classList.remove('is-dragging', 'drop-before', 'drop-after', 'drop-into', 'drag-over');
    });
  }

  function groupOfRow(el) {
    const section = el.closest('.group-section');
    if (!section) return null;
    return section.dataset.groupId || null;
  }

  function nextSiblingTarget(row) {
    // 在同一容器内找到下一个同级任务/项目行
    const parent = row.parentElement;
    if (!parent) return null;
    let cur = row.nextElementSibling;
    while (cur) {
      if (cur.matches('.row.task-row, .project-card')) {
        return { beforeId: cur.dataset.id, beforeKind: cur.dataset.kind };
      }
      if (cur.matches('.group-empty, .add-child-row')) break;
      cur = cur.nextElementSibling;
    }
    return null;
  }

  function computePlan(e) {
    if (!drag) return null;
    const target = e.target instanceof Element ? e.target : null;
    if (!target || !listEl.contains(target)) return null;
    const state = app.getState();

    if (drag.kind === 'group') {
      const section = target.closest('.group-section');
      if (!section) return null;
      const gid = section.dataset.groupId;
      if (!gid || gid === drag.id) return null;
      const rect = section.getBoundingClientRect();
      const after = e.clientY > rect.top + Math.min(rect.height / 2, 24);
      const groups = state.groups.slice().sort((a, b) => (a.order - b.order) || (a.createdAt - b.createdAt)).map((g) => g.id).filter((id) => id !== drag.id);
      const idx = groups.indexOf(gid);
      if (idx < 0) return null;
      groups.splice(after ? idx + 1 : idx, 0, drag.id);
      return { type: 'group-reorder', ids: groups, visual: { el: section, cls: after ? 'drop-after' : 'drop-before' } };
    }

    if (drag.kind === 'task' || drag.kind === 'project') {
      const card = target.closest('.project-card');
      if (card) {
        const pid = card.dataset.id;
        if (drag.kind === 'task') {
          if (!app.getState().projects.some((p) => p.id === pid && !p.completed)) return null;
          return { type: 'move-into-project', taskId: drag.id, projectId: pid, visual: { el: card, cls: 'drop-into' } };
        }
        // 拖动项目：在项目之间排序
        if (pid === drag.id) return null;
        const imposter = card.querySelector('.row.project-head');
        if (imposter && imposter.contains(target)) {
          // 允许用项目头作为排序目标
        }
        const rect = card.getBoundingClientRect();
        const after = e.clientY > rect.top + Math.min(rect.height / 2, 36);
        let beforeId;
        let beforeKind;
        if (after) {
          const next = card.nextElementSibling;
          if (next && next.matches('.row.task-row, .project-card')) {
            beforeId = next.dataset.id;
            beforeKind = next.dataset.kind;
          } else {
            beforeId = null;
            beforeKind = undefined;
          }
        } else {
          beforeId = pid;
          beforeKind = 'project';
        }
        return {
          type: 'set-order',
          kind: 'project',
          id: drag.id,
          targetGroupId: groupOfRow(card),
          beforeId,
          beforeKind,
          visual: { el: card, cls: after ? 'drop-after' : 'drop-before' },
        };
      }

      const section = target.closest('.group-section');
      const row = target.closest('.row.task-row');
      if (row) {
        const rid = row.dataset.id;
        if (drag.kind === 'task' && rid === drag.id) return null;
        const rect = row.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        let beforeId;
        let beforeKind;
        if (after) {
          const next = row.nextElementSibling;
          if (next && next.matches('.row.task-row, .project-card')) {
            beforeId = next.dataset.id;
            beforeKind = next.dataset.kind;
          } else {
            beforeId = null;
            beforeKind = undefined;
          }
        } else {
          beforeId = rid;
          beforeKind = 'task';
        }
        return {
          type: 'set-order',
          kind: drag.kind,
          id: drag.id,
          targetGroupId: groupOfRow(row),
          beforeId,
          beforeKind,
          visual: { el: row, cls: after ? 'drop-after' : 'drop-before' },
        };
      }

      if (section) {
        return {
          type: 'set-order',
          kind: drag.kind,
          id: drag.id,
          targetGroupId: section.dataset.groupId || null,
          beforeId: null,
          beforeKind: undefined,
          visual: { el: section, cls: 'drag-over' },
        };
      }
      // 拖到列表空白区域：追加到未分组末尾（仅在存在分组时）
      if (state.groups.length > 0) {
        return { type: 'set-order', kind: drag.kind, id: drag.id, targetGroupId: null, beforeId: null, beforeKind: undefined, visual: null };
      }
    }
    return null;
  }

  listEl.addEventListener('dragstart', (e) => {
    if (app.isEditing() || app.isModalOpen()) {
      e.preventDefault();
      return;
    }
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const groupHeader = target.closest('.group-header[draggable="true"]');
    if (groupHeader) {
      const gid = groupHeader.dataset.groupId;
      if (!gid) { e.preventDefault(); return; }
      drag = { kind: 'group', id: gid };
      groupHeader.classList.add('is-dragging');
    } else {
      const row = target.closest('[draggable="true"]');
      if (!row) return;
      const kind = row.dataset.kind;
      if ((kind !== 'task' && kind !== 'project') || !row.dataset.id) return;
      // 子事项不参与拖拽
      if (target.closest('.child-row') && kind === 'project') {
        // 允许从项目卡片空白处拖动
      }
      drag = { kind, id: row.dataset.id };
      row.classList.add('is-dragging');
    }
    dropped = false;
    dropPlan = null;
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', `${drag.kind}:${drag.id}`);
    } catch (err) {
      // 忽略
    }
  });

  listEl.addEventListener('dragover', (e) => {
    if (!drag) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const plan = computePlan(e);
    if (!plan) {
      if (dropPlan) {
        clearVisual();
        listEl.querySelector(`[data-kind="${drag.kind}"][data-id="${CSS.escape(drag.id)}"], .group-header[data-group-id="${CSS.escape(drag.id)}"]`)?.classList.add('is-dragging');
      }
      dropPlan = null;
      return;
    }
    clearVisual();
    // 保持拖动源样式
    const source = drag.kind === 'group'
      ? listEl.querySelector(`.group-header[data-group-id="${CSS.escape(drag.id)}"]`)
      : listEl.querySelector(`[data-kind="${drag.kind}"][data-id="${CSS.escape(drag.id)}"]`);
    if (source) source.classList.add('is-dragging');
    if (plan.visual) plan.visual.el.classList.add(plan.visual.cls);
    dropPlan = plan;
  });

  listEl.addEventListener('drop', async (e) => {
    if (!drag) return;
    e.preventDefault();
    const plan = dropPlan || computePlan(e);
    dropped = true;
    const currentDrag = drag;
    cleanup();
    if (!plan) return;
    if (plan.type === 'group-reorder') {
      await app.dispatch({ type: 'group.reorder', payload: { ids: plan.ids } });
    } else if (plan.type === 'move-into-project') {
      await app.dispatch({ type: 'items.moveIntoProject', payload: { taskId: plan.taskId, projectId: plan.projectId } });
    } else if (plan.type === 'set-order') {
      await app.dispatch({
        type: 'items.setOrder',
        payload: { kind: plan.kind, id: plan.id, targetGroupId: plan.targetGroupId, beforeId: plan.beforeId || null, beforeKind: plan.beforeKind },
      });
    }
    void currentDrag;
  });

  listEl.addEventListener('dragend', async (e) => {
    if (!drag) return;
    const currentDrag = drag;
    const wasDropped = dropped;
    cleanup();
    lastDragEndAt = Date.now();
    if (wasDropped) return;
    if (currentDrag.kind === 'project') {
      const x = e.clientX;
      const y = e.clientY;
      const outside = x <= 1 || y <= 1 || x >= window.innerWidth - 1 || y >= window.innerHeight - 1;
      if (outside) {
        const res = await app.api.win.openSticky(currentDrag.id);
        if (res && res.ok) app.showSnackbar('项目已悬浮到桌面');
        else if (res && res.error) app.showSnackbar(res.error);
      }
    }
  });

  function cleanup() {
    drag = null;
    dropPlan = null;
    dropped = false;
    clearVisual();
  }

  // 阻止拖拽经过列表外区域时的默认行为
  listEl.addEventListener('dragleave', (e) => {
    if (!drag) return;
    if (e.relatedTarget && listEl.contains(e.relatedTarget)) return;
    clearVisual();
    const source = drag.kind === 'group'
      ? listEl.querySelector(`.group-header[data-group-id="${CSS.escape(drag.id)}"]`)
      : listEl.querySelector(`[data-kind="${drag.kind}"][data-id="${CSS.escape(drag.id)}"]`);
    if (source) source.classList.add('is-dragging');
    dropPlan = null;
  });

  void projectCardHtml;
  void lastDragEndAt;
}
