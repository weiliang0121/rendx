# 本地开发

这一页面向要改 Rendx 源码的人：环境怎么配、命令有哪些、改完在哪里验证。只用包、不碰引擎源码的话，看[快速开始](./getting-started)就够了。

## 环境要求

| 依赖 | 版本    | 为什么                                                                   |
| ---- | ------- | ------------------------------------------------------------------------ |
| Node | ≥ 22.18 | tsup 9 / vitest 5 / changesets 3 都要求 Node 22.12+，Node 20 已 EOL      |
| pnpm | ≥ 10    | `packageManager` 固定为 `pnpm@10.34.9`，用 corepack 对齐可以避免版本漂移 |

```bash
corepack enable
pnpm -v   # 应为 10.x
```

pnpm 10 默认不执行依赖的安装脚本。仓库在 `pnpm-workspace.yaml` 里用 `onlyBuiltDependencies` 显式放行 `esbuild`，否则 Vite 和 vitest 拿不到可用的二进制。新增需要编译的依赖时记得同步这里。

## 安装与构建

```bash
pnpm install
pnpm build
```

`pnpm build` 由 turbo 调度，构建 21 个包、`docs` 与 `playground`（共 23 个任务），产物在 `packages/*/dist`。单元测试里有一部分用例通过包名跨包引用（例如插件包 `import {App} from 'rendx-engine'`），基准则整体消费 `dist`，所以改完源码要跑 test 或 bench 时，先构建一次。

## 常用命令

| 命令                                 | 作用                                                                                                                                    |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter rendx-playground dev` | 启动演示站，`http://localhost:5174`（`/basic/` 与 `/chart/` 各是目录页，用例页是 `example.html?id=…`；图编辑器在 `/basic/editor.html`） |
| `pnpm --filter rendx-docs dev`       | 启动文档站，`http://localhost:5173/rendx/`                                                                                              |
| `pnpm build`                         | 全量构建（turbo）                                                                                                                       |
| `pnpm test`                          | 跑单元测试（vitest run）                                                                                                                |
| `pnpm test:watch`                    | 监听模式                                                                                                                                |
| `pnpm test:coverage`                 | 覆盖率（v8，统计所有包的 `src`，纯重导出文件不计）                                                                                      |
| `pnpm coverage:packages`             | 上一步之后：按包汇总，最薄弱的排最前（`--min <n>` 可当阈值用）                                                                          |
| `pnpm bench`                         | 性能基准，详见[性能基准](/benchmarks)                                                                                                   |
| `pnpm bench:build`                   | 先构建再跑基准                                                                                                                          |
| `pnpm lint` / `pnpm lint:fix`        | ESLint                                                                                                                                  |
| `pnpm format` / `pnpm format:check`  | Prettier                                                                                                                                |
| `pnpm changeset`                     | 记录一条待发布变更                                                                                                                      |

改完一处，最小自检是 `pnpm build && pnpm lint && pnpm test`。顺序不能反：各包的入口都是 `dist`
（`rendx-engine` 的 `main` 就是 `dist/main.cjs`），跨包测试读到的是上一次构建的产物——
改了 `src` 不 build 直接跑测试，测的是旧实现，而且不会报错。
只有 playground 不需要 build：它的 `vite.config.ts` 把 alias 指向 `packages/<name>/src/main.ts`，刷新就生效。文档站也没有 alias 配置，页面本身不消费 `rendx-*`（首页示意图是主题里用原生 Canvas 画的），所以同样不依赖构建产物。

## 目录结构

```
docs/              VitePress 文档站（本页所在）
playground/        Vite 演示站 + Graph Editor
packages/          21 个包，分层见「核心概念与架构」
bench/             性能基准：*.bench.ts + NullRenderer
```

## 构建配置

`playground`、`bench/browser`、`.local/lab` 各有一份 `vite.config.ts`，alias 表共用 `scripts/vite-aliases.ts`：它一律指向 `packages/<name>/src/main.ts`，所以改完源码刷新页面就生效，不必先 `pnpm build`。

