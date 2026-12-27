/* 验证：加载已有数据时的「昨日未完成」横幅与逐条核对弹窗 */
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'tmp', 'smoke');
fs.mkdirSync(outDir, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yibu-yesterday-'));

const dayMs = 86400000;
const yesterday = Date.now() - dayMs;
const seed = {
  version: 1,
  tasks: [
    { id: 'old-1', title: '昨天没写完的报告', completed: false, starred: false, createdAt: yesterday - 3600000 },
    { id: 'old-2', title: '昨天没回的电话', completed: false, starred: false, createdAt: yesterday - 7200000 },
    { id: 'today-1', title: '今天新建的待办', completed: false, starred: false, createdAt: Date.now() },
  ],
  projects: [],
  groups: [],
  trash: [],
  history: [],
  settings: { theme: 'dark' },
  meta: {},
};
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(seed, null, 2), 'utf8');

const app = await electron.launch({ args: [root], env: { ...process.env, YIBU_DATA_DIR: dataDir, YIBU_NO_NOTIFY: '1' } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
try {
  let main = null;
  for (let i = 0; i < 50 && !main; i += 1) {
    main = app.windows().find((w) => w.url().includes('renderer/index.html'));
    if (!main) await sleep(200);
  }
  main.setDefaultTimeout(8000);
  main.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
  await main.waitForSelector('#list');
  await sleep(500);
  const banner = await main.locator('.banner.warn').textContent();
  console.log('昨日未完成横幅:', banner.replace(/\s+/g, ' ').trim());
  await main.screenshot({ path: path.join(outDir, '40-yesterday-banner.png') });
  await main.click('[data-banner="yesterday-open"]');
  await sleep(400);
  await main.screenshot({ path: path.join(outDir, '41-yesterday-modal.png') });
  // 勾选第一条核销
  await main.locator('.yesterday-item input[type="checkbox"]').first().check();
  await sleep(200);
  await main.screenshot({ path: path.join(outDir, '42-yesterday-checked.png') });
  await main.click('#yApply');
  await sleep(500);
  const result = await main.evaluate(async () => {
    const s = await window.yibu.getState();
    return {
      old1: s.tasks.find((t) => t.id === 'old-1')?.completed,
      old2CreatedToday: s.tasks.find((t) => t.id === 'old-2')?.createdAt > Date.now() - 60000,
      reviewed: Boolean(s.meta.yesterdayReviewedFor),
      bannerCount: document.querySelectorAll('.banner.warn').length,
      snack: document.getElementById('snackbar').textContent,
    };
  });
  console.log('核对结果:', JSON.stringify(result));
  await sleep(300);
  await main.screenshot({ path: path.join(outDir, '43-yesterday-after.png') });
  console.log('页面错误数:', logs.length);
  if (logs.length) {
    console.log(logs.join('\n'));
    process.exitCode = 1;
  }
} catch (err) {
  console.error('YESTERDAY SMOKE FAILED:', err);
  process.exitCode = 1;
} finally {
  await Promise.race([app.close().catch(() => {}), sleep(5000)]);
  fs.rmSync(dataDir, { recursive: true, force: true });
  setTimeout(() => process.exit(process.exitCode || 0), 200);
}
