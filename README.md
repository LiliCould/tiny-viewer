# tiny-viewer

免费、开源、本地优先的 Windows 桌面 Markdown 阅读器与编辑器。

Free, open-source, local-first Markdown reader and editor for Windows.

> 当前处于迭代一开发阶段，接口与功能仍在快速演进。 / Under active iteration-1 development.

## 特性规划（迭代一）

- 阅读 / 即时渲染编辑 / 源码三态编辑（CodeMirror 6 + Lezer Markdown）
- 文件夹即工作区：项目记忆、文件树、单页 / 多标签窗口
- 标准 Markdown 相对链接、大纲导航与 GFM 表格结构化编辑
- 安全保存：编码 / BOM / 换行符保留、外部修改冲突提示、崩溃恢复草稿
- 外观主题：浅色 / 深色 / 跟随系统，支持在当前主题下导出独立 CSS 令牌文件
- 多语言底座：默认与回退语言 `zh-CN`，首版提供完整的 `en-US`
- 零硬编码质量门禁：用户文案走 i18n、样式走设计令牌、外部标识集中常量化

## 技术栈

Electron · TypeScript（strict）· React · electron-vite · CodeMirror 6 · Zustand · zod · electron-store ·
chokidar · fast-glob · i18next / react-i18next · Vitest · Testing Library · Playwright（Electron）· ESLint / Prettier / Stylelint

## 开发环境

- Node.js `24.12.0`（见 `.node-version`）
- Yarn `4.14.1`（Corepack，见 `package.json#packageManager`）；`.yarnrc.yml` 使用 `nodeLinker: node-modules`
- Windows 优先（PowerShell 下可直接运行所有命令）

```sh
corepack enable
yarn install
yarn dev
```

## 常用脚本

| 命令                 | 说明                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------- |
| `yarn dev`           | 启动 electron-vite 开发模式                                                                             |
| `yarn build`         | 构建主进程、预加载与渲染进程产物                                                                        |
| `yarn typecheck`     | 分别检查 Node 侧与 Web 侧 TypeScript 类型                                                               |
| `yarn lint`          | 运行 ESLint（含 `tiny-viewer/*` 自定义零硬编码规则）                                                    |
| `yarn stylelint`     | 运行 Stylelint 检查 CSS                                                                                 |
| `yarn check:locales` | 校验多语言资源完整性、占位符与覆盖率                                                                    |
| `yarn test`          | 运行 Vitest 单元与组件测试（可追加测试文件路径聚焦）                                                    |
| `yarn test:e2e`      | 自动构建后运行 Playwright Electron 端到端测试                                                           |
| `yarn verify`        | 依次运行 typecheck、lint、stylelint、语言包校验、测试与构建                                             |
| `yarn run pack`      | 构建并生成未打包目录 `dist/win-unpacked/`（Yarn 内置 `yarn pack` 为打包 tarball，需用 `yarn run pack`） |
| `yarn run dist`      | 构建 Windows x64 NSIS 安装包到 `dist/`                                                                  |
| `yarn commitlint`    | 按 Conventional Commits 校验提交信息                                                                    |

## 界面与主题

- 界面以暖纸白（浅色）与深墨绿（深色）两套语义化设计令牌构建，所有组件样式只引用 `--tv-*` 令牌；阅读态按设置中的正文宽度居中，源码与即时渲染编辑态铺满主内容区，冲突提示保持轻量内联宽度。
- 在设置的外观区块可在「跟随系统 / 浅色 / 深色」之间切换，选择会立即应用到当前窗口并持久化；跟随系统模式下会响应系统主题变化，切换为显式主题后不再被系统变化覆盖。
- 「导出当前主题 CSS」通过系统保存对话框导出单个 `.css` 文件，内容包含当前解析主题的完整 `--tv-*` 令牌，不包含文档正文、项目路径或设置数据；取消不会创建文件，写入失败会显示本地化错误。
- 工作区侧栏提供「文件 / 大纲」两个页签，文件树以强调色竖线、底色与 `aria-current` 标记当前文件；编辑器支持阅读 / 即时渲染编辑（默认）/ 源码三态切换（`Ctrl+1/2/3`）、CommonMark + GFM 表格渲染与代码高亮、表格结构化编辑、大纲导航以及工作区内 Markdown 相对链接跳转。