共用文件必须带扩展名（`../scripts/vite-aliases.ts`）。Vite 正在把配置加载器从 `bundle` 换成 `native`（`--configLoader native`，计划在未来的大版本成为默认）：native 走 Node ESM，不做扩展名补全，裸路径会直接 `ERR_MODULE_NOT_FOUND`；`bundle` 加载器替你补，所以只有它会报那句「不支持 native」的提醒。同理配置里用 `import.meta.dirname` 而不是 `__dirname`，后者在 native 下不存在。三份配置都按 `--configLoader native` 验证过能构建。

## 文档站

```bash
pnpm --filter rendx-docs dev      # 开发服务器
pnpm --filter rendx-docs build    # 产物在 docs/.vitepress/dist
pnpm --filter rendx-docs preview  # 预览构建产物
```

内容都在 `docs/`，导航、侧边栏和 `base` 配置在 `docs/.vitepress/config.ts`。`base` 是 `/rendx/`（对应 GitHub Pages 的子路径），所以本地开发也要带这个前缀，访问根路径会重定向过去。新增页面后记得往 `sidebar` 里加一项，否则只能靠直接输 URL 打开。

## 性能基准

```bash
pnpm bench        # 假定 dist 已是最新
pnpm bench:build  # 构建 + 基准，一条命令
```

基准用独立的 `vitest.bench.config.ts`，不会混进 `pnpm test`。渲染类用例通过 `App({renderer})` 注入 `NullRenderer`，量的是引擎自身开销（矩阵、裁剪、命令派发），不含光栅化。跑法和新增用例的写法见[性能基准](/benchmarks)。

## CI 与发布

仓库有三条 workflow（`.github/workflows/`）：

| 工作流  | 触发                | 做什么                                                                                                                                                           |
| ------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CI      | push / PR 到 `main` | Node 22 / 24 / 26 矩阵：install → build → lint → 根 typecheck → playground 类型检查 → format:check → test；Node 22 上再跑 `test:coverage` 与 `coverage:packages` |
| Deploy  | push 到 `main`      | 构建 packages、docs、playground，把 playground 拷进 `dist/playground`，整体发布到 GitHub Pages                                                                   |
| Release | push 到 `main`      | changesets/action：有未发布变更时开「chore: version packages」PR；该 PR 合并后发 npm 并创建 GitHub Release                                                       |

覆盖率只在 Node 22 那一档跑：三档矩阵算同一个数没有意义。

发版走 changesets：`pnpm changeset` 记录变更 → 提交并合并 → Release 工作流开版本 PR → 合并该 PR 即发布。发布用仓库密钥 `NPM_TOKEN`。

`NPM_TOKEN` 必须是**能创建新包名**的 granular token（Packages and scopes 选 All packages、Read and write）。只勾了 Select packages 的 token 能发已有包的新版本，但发不了一个还没存在过的名字：npm 对此返回 `E404 Not Found - PUT https://registry.npmjs.org/<name>`，读起来像「这个包不存在」，实际是权限。2026-12 连续失败的 Release 就是这么来的 —— `rendx-chart-plugin` 首发，而 token 建于 2026-02、只勾了当时存在的那 20 个包；同一个 run 里「20 packages are already published」说明 token 本身是有效的。

两条与版本号有关的经验：

- **engine 的 minor 会带上所有依赖它的插件一起 patch。** 插件的 `workspace:^` 发布后是 `^0.5.0`，接不上 `0.6.0`，不一起发就会出现两份 engine 同时存在 —— `instanceof` 与 scene 身份都会错。所以要发的不是「改动的那个包」，而是 `pnpm changeset status --verbose` 列出来的整张表。
- **版本 PR 由 bot 开**，其 CI 运行会停在 `action_required`，需要人工批准一次才跑。合并 PR 本身不看这个状态，但发布前最好让矩阵跑完。
