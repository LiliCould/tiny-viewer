# 贡献指南（CONTRIBUTING）

感谢你愿意为 tiny-viewer 做出贡献！本文说明本地开发、提交规范、代码质量门禁与语言包贡献方式。

## 开发环境

- Node.js `24.12.0`（见 `.node-version`）
- Yarn `4.14.1`（通过 Corepack 启用：`corepack enable`）
- Windows 优先，所有命令在 Windows PowerShell 下可执行

```sh
yarn install
yarn dev
```

## 工作流

1. 从 `main` 创建短生命周期分支：`feat/...`、`fix/...`、`docs/...`、`chore/...`
2. 遵循 TDD：先写失败测试，再实现功能或修复缺陷
3. 提交前运行完整校验：

```sh
yarn typecheck
yarn lint
yarn stylelint
yarn check:locales
yarn test
yarn build
```

4. 提交遵循 [Conventional Commits](https://www.conventionalcommits.org/)（由 commitlint + husky 在提交时校验）：

```text
feat(editor): add source mode selection
fix(files): reject save when disk version changed
docs(readme): describe locale contribution
```

5. 通过 Pull Request 合并到 `main`，CI 在 `windows-latest` 上运行类型检查、ESLint、Stylelint、语言包校验、测试与构建。

## Windows 安装包与发布

- 本地生成安装包：`yarn run dist`（输出到 `dist/`）；仅生成未打包目录可用 `yarn run pack`。注意 Yarn 4 内置 `yarn pack` 是打包 npm tarball，需写 `yarn run pack`。
- CI 在 Windows runner 上执行安装包编译校验；打 `v*` tag 会触发 Release 工作流并附带安装包。
- 安装版功能（文件关联、右键菜单、卸载器清理、单实例、窗口状态）需在真实 Windows 环境按验收清单人工确认；开发模式不要求文件关联生效。
- 当前未启用代码签名；证书与签名服务确定后再接入 CI 凭据，禁止提交证书私钥或密码。

## 零硬编码约束

以下规则由 ESLint 自定义插件（`eslint-rules/`）、Stylelint 与评审共同强制：

- **用户可见文本必须走 i18n**：JSX 文本与 `aria-label`、`title`、`placeholder`、`alt` 等用户可见属性使用 `t('...')`，禁止硬编码字面量（规则 `tiny-viewer/no-hardcoded-ui-text`）
- **样式只引用设计令牌 / CSS 变量**：使用 CSS Modules 与 `var(--tv-*)`，禁止在组件中写裸颜色、尺寸等原始值（规则 `tiny-viewer/no-raw-style-values`，CSS 由 Stylelint 约束）
- **外部标识集中常量化**：IPC 通道、事件名、存储键、命令 ID、扩展名、协议名等定义在 `src/shared/constants/`，禁止在调用处直接写字符串字面量（规则 `tiny-viewer/no-inline-ipc-channel`）
- **错误使用错误码 + 参数**：不将底层异常消息直接展示给用户
- **分层依赖**：`src/shared` 不依赖 Electron / React / DOM；`src/renderer` 与 `src/preload` 不导入 `src/main`

## 语言包贡献指南

多语言资源独立于业务代码存放于 `src/locales/<BCP47>/<namespace>.json`，社区贡献者只需编辑 JSON 文件。

### 基本规则

- **基准语言**：`zh-CN` 是默认语言、回退语言与 key 基准语言。新增 key 时必须先加入 `zh-CN`，页面文案缺失时永远回退到 `zh-CN`。
- **首版完整翻译**：`en-US` 需保持完整；后续新增语言（如 `zh-TW`、`ja-JP`）使用 BCP 47 名称，允许不完整翻译（缺失 key 回退 `zh-CN`）。
- **只改语言资源**：语言包 PR 只修改 `src/locales/<locale>/*.json`，不得改动业务代码；不需要注册语言列表或修改 i18n 初始化代码。
- **禁止动态拼接 key**：例如 `t('errors.' + code)` 不允许；错误码等固定映射请显式列出每个 key，保证所有 key 静态可查。
- **保持命名空间与 key 稳定**：按 `common`、`errors`、`menu`、`settings`、`workspace`、`editor`、`reader`、`dialog`、`recovery` 等命名空间组织，不随意重命名已有 key。
- **占位符一致**：保持 `{{name}}` 占位符与基准语言完全一致（数量、名称、顺序不限但名称必须对应）；不要翻译占位符本身。
- **格式合法**：JSON 必须为 UTF-8、合法 JSON，不支持注释与尾随逗号；复数等 i18next 语法需保持两边结构一致。

### 本地验证

修改语言资源后，在提交前运行：

```sh
yarn check:locales
```

该脚本会检查 JSON 合法性、以 `zh-CN` 为基准的 key 完整性、占位符一致性、未知 key 与翻译覆盖率。错误会导致 CI 失败，警告需在 PR 中说明。

## 报告问题与安全

- 提交 Issue 时请附上 Windows 版本、应用版本、复现步骤与相关日志（日志仅保存在本地，不自动上报）。
- 如发现安全问题请避免公开细节，先通过仓库维护者私下联系。

## 许可证

提交贡献即表示你同意将贡献以 [MIT](./LICENSE) 许可证发布。
