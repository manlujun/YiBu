/* 验证打包产物：启动 dist 下的可执行文件，确认主窗口加载、待办可添加 */
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const exe = path.join(root, 'dist', 'win-unpacked', 'YiBu.exe');
if (!fs.existsSync(exe)) {
  console.error('未找到打包产物，请先运行：npm run dist:dir');
  process.exit(1);
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yibu-packaged-'));
const outDir = path.join(root, 'tmp', 'smoke');
fs.mkdirSync(outDir, { recursive: true });

const app = await electron.launch({
  executablePath: exe,
  args: [],
  env: { ...process.env, YIBU_DATA_DIR: dataDir, YIBU_NO_NOTIFY: '1' },
  timeout: 60000,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];
try {
  let main = null;
  for (let i = 0; i < 60 && !main; i += 1) {
    main = app.windows().find((w) => w.url().includes('renderer/index.html'));
    if (!main) await sleep(250);
  }
  if (!main) throw new Error('主窗口未启动');
  main.setDefaultTimeout(15000);
  main.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
  await main.waitForSelector('#list');
  await sleep(600);
  await main.fill('#composerInput', '打包验证待办');
  await sleep(150);
  await main.press('#composerInput', 'Enter');
  await sleep(500);
  const result = await main.evaluate(async () => {
    const s = await window.yibu.getState();
    return { added: s.tasks.some((t) => t.title === '打包验证待办'), total: s.tasks.length };
  });
  console.log('打包应用验证:', JSON.stringify(result), '（added 应为 true）');
  await main.screenshot({ path: path.join(outDir, '50-packaged.png') });
  if (!result.added) throw new Error('打包应用中添加待办失败');
  console.log('页面错误数:', logs.length);
  if (logs.length) {
    console.log(logs.join('\n'));
    process.exitCode = 1;
  }
} catch (err) {
  console.error('PACKAGED SMOKE FAILED:', err.message);
  process.exitCode = 1;
} finally {
  await Promise.race([app.close().catch(() => {}), sleep(5000)]);
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (err) { /* 忽略 */ }
  setTimeout(() => process.exit(process.exitCode || 0), 200);
}
