# tiny-viewer

免费、开源、本地优先的 Windows 桌面 Markdown 阅读器与编辑器。

Free, open-source, local-first Markdown reader and editor for Windows.

> 当前处于迭代一开发阶段，接口与功能仍在快速演进。 / Under active iteration-1 development.

## 特性规划（迭代一）

- 阅读 / 即时渲染编辑 / 源码三态编辑（CodeMirror 6 + Lezer Markdown）
- 文件夹即工作区：项目记忆、文件树、单页 / 多标签窗口
- 标准 Markdown 相对链接、大纲导航与 GFM 表格结构化编辑
- 安全保存：编码 / BOM / 换行符保留、外部修改冲突提示、崩溃恢复草稿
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

| 命令                 | 说明                                                 |
| -------------------- | ---------------------------------------------------- |
| `yarn dev`           | 启动 electron-vite 开发模式                          |
| `yarn build`         | 构建主进程、预加载与渲染进程产物                     |
| `yarn typecheck`     | 分别检查 Node 侧与 Web 侧 TypeScript 类型            |
| `yarn lint`          | 运行 ESLint（含 `tiny-viewer/*` 自定义零硬编码规则） |
| `yarn stylelint`     | 运行 Stylelint 检查 CSS                              |
| `yarn check:locales` | 校验多语言资源完整性、占位符与覆盖率                 |
| `yarn test`          | 运行 Vitest 单元与组件测试                           |
| `yarn test:e2e`      | 运行 Playwright Electron 端到端测试                  |
| `yarn commitlint`    | 按 Conventional Commits 校验提交信息                 |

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
