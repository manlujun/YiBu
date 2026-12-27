/*
 * 一步（YiBu）— @yibu/core
 * 核心状态引擎与数据模型：待办 / 项目 / 分组 / 回收站 / 每周回顾 / 设置。
 * 纯 JS、零平台依赖（不依赖 Electron、Node 内置模块），桌面端与移动端共用；
 * 存储适配器与自然语言解析均为依赖注入。
 * 本程序为自由软件：你可以在 GNU 通用公共许可证（GPL）第 3 版或（按你的选择）
 * 任何更新的版本下重新发布和/或修改它。详情见仓库根目录的 LICENSE 文件。
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
'use strict';

const schema = require('./schema.js');
const engine = require('./engine.js');

module.exports = Object.assign({}, schema, engine);