## 打包与安装

- Windows 安装包由 `electron-builder` 生成：运行 `yarn run dist` 后产物位于 `dist/`，例如 `dist/tiny-viewer-0.1.0-x64-setup.exe`。
- 安装器提供简体中文 / English 语言选择、安装目录选择，并可选择当前用户或所有用户安装；默认创建桌面与开始菜单快捷方式。
- 安装时注册 `.md` 文件关联与右键「用 tiny-viewer 打开」并在卸载时恢复原有关联；卸载器提供默认勾选的「同时删除用户数据（设置、项目记忆、恢复草稿）」选项。
- 当前版本未启用代码签名，Windows SmartScreen 可能显示未知发布者提示；签名配置待证书/签名服务确定后接入。
- 安装版人工验收步骤见发布说明与仓库 `build/` 相关资源；开发模式不要求文件关联行为。

## 测试说明

- **单元与组件测试（Vitest）**：`yarn test` 运行 `tests/unit`、`tests/component` 与 `scripts`；调试时可运行 `yarn test tests/unit/<file>.test.ts` 只跑聚焦用例。
- **端到端测试（Playwright Electron）**：`yarn test:e2e` 会先通过 `tests/e2e/global-setup.ts` 执行构建，再串行（`workers: 1`）启动构建产物 `out/main/index.js` 覆盖工作区与文档、统一打开流程、保存安全、崩溃恢复、单页模式，以及主题切换/跟随系统/导出 CSS 与冲突内联提示布局。失败时保留 trace，可用 `yarn playwright show-trace <trace.zip>` 查看。
- **测试隔离**：E2E 每次启动都注入临时 `userData` 目录（`TINY_VIEWER_USER_DATA_DIR`，仅在未打包的开发/测试模式读取；打包版忽略），不会读写真实用户配置目录；工作区、恢复草稿与用户数据均为临时目录并在用例结束后清理。
- **提交前质量门禁**：运行 `yarn verify`，等价于依次执行 `typecheck`、`lint`、`stylelint`、`check:locales`、`test`、`build`；跨进程验收再运行 `yarn test:e2e`。

## 多语言与语言包

- 语言资源独立于业务代码，存放于 `src/locales/<BCP47>/<namespace>.json`（当前为 `common.json` 与 `errors.json`）；主进程菜单/对话框与渲染进程界面共用同一套资源校验。
- 默认语言、回退语言与 key 基准语言均为 `zh-CN`，首版 `en-US` 保持完整；缺失的翻译会回退到 `zh-CN`。
- 新增或修改用户可见文案时，同步更新 `zh-CN` 与 `en-US`，保持占位符（如 `{{path}}`）名称一致，并避免动态拼接翻译 key；完成后运行 `yarn check:locales` 校验 JSON 合法性、基准 key 完整性、占位符一致性与未知 key。
- 错误信息以错误码载荷传递，界面按 `src/locales/<locale>/errors.json` 本地化展示；新增错误码需在两份 `errors.json` 中同步补全。
- 语言包贡献通常只需修改 `src/locales` 下的 JSON；如需新增受支持语言，需同步扩展 `src/shared/constants/app.ts` 中的 `SUPPORTED_LOCALES` 及主进程/渲染进程语言资源映射。

## 目录结构

```text
src/main/       主进程：窗口、打开协调、工作区、文件服务、IPC、菜单、配置
src/preload/    预加载：contextBridge 暴露的窄类型化 API
src/renderer/   渲染进程：React 应用、状态、编辑器与界面
src/shared/     共享层：常量、错误码、schema、类型（不依赖 Electron/React/DOM）
src/locales/    语言资源：<BCP47>/<namespace>.json（zh-CN 为基准与回退）
eslint-rules/   项目本地 ESLint 零硬编码规则插件
scripts/        质量校验脚本
tests/          单元、组件与 E2E 测试
```

## 参与贡献

欢迎参与贡献！请先阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)。语言包贡献只需修改
`src/locales/<locale>/*.json`，无需改动业务代码。

## 许可证

[MIT](./LICENSE) © 2026 tiny-viewer contributors
