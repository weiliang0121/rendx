# 本地开发

本页说明如何安装工作区、按修改范围验证，并构建文档与示例。面向使用者的入口是[快速开始](./getting-started)。

## 准备工作区

根 `package.json` 声明 Node.js ≥ 22.18，并通过 `packageManager` 固定 pnpm 版本。

```bash
node --version
pnpm --version
pnpm install --frozen-lockfile
```

源码在 `packages/*/src`。每个包的公开入口为 `src/main.ts`，包依赖和版本以对应 `package.json` 为准。贡献前先阅读[仓库维护指南](https://github.com/weiliang0121/rendx/blob/main/AGENTS.md)和目标包的 `AGENTS.md`。

## 按修改范围验证

| 范围                           | 命令                                                     | 验证内容                                      |
| ------------------------------ | -------------------------------------------------------- | --------------------------------------------- |
| 修改单个包                     | `pnpm test packages/<name>/tests`                        | 对应包的 API、编排与边界输入                  |
| 修改源码或跨包契约             | `pnpm lint`、`pnpm typecheck`、`pnpm test`               | ESLint、根类型检查、完整单元测试              |
| 修改后端、包围盒、命中或可见性 | `pnpm test:pixel`                                        | Chromium 中 Canvas 2D 与 SVG 的位图与命中     |
| 修改文档                       | `pnpm format:check`、`pnpm --filter rendx-docs build`    | Markdown 排版、VitePress 解析和内部页面链接   |
| 修改分发或 Playground 类型     | `pnpm build`、`pnpm --filter rendx-playground typecheck` | 产物和引用公开声明的消费方                    |
| 对比公开接口、包体积或性能     | `pnpm quality:check --ref origin/main`                   | 构建两侧包，按[合并前检查](./quality)核对差异 |
| 修改发布流程                   | `node --test scripts/release/*.test.mjs`                 | 离线验证批次准备、续发、公告校验和重跑        |
| 修改发布包                     | `pnpm release:check`                                     | tarball 入口、依赖、隔离安装、ESM 和 CJS      |

像素测试默认使用 Chromium。首次运行前安装浏览器，需要复现 Firefox 和 WebKit 的差异时见[浏览器差异](./quality#浏览器差异)。

```bash
pnpm exec playwright install chromium --only-shell
```

单元测试在 happy-dom 执行，渲染器可替换为 mock。像素用例在 `pixel/`，读取实际渲染颜色，可覆盖透明度、裁剪、残影等视觉行为。根 Vitest、像素测试和根类型检查把包引用解析到源码。Playground 的独立类型检查读取包的 `dist` 声明。

运行 `pnpm agent:check` 可构建 Runtime、chart-plugin 及其依赖，逐项执行评测并[核对离线回归基线](/agent/eval#核对离线回归基线)。CI 在 Chromium 任务内执行这一步，再用同一份构建产物检查 CAPiX 实时页与离线报告。

覆盖率通过 `pnpm test:coverage` 收集，再用 `pnpm coverage:packages` 按包查看。性能用例及运行方法见[性能基准](/benchmarks)。

## 验证文档与示例

初次运行或修改公开 API 后先执行 `pnpm build`。构建完成后运行 `pnpm docs:check`，检查包 README、许可证和生成模板是否一致，用各包的公开声明严格编译示例，并核对仓库链接和 Playground 示例 ID。这个命令只读文件。

`scripts/check-docs.mjs` 分别处理独立示例、连续教程和 API 页中含导入的示例。插件指南可以引用宿主已经挂载的 `app`。新建带示例的文档页时，将路径和示例类型加入该脚本。接口节选、单行调用和交互效果仍需对照源码及浏览器验证。

连续教程将各段代码放在同一模块里检查，独立示例分别编译。新增可运行的页面时，在 `scripts/check-docs.mjs` 中登记相应模式。只展示签名、需要外部变量的 API 片段和浏览器交互仍需对照包测试或像素用例验证。

修改站点入口、示例加载或文档主题时，另跑 `pnpm site:check`。首次使用先[安装浏览器](./quality#浏览器差异)，测量范围见[站点首屏体积](./quality#站点首屏体积)。

## 预览文档与示例

```bash
pnpm --filter rendx-docs dev
pnpm build:agent
pnpm --filter rendx-playground dev
```

文档站默认路径为 `/rendx/`，也可设置 `RENDX_DOCS_BASE=/` 在根路径预览。Playground 开发端口为 5174，`/basic/` 和 `/chart/` 是示例目录，独立图编辑器位于 `/basic/editor.html`。打开 `/agent/` 可体验[图上追问](/playground#agent-对话)。连接 DeepSeek 后可以[查询门店数据](/playground#查询门店数据)，需要本机开发服务。

- 文档内容位于 `docs/`，导航在 `docs/.vitepress/config.ts`，构建产物在 `docs/.vitepress/dist`。
- 正文配图使用 `mermaid` 围栏，架构图可用 `mermaid architecture`。VitePress 用 `rendx-diagram` 绘制并跟随站点主题。见 [Mermaid 配图指南](./mermaid)。
- 示例路径和测试见 [Playground](/playground)。可优先引用已有示例源码，独立演示应提供所需的导入、容器和配置。
- 包 README 由 `scripts/package-readmes.mjs` 生成。编辑生成模板后先构建，再运行 `pnpm readmes`、`pnpm docs:check` 和格式检查。

## 构建与发布

`pnpm build` 由 Turborepo 构建工作区的包、文档和 Playground。包的 `dist` 包含 ESM、CJS 和类型声明。

| 工作流  | 验证或产物                                                                                                                        |
| ------- | --------------------------------------------------------------------------------------------------------------------------------- |
| CI      | Node 22、24、26 上构建、检查类型和格式、运行单元测试。Node 22 另跑文档示例、三浏览器像素验证、覆盖率、分发和[产物对比](./quality) |
| Deploy  | 构建文档与 Playground，合并到同一站点后发布到 GitHub Pages                                                                        |
| Version | 根据 Changesets 创建或更新版本 PR                                                                                                 |
| Publish | 在版本 PR 的合并提交运行验证，批准后发布 npm 并核验摘要                                                                           |

所有公开包安装名使用 `@weiliang0121/rendx-<name>`。随包发布的变更通过 `pnpm changeset` 记录。发布检查使用本地打包产物。发布授权、核验与重跑见 [npm 发布](./publishing.md)，日常 PR 约定见 [贡献说明](https://github.com/weiliang0121/rendx/blob/main/CONTRIBUTING.md)。
