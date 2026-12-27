'use strict';

/*
 * 数据持久化层（packages/core 的存储适配器实现）：
 * - 约定数据目录：%APPDATA%\YiBu（或 YIBU_DATA_DIR 指定目录；无 APPDATA 时回退 ~/YiBu）
 * - 原子写入 data.json（先写临时文件再改名），并保留上一份为 data.json.bak
 * - 启动发现 data.json 损坏时，保留 data.corrupt-* 原件并尝试读取 data.json.bak
 * - backups 目录保存手动恢复前、清空已完成前等 JSON 快照
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { normalizeState, defaultState, APP_TAG, DATA_VERSION } = require('../packages/core');

function resolveDataDir() {
  if (process.env.YIBU_DATA_DIR && process.env.YIBU_DATA_DIR.trim()) {
    return path.resolve(process.env.YIBU_DATA_DIR.trim());
  }
  if (process.env.APPDATA) {
    return path.join(process.env.APPDATA, 'YiBu');
  }
  return path.join(os.homedir(), 'YiBu');
}

function timestampForFile(d) {
  const x = d ? new Date(d) : new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}${p(x.getMonth() + 1)}${p(x.getDate())}-${p(x.getHours())}${p(x.getMinutes())}${p(x.getSeconds())}`;
}

class DataStore {
  constructor(dataDir) {
    this.dataDir = dataDir || resolveDataDir();
    this.dataPath = path.join(this.dataDir, 'data.json');
    this.backupPath = path.join(this.dataDir, 'data.json.bak');
    fs.mkdirSync(this.dataDir, { recursive: true });
  }

  /** 读取数据；损坏时保留原件并尝试 .bak，返回 { state, recovered, corruptPath } */
  load() {
    const primary = this._readJson(this.dataPath);
    if (primary.status === 'ok') {
      return { state: normalizeState(primary.value), recovered: false, corruptPath: null };
    }
    if (primary.status === 'missing') {
      return { state: defaultState(), recovered: false, corruptPath: null, fresh: true };
    }
    // 主文件损坏：保留原件
    let corruptPath = null;
    try {
      corruptPath = path.join(this.dataDir, `data.corrupt-${Date.now()}.json`);
      fs.renameSync(this.dataPath, corruptPath);
    } catch (err) {
      corruptPath = null;
    }
    const backup = this._readJson(this.backupPath);
    if (backup.status === 'ok') {
      const state = normalizeState(backup.value);
      try {
        // 用备份内容重建主文件
        this._writeAtomic(JSON.stringify(state, null, 2));
      } catch (err) {
        // 忽略重建失败，后续保存时会再写入
      }
      return { state, recovered: true, corruptPath };
    }
    return { state: defaultState(), recovered: false, corruptPath };
  }

  _readJson(filePath) {
    try {
      const text = fs.readFileSync(filePath, 'utf8');
      if (!text.trim()) return { status: 'corrupt', error: 'empty' };
      return { status: 'ok', value: JSON.parse(text) };
    } catch (err) {
      if (err && err.code === 'ENOENT') return { status: 'missing' };
      return { status: 'corrupt', error: String(err && err.message) };
    }
  }

  _writeAtomic(text) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmpPath = `${this.dataPath}.tmp`;
    const fd = fs.openSync(tmpPath, 'w');
    try {
      fs.writeFileSync(fd, text, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      if (fs.existsSync(this.dataPath)) {
        fs.copyFileSync(this.dataPath, this.backupPath);
      }
    } catch (err) {
      // 备份失败不应阻止主数据写入
    }
    fs.renameSync(tmpPath, this.dataPath);
  }

  save(state) {
    const text = JSON.stringify(state, null, 2);
    this._writeAtomic(text);
  }

  getBackupDir(snapshotDir) {
    const dir = snapshotDir && String(snapshotDir).trim()
      ? path.resolve(String(snapshotDir).trim())
      : path.join(this.dataDir, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  /** 生成 JSON 快照，返回文件路径 */
  snapshot(reason, state) {
    const dir = this.getBackupDir(state && state.settings && state.settings.snapshotDir);
    const file = path.join(dir, `${reason}-${timestampForFile()}.json`);
    const envelope = {
      app: APP_TAG,
      version: DATA_VERSION,
      reason,
      createdAt: new Date().toISOString(),
      data: state,
    };
    fs.writeFileSync(file, JSON.stringify(envelope, null, 2), 'utf8');
    return file;
  }
}

module.exports = {
  DataStore,
  resolveDataDir,
  timestampForFile,
};
