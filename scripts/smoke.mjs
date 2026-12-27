import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yibu-smoke-'));
const outDir = path.join(root, 'tmp', 'smoke');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const app = await electron.launch({
  args: [root],
  env: { ...process.env, YIBU_DATA_DIR: dataDir, YIBU_NO_NOTIFY: '1' },
  timeout: 60000,
});
app.process().stdout?.on('data', (d) => process.stdout.write(`[main] ${d}`));
app.process().stderr?.on('data', (d) => process.stderr.write(`[err] ${d}`));

const logs = [];
async function getPage(fragment, timeout = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    for (const w of app.windows()) {
      if (w.url().includes(fragment)) return w;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`未找到窗口: ${fragment}`);
}

function attach(page, name) {
  page.setDefaultTimeout(8000);
  page.on('console', (m) => logs.push(`[${name}:${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[${name}:pageerror] ${e.message}`));
}

const shot = async (page, name) => {
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const step = (s) => console.log(`[step] ${s}`);
try {
  step('启动主窗口');
  const main = await getPage('renderer/index.html');
  attach(main, 'main');
  await main.waitForSelector('#list', { timeout: 15000 });
  await sleep(800);
  await shot(main, '01-empty');

  step('添加待办');
  // 通过输入框添加多条（含自然语言提醒）
  const add = async (text) => {
    await main.fill('#composerInput', text);
    await sleep(150);
    await main.press('#composerInput', 'Enter');
    await sleep(200);
  };
  await main.fill('#composerInput', '明天下午3点开会');
  await sleep(300);
  const chipText = await main.textContent('#composerChips');
  console.log('NL 标签预览:', chipText.replace(/\s+/g, ' ').trim());
  await shot(main, '02-nl-preview');
  await main.click('#composerSubmit');
  await sleep(250);
  await add('30分钟后喝水');
  await add('把今天的项目，变成下一步');
  await add('练习 20 分钟英语口语');
  await add('晚饭后出去散步半小时，顺便去快递站把快递取回来');
  await add('给绿植浇水');
  await add('买菜和牛奶');
  await add('每周一上午9点开例会');
  await add('每月5号上午10点交房租');
  await add('回复客户产品咨询邮件');
  await add('整理本周工作复盘');

  // 星标第一条
  const firstStar = main.locator('.task-row .row-btn.star').first();
  await main.hover('.task-row');
  await firstStar.click();
  await sleep(200);

  step('添加项目');
  // 添加项目
  await main.click('#btnAddMenu');
  await sleep(150);
  await shot(main, '03-add-menu');
  await main.click('.menu-item:has-text("新建项目")');
  await main.fill('#composerInput', '周末短途旅行，去海边走走');
  await main.press('#composerInput', 'Enter');
  await sleep(250);

  // 项目里添加子项
  const projectCard = main.locator('.project-card').first();
  await projectCard.locator('[data-action="add-child"]').click();
  await sleep(150);
  const addChildInput = main.locator('[data-add-child-input]').first();
  await addChildInput.fill('身份证');
  await addChildInput.press('Enter');
  await sleep(200);
  await main.locator('[data-add-child-input]').first().fill('预订酒店');
  await main.locator('[data-add-child-input]').first().press('Enter');
  await sleep(200);
  await main.locator('[data-add-child-input]').first().fill('充电器');
  await main.locator('[data-add-child-input]').first().press('Enter');
  await sleep(250);
  await main.keyboard.press('Escape');
  await sleep(150);

  // 完成两条
  const checkboxes = main.locator('.task-row .check');
  await checkboxes.nth(0).click();
  await sleep(180);
  await main.locator('.task-row .check').nth(0).click();
  await sleep(250);
  await shot(main, '04-todo-list');

  step('已完成视图');
  // 切换已完成
  await main.click('.tab[data-tab="done"]');
  await sleep(300);
  await shot(main, '05-done-list');

  step('每周回顾');
  // 每周回顾
  await main.click('#btnReview');
  await sleep(350);
  await shot(main, '06-review');
  await main.keyboard.press('Escape');
  await sleep(200);

  step('智能整理');
  // 回到待办，智能整理
  await main.click('.tab[data-tab="todo"]');
  await sleep(250);
  await main.click('#btnOrganize');
  await sleep(350);
  await shot(main, '07-organize');
  await main.click('#orgApply');
  await sleep(400);
  await shot(main, '08-organized');
  await main.keyboard.press('Escape');
  await sleep(200);

  step('提醒弹窗');
  // 提醒弹窗
  await main.locator('.task-row [data-action="remind"]').first().click({ force: true });
  await sleep(350);
  await shot(main, '09-reminder-picker');
  await main.keyboard.press('Escape');
  await sleep(200);

  step('设置各标签页');
  // 设置各标签页
  await main.click('#btnSettings');
  await sleep(350);
  await shot(main, '10-settings-appearance');
  await main.click('[data-stab="todo"]');
  await sleep(200);
  await shot(main, '11-settings-todo');
  await main.click('[data-stab="window"]');
  await sleep(200);
  await shot(main, '12-settings-window');
  await main.click('[data-stab="advanced"]');
  await sleep(200);
  await shot(main, '13-settings-advanced');
  await main.click('[data-stab="about"]');
  await sleep(200);
  await shot(main, '14-settings-about');
  await main.keyboard.press('Escape');
  await sleep(250);

  step('主题切换');
  // 切换浅色主题测试
  await main.click('#btnSettings');
  await sleep(250);
  await main.click('[data-theme-set="light"]');
  await sleep(350);
  await shot(main, '15-light-theme-settings');
  await main.keyboard.press('Escape');
  await sleep(250);
  await shot(main, '16-light-theme-main');
  await main.click('#btnSettings');
  await sleep(250);
  await main.click('[data-theme-set="paper"]');
  await sleep(300);
  await main.keyboard.press('Escape');
  await sleep(250);
  await shot(main, '17-paper-theme-main');
  // 恢复深色
  await main.click('#btnSettings');
  await sleep(200);
  await main.click('[data-theme-set="dark"]');
  await sleep(250);
  await main.keyboard.press('Escape');
  await sleep(200);

  step('搜索');
  // 搜索
  await main.keyboard.press('Control+f');
  await sleep(300);
  await main.fill('#searchInput', '会议');
  await sleep(250);
  await shot(main, '18-search');
  await main.keyboard.press('Escape');
  await sleep(200);

  step('快速记录窗口');
  // 快速记录窗口
  await main.evaluate(() => window.yibu.quick.show());
  await sleep(600);
  const quick = await getPage('renderer/quick.html');
  attach(quick, 'quick');
  await quick.waitForTimeout(300);
  await quick.fill('#input', '明天上午10点体检');
  await sleep(250);
  await shot(quick, '19-quick-capture');
  // 点击自然语言标签打开提醒调整弹窗（快捷记录窗会临时展开高度）
  await quick.click('[data-chip="edit"]');
  await sleep(500);
  await shot(quick, '19b-quick-picker');
  await quick.keyboard.press('Escape');
  await sleep(400);
  // 用合成键盘事件提交：Enter 保存后会立即销毁快捷记录窗（内存优化），
  // Playwright 原生 press 在动作完成后还需访问窗口，会因窗口已销毁而挂起
  await quick.evaluate(() => {
    document.getElementById('input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });
  await sleep(800);
  const quickAfter = await main.evaluate(async () => {
    const s = await window.yibu.getState();
    return { added: s.tasks.some((t) => t.title === '体检'), remind: s.tasks.some((t) => t.title === '体检' && t.remindAt > Date.now()) };
  });
  console.log('快捷记录提交结果（added 与 remind 均应为 true）:', JSON.stringify(quickAfter));
  const quickVisible = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('quick.html'));
    return win ? win.isVisible() : false;
  });
  console.log('快捷记录回车后窗口已销毁（应为 false）:', quickVisible);

  step('胶囊窗口');
  // 胶囊窗口
  await main.click('#btnMin');
  await sleep(500);
  const capsule = await getPage('renderer/capsule.html');
  attach(capsule, 'capsule');
  await capsule.waitForTimeout(400);
  await shot(capsule, '20-capsule-collapsed');
  await capsule.hover('body');
  await sleep(600);
  await shot(capsule, '21-capsule-expanded');
  await capsule.mouse.move(5, 5);
  // 点击「打开主窗口」会销毁胶囊窗（内存优化），改用 evaluate 触发，
  // 避免 Playwright 在窗口销毁后仍尝试校验点击结果而挂起
  await capsule.evaluate(() => document.getElementById('btnOpenTop').click());
  await sleep(500);
  const mainVisible = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html'));
    return win ? win.isVisible() : null;
  });
  console.log('胶囊打开主窗口后是否可见（应为 true）:', mainVisible);

  step('番茄钟');
  // 番茄钟
  await main.waitForTimeout(300);
  await main.evaluate(async () => {
    const s = await window.yibu.getState();
    const t = s.tasks.find((x) => !x.completed);
    await window.yibu.dispatch({ type: 'pomodoro.start', payload: { taskId: t.id, minutes: 25 } });
  });
  await sleep(700);
  const pomo = await getPage('renderer/pomodoro.html');
  attach(pomo, 'pomodoro');
  await pomo.waitForTimeout(400);
  await shot(pomo, '22-pomodoro-collapsed');
  await pomo.hover('body');
  await sleep(600);
  await shot(pomo, '23-pomodoro-expanded');
  // 直接从主窗口停止番茄钟（胶囊检测不到指针离开，状态更新后窗口隐藏）
  await main.evaluate(() => window.yibu.dispatch({ type: 'pomodoro.stop', payload: {} }));
  await sleep(400);

  step('项目便签');
  // 项目便签
  const projId = await main.evaluate(async () => {
    const s = await window.yibu.getState();
    return s.projects[0] ? s.projects[0].id : null;
  });
  if (projId) {
    await main.evaluate((id) => window.yibu.win.openSticky(id), projId);
    await sleep(800);
    const sticky = await getPage('renderer/sticky.html');
    attach(sticky, 'sticky');
    await sticky.waitForTimeout(400);
    await shot(sticky, '24-sticky');
    // 勾选一个子项
    await sticky.locator('.sticky-child .check').first().click();
    await sleep(300);
    await shot(sticky, '25-sticky-checked');
  }

  step('回收站');
  // 回收站：删除一条待办
  await main.evaluate(async () => {
    const s = await window.yibu.getState();
    const t = s.tasks.find((x) => !x.completed);
    if (t) await window.yibu.dispatch({ type: 'task.delete', payload: { id: t.id } });
  });
  await sleep(400);
  await main.click('.tab[data-tab="done"]');
  await sleep(250);
  await main.locator('.done-toolbar .toolbar-btn').first().click();
  await sleep(400);
  await shot(main, '26-trash');
  await main.keyboard.press('Escape');
  await sleep(200);

  // ================= 附加验证 =================

  step('提醒触发与轻提示浮窗');
  await main.evaluate(async () => {
    await window.yibu.dispatch({ type: 'task.add', payload: { title: '到点提醒测试', remindAt: Date.now() + 1200 } });
  });
  await sleep(4200);
  const light = await getPage('renderer/light.html');
  attach(light, 'light');
  await sleep(300);
  await shot(light, '27-light-reminder');
  const lightVisible = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('light.html'));
    return win ? win.isVisible() : null;
  });
  console.log('提醒触发后轻提示浮窗可见（应为 true）:', lightVisible);
  await light.click('[data-act="complete"]');
  await sleep(500);
  const reminderDone = await main.evaluate(async () => {
    const s = await window.yibu.getState();
    const t = s.tasks.find((x) => x.title === '到点提醒测试');
    return t ? t.completed === true : null;
  });
  console.log('轻提示点击完成后任务已完成（应为 true）:', reminderDone);

  step('粘贴多行拆分（主窗口）');
  await main.click('.tab[data-tab="todo"]');
  await sleep(250);
  await main.evaluate(() => {
    const input = document.getElementById('composerInput');
    input.focus();
    const dt = new DataTransfer();
    dt.setData('text/plain', '- 买牛奶\n- 交电费\n- 明天上午10点回电话');
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await sleep(350);
  await shot(main, '28-paste-bar');
  await main.click('#pasteBar [data-paste="split"]');
  await sleep(600);
  const afterPaste = await main.evaluate(async () => {
    const s = await window.yibu.getState();
    return s.tasks.filter((t) => ['买牛奶', '交电费', '回电话'].includes(t.title)).map((t) => ({ title: t.title, remind: Boolean(t.remindAt) }));
  });
  console.log('粘贴拆分结果:', JSON.stringify(afterPaste));

  step('拖拽：任务移入项目');
  const dragDst = main.locator('.project-card').first();
  await dragDst.scrollIntoViewIfNeeded();
  // 选择与项目相邻的待办，避免 Playwright 拖拽过程中因滚动列表导致起点错位
  const dragSrc = main.locator('.task-row', { hasText: '给绿植浇水' }).first();
  await dragSrc.scrollIntoViewIfNeeded();
  if (await dragSrc.count()) {
    await dragSrc.dragTo(dragDst);
    await sleep(700);
    const moved = await main.evaluate(async () => {
      const s = await window.yibu.getState();
      return Boolean(s.projects[0] && s.projects[0].children.some((c) => c.title === '给绿植浇水'));
    });
    console.log('拖拽移入项目成功（应为 true）:', moved);
    await shot(main, '29-after-drag');
  }

  step('项目便签：全部完成触发消散归档');
  let stickyPage = null;
  for (const w of app.windows()) if (w.url().includes('renderer/sticky.html')) stickyPage = w;
  if (stickyPage) {
    let guard = 0;
    while (guard < 8) {
      guard += 1;
      const remaining = stickyPage.locator('.sticky-child .check[aria-checked="false"]');
      const cnt = await remaining.count();
      if (!cnt) break;
      await remaining.first().click();
      await sleep(300);
      if (guard === 2) await shot(stickyPage, '30-sticky-dissolve');
    }
    await sleep(400);
    if (stickyPage && !stickyPage.isClosed()) await shot(stickyPage, '30b-sticky-dissolve').catch(() => {});
    await sleep(1800);
    const stickyGone = await app.evaluate(({ BrowserWindow }) => !BrowserWindow.getAllWindows().some((w) => w.webContents.getURL().includes('sticky.html')));
    const projDone = await main.evaluate(async () => {
      const s = await window.yibu.getState();
      return s.projects[0] ? { completed: s.projects[0].completed, children: s.projects[0].children.length, done: s.projects[0].children.filter((c) => c.completed).length } : null;
    });
    console.log('便签消散后窗口已关闭（应为 true）:', stickyGone, '项目归档状态:', JSON.stringify(projDone));
    await shot(main, '30c-after-archive');
  }

  step('设置：高级设置导出 Excel、备份 JSON、从备份恢复');
  const ioDir = path.join(outDir, 'io');
  fs.mkdirSync(ioDir, { recursive: true });
  const xlsxPath = path.join(ioDir, 'export.xlsx');
  const backupPath = path.join(ioDir, 'backup.json');
  await app.evaluate(({ dialog }, paths) => {
    globalThis.__dialogQueue = [paths.xlsxPath, paths.backupPath];
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: globalThis.__dialogQueue.shift() });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.backupPath] });
    dialog.showMessageBox = async () => ({ response: 1 });
  }, { xlsxPath, backupPath });
  await main.click('#btnSettings');
  await sleep(350);
  await main.click('[data-stab="advanced"]');
  await sleep(300);
  await main.click('[data-act="export-xlsx"]');
  await sleep(700);
  console.log('Excel 导出存在（应为 true）:', fs.existsSync(xlsxPath));
  await main.click('[data-act="export-backup"]');
  await sleep(700);
  console.log('JSON 备份存在（应为 true）:', fs.existsSync(backupPath));
  const backupObj = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  console.log('备份包含待办数:', backupObj.data.tasks.length, '项目数:', backupObj.data.projects.length);
  await main.evaluate(async () => {
    await window.yibu.dispatch({ type: 'task.add', payload: { title: '恢复前临时任务' } });
  });
  await sleep(300);
  await main.click('[data-act="import-backup"]');
  await sleep(1000);
  const afterRestore = await main.evaluate(async () => {
    const s = await window.yibu.getState();
    return { hasTemp: s.tasks.some((t) => t.title === '恢复前临时任务'), tasks: s.tasks.length };
  });
  console.log('从备份恢复后临时任务应消失（应为 false）:', JSON.stringify(afterRestore));
  await shot(main, '31-export-import');
  await main.keyboard.press('Escape');
  await sleep(250);

  step('设置：快捷键录制');
  await main.click('#btnSettings');
  await sleep(300);
  await main.click('[data-stab="todo"]');
  await sleep(300);
  await main.click('#hotkeyBtn');
  await sleep(200);
  await main.keyboard.press('Control+Shift+F9');
  await sleep(500);
  const newHotkey = await main.evaluate(async () => (await window.yibu.getState()).settings.quickCaptureHotkey);
  console.log('新快捷键（应为 Ctrl+Shift+F9）:', newHotkey);
  await shot(main, '32-hotkey');
  await main.click('#hotkeyBtn');
  await sleep(200);
  await main.keyboard.press('Alt+Q');
  await sleep(500);
  const restoredHotkey = await main.evaluate(async () => (await window.yibu.getState()).settings.quickCaptureHotkey);
  console.log('恢复后的快捷键（应为 Alt+Q）:', restoredHotkey);
  await main.keyboard.press('Escape');
  await sleep(250);

  step('窗口图钉三档切换');
  for (let i = 0; i < 3; i += 1) {
    await main.click('#btnPin');
    await sleep(350);
    const info = await main.evaluate(async () => window.yibu.win.info());
    console.log('图钉模式:', info.pinMode, '锁定:', info.locked);
  }

  // 输出页面错误
  const errors = logs.filter((l) => l.includes('pageerror') || l.includes(':error]'));
  console.log('--- 日志 ---');
  for (const l of logs) console.log(l);
  console.log('--- 错误数:', errors.length, '---');
  if (errors.length) process.exitCode = 1;
} catch (err) {
  console.error('SMOKE FAILED:', err);
  console.log('--- 日志 ---');
  for (const l of logs) console.log(l);
  process.exitCode = 1;
} finally {
  await Promise.race([app.close().catch(() => {}), sleep(5000)]);
  console.log('截图输出目录:', outDir);
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (err) { /* 忽略 */ }
  setTimeout(() => process.exit(process.exitCode || 0), 200);
}
