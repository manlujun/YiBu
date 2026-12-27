# 贡献指南

感谢关注并参与「一步（YiBu）」！无论是提交 Issue、修复 Bug 还是新增功能，都欢迎。开始前请花几分钟阅读本指南。

## 环境准备

- Node.js ≥ 20（建议 LTS 版本）
- Git（启用 Git Credential Manager 便于推送）

```bash
git clone https://github.com/manlujun/YiBu.git
cd YiBu
npm install

# 国内网络拉取 Electron 二进制缓慢时，可指定镜像：
ELECTRON_MIRROR="https://cdn.npmmirror.com/binaries/electron/" npm install

npm start   # 启动应用
```

## 本地验证

提交前请确保以下检查通过：

```bash
npm test                  # 32+ 个单元测试（自然语言解析、状态引擎、存储自愈等）
npm run smoke             # 端到端冒烟测试（会打开真实窗口，截图输出到 tmp/smoke/）
npm run smoke:yesterday   # 昨日核对流程验证
npx electron-builder --win --dir   # 打包验证（Windows；mac/linux 换对应参数）
```

说明：

- 冒烟测试以 `YIBU_NO_NOTIFY=1` 静音模式运行，不发系统通知；
- 冒烟测试实例的数据目录与 Chromium Profile 均为临时目录，与你本机正常使用的实例完全隔离，可并行运行。

## 代码结构约定

| 位置 | 说明 | 约束 |
| --- | --- | --- |
| `packages/core/` | 核心状态引擎（`@yibu/core`） | **禁止引入 Electron、Node 内置模块等平台依赖**；存储与 NLP 均为依赖注入；所有状态变更必须通过 action 实现 |
| `main/` | 桌面端主进程（CommonJS） | 只做平台适配：窗口、托盘、IPC、文件、调度；业务逻辑放 `packages/core` |
| `renderer/` | 渲染进程（ES Modules） | 只能通过 `window.yibu` 白名单接口与主进程通信，不得绕过 |
| `shared/` | 主进程与渲染进程共用（UMD） | 保持零依赖纯函数 |

其他约定：

- 代码注释与文档使用简体中文；
- 用户可见文案（弹窗、提示、设置项）保持与现有风格一致的中文表述；
- 新功能请同步补充对应单元测试（`test/`，Node 内置 test runner）。

## 提交规范

Commit message 遵循以下格式：

```text
类型(作用范围): 简短描述（不超过 50 字符，祈使句）

1. 具体变更内容一
2. 具体变更内容二
```

类型：`feat`（新功能）、`fix`（修复）、`docs`（文档）、`style`（格式）、`refactor`（重构）、`test`（测试）、`chore`（维护）。

示例：

```text
fix(reminder): 修复周期提醒跨月推进错误

1. 修正每月几号在短月中的取值逻辑
2. 补充 2 月份边界用例的单元测试
```

## DCO 签名

本项目采用 [DCO](https://developercertificate.org/)（Developer Certificate of Origin）而非 CLA：提交时附加签名即表示你确认自己有权以 GPL-3.0-or-later 协议贡献该代码。

```bash
git commit -s          # 自动附加 Signed-off-by 行
```

CI 会检查 PR 中每个提交是否带 `Signed-off-by`。

## 提交 PR 的流程

1. Fork 仓库（或使用分支 `feat/xxx`、`fix/xxx`）；
2. 完成改动并确保 `npm test` 通过；
3. 按上述规范提交（带 DCO 签名）；
4. 发起 PR 到 `main`，描述中说明：改了什么、为什么、如何验证；
5. CI 通过且经维护者审核后合并。

请保持每个 PR 聚焦一个主题，便于审查与回滚。

## 反馈问题

提交 Issue 时请尽量附上：

- 应用版本与操作系统；
- 复现步骤（最好附带最小复现用例）；
- 期望行为与实际行为；
- 数据目录下 `data.json` 的结构片段（**注意先删除个人待办内容**，勿直接粘贴隐私数据）。

## 协议

提交即表示你同意以 [GPL-3.0-or-later](LICENSE) 协议授权你的贡献（inbound = outbound）。
