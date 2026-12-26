# tiny-viewer

免费、开源、本地优先的 Windows 桌面 Markdown 阅读器与编辑器。

Free, open-source, local-first Markdown reader and editor for Windows.

[![CI](https://github.com/LiliCould/tiny-viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/LiliCould/tiny-viewer/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/LiliCould/tiny-viewer)](https://github.com/LiliCould/tiny-viewer/releases/latest)

> 当前开发版本 **v0.2.0**（最新发布 **v0.1.0**），已完成迭代二核心功能，处于早期 `0.x` 阶段，后续迭代会持续完善体验与能力。

## 下载与安装

- 前往 [Releases](https://github.com/LiliCould/tiny-viewer/releases/latest) 下载 Windows x64 安装包（例如 `tiny-viewer-0.1.0-x64-setup.exe`）。
- 安装器支持简体中文 / English、修改安装目录，以及当前用户或所有用户安装，默认创建桌面与开始菜单快捷方式。
- 安装器注册 `.md` 文件关联与右键「用 tiny-viewer 打开」；Windows 11 的右键入口位于「显示更多选项」。首次以 `.md` 打开时，Windows 可能要求选择默认应用，选择 tiny-viewer 并点击「始终」即可。
- 当前版本未启用代码签名，Windows SmartScreen 可能显示「未知发布者」提示；后续将接入开源代码签名服务。

## 主要特性

- **三态编辑**：阅读 / 即时渲染编辑 / 源码三种模式（CodeMirror 6 + Lezer Markdown），支持 CommonMark 与 GFM 表格渲染、代码高亮、表格结构化编辑与 `Ctrl+1/2/3` 快速切换。
- **扩展 Markdown**：任务列表（阅读态与即时渲染态点击写回）、Front Matter 文档信息、脚注、KaTeX 行内/块级数学公式、可开关的安全内嵌 HTML 子集；Mermaid 图表通过官方插件在线安装后渲染。
- **插件体系**：内置插件可开关；官方插件从签名索引（Ed25519）下载并校验 SHA-256，支持多代理回退、安装确认、启停与卸载；通过受限 `tv-plugin:` 协议加载。
- **外观与主题**：浅色 / 深色 / 跟随系统，可导入仅包含 `--tv-*` 令牌的自定义 CSS 主题并管理；正文宽度提供舒适 / 宽 / 铺满三档自适应上限。
- **效率功能**：当前文档查找替换（大小写、整词、正则，三态可用）、当前工作区全库搜索（`Ctrl+Shift+F` 或双击 `Shift`）、HTML / PDF 导出前预览与独立主题选择（PDF 按 A4 近似分页），以及默认开启的会话恢复。
- **自绘标题栏与菜单**：Windows 自绘标题栏与窗口控制按钮，顶部菜单含文件 / 编辑 / 视图 / 主题 / 语言 / 帮助；统一设置页包含外观、语言、页面模式、插件与下载源。
- **工作区与文档**：文件夹即工作区，支持项目记忆、Markdown 文件树、文件 / 大纲双页签、单页与多标签窗口。
- **链接与导航**：工作区内 Markdown 相对链接跳转、大纲导航、外部双击 `.md` 打开与单实例窗口复用。
- **安全保存**：保留编码、BOM 与换行符，外部修改冲突提示，支持崩溃恢复草稿与保存 / 恢复流程。
- **本地优先与多语言**：桌面端本地运行，默认与回退语言 `zh-CN`，提供完整 `en-US`；用户文案走 i18n、错误走错误码本地化、样式走设计令牌。
- **Windows 桌面集成**：安装 / 卸载器、`.md` 文件关联与右键入口，以及按窗口类型记忆的窗口位置、大小与最大化状态。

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

- 界面以暖纸白（浅色）与深墨绿（深色）两套语义化设计令牌构建，所有组件样式只引用 `--tv-*` 令牌；阅读态、即时渲染态与源码态均使用正文宽度设置（舒适 / 宽 / 铺满），宽屏保持 780 / 1040 / 铺满上限，窄窗口按主内容区 70% / 88% / 100% 收敛，冲突提示保持轻量内联宽度。
- 在设置的外观区块可在「跟随系统 / 浅色 / 深色」之间切换，选择会立即应用到当前窗口并持久化；跟随系统模式下会响应系统主题变化，切换为显式主题后不再被系统变化覆盖。
- 扩展 Markdown 与插件设置：设置「插件」页管理内置扩展与 Mermaid 官方插件；「下载源」页选择直连 GitHub 或内置加速代理。官方插件索引带签名，安装包校验 SHA-256 与大小，安装前可选择下载源并显示第三方代理提示。
- 查找替换与全库搜索：`Ctrl+F` / `Ctrl+H` 打开文档内查找替换，支持区分大小写、整词、正则并在三种模式间保持高亮；`Ctrl+Shift+F` 或双击 `Shift` 打开当前工作区搜索面板，点击结果打开文件并定位匹配行。
- 导出：文件菜单的「导出 HTML… / 导出 PDF…」打开统一预览对话框，可独立选择内置或自定义主题；HTML 为自包含无脚本文档并内嵌本地图片，PDF 通过隐藏窗口按 A4 生成。
- 「导出当前主题 CSS」通过系统保存对话框导出单个 `.css` 文件，内容包含当前解析主题的完整 `--tv-*` 令牌，不包含文档正文、项目路径或设置数据；取消不会创建文件，写入失败会显示本地化错误。
- 工作区侧栏提供「文件 / 大纲」两个页签，文件树以强调色竖线、底色与 `aria-current` 标记当前文件；编辑器支持阅读 / 即时渲染编辑（默认）/ 源码三态切换（`Ctrl+1/2/3`）、CommonMark + GFM 表格渲染与代码高亮、表格结构化编辑、大纲导航以及工作区内 Markdown 相对链接跳转。

## 打包与安装

- 已发布版本可直接从 [Releases](https://github.com/LiliCould/tiny-viewer/releases/latest) 下载；本地构建 Windows 安装包时运行 `yarn run dist`，产物位于 `dist/`（例如 `dist/tiny-viewer-0.1.0-x64-setup.exe`）。
- 安装包基于 `electron-builder` NSIS 生成，支持简体中文 / English 引导安装、安装目录选择，以及当前用户或所有用户安装；默认创建桌面与开始菜单快捷方式。
- 安装时注册 `.md` 文件关联与右键「用 tiny-viewer 打开」，并在卸载时备份 / 恢复原有关联；卸载器提供默认勾选的「同时删除用户数据（设置、项目记忆、恢复草稿）」选项，取消勾选可保留数据。
- 推送到 `v*` tag 会触发 Release 工作流自动构建并发布安装包；CI 同时校验类型、Lint、语言包、测试与安装包编译。
- 当前版本未启用代码签名，Windows SmartScreen 可能显示未知发布者提示；签名配置待开源代码签名服务确定后接入。
- 开发模式不要求文件关联行为；安装版的文件关联、右键菜单、卸载器和窗口状态需在真实 Windows 安装环境下验收。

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

## 隐私与代码签名

- 隐私政策：[PRIVACY.md](./PRIVACY.md)
- 代码签名政策：[CODE_SIGNING.md](./CODE_SIGNING.md)
- Free code signing provided by SignPath.io, certificate by SignPath Foundation.

## 参与贡献

欢迎参与贡献！请先阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)。语言包贡献只需修改
`src/locales/<locale>/*.json`，无需改动业务代码。

## 许可证

[MIT](./LICENSE) © 2026 tiny-viewer contributors
