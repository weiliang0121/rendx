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

`pnpm build` 由 turbo 调度，构建 21 个包、`docs` 与 `playground`（共 23 个任务），产物在 `packages/*/dist`。跑测试、基准、类型检查都**不需要**先构建：它们把 `rendx-*` 解析到各包的源码入口（见下）。构建只在发布和 `rendx-playground` 的类型检查时用到。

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
| `pnpm bench:real`                    | 真实后端基准（Chromium 里的整帧与命中）                                                                                                 |
| `pnpm test:pixel`                    | 像素测试（真实 Chromium）                                                                                                               |
| `pnpm lint` / `pnpm lint:fix`        | ESLint                                                                                                                                  |
| `pnpm format` / `pnpm format:check`  | Prettier                                                                                                                                |
| `pnpm changeset`                     | 记录一条待发布变更                                                                                                                      |

改完一处，最小自检是 `pnpm lint && pnpm typecheck && pnpm test`；动了渲染后端、包围盒、命中或可见性，再加 `pnpm test:pixel`。

`vitest.config.ts`、`vitest.bench.config.ts`、`tsconfig.typecheck.json` 和 playground 的 `vite.config.ts` 用的是同一张 alias 表（`scripts/vite-aliases.ts`）：`rendx-*` 一律指向 `packages/<name>/src/main.ts`。改了 `src` 直接跑，测到的就是刚改的代码。以前跨包测试读的是 `dist`，不 build 就跑会测到旧实现，而且不报错。

### 两层测试

| 命令              | 环境          | 渲染器 | 测什么                                                   |
| ----------------- | ------------- | ------ | -------------------------------------------------------- |
| `pnpm test`       | happy-dom     | mock   | 编排：调没调、什么时候调、状态对不对                     |
| `pnpm test:pixel` | 真实 Chromium | 真实   | 结果：位图上某个点是不是该有的颜色（Canvas 与 SVG 都跑） |

happy-dom 没有 Canvas 上下文，所以单元测试只能断言「调用了 `draw`」。透明度算错、删掉的节点留在画面上、包围盒比图形小——这些都不报错，只有真的画出来看才知道。像素测试在 `pixel/*.pixel.test.ts`，写法是取点比颜色而不是整图比对（字体与抗锯齿随平台变，整图 golden 换台机器就红）。

首次运行先装浏览器：`pnpm exec playwright install chromium --only-shell`。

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
pnpm bench        # 空后端：引擎自身开销（happy-dom）
pnpm bench:real   # 真实后端：Chromium 里的整帧与命中
```

基准用独立的 `vitest.bench.config.ts`，不会混进 `pnpm test`。渲染类用例通过 `App({renderer})` 注入 `NullRenderer`，量的是引擎自身开销（矩阵、裁剪、命令派发），不含光栅化。跑法和新增用例的写法见[性能基准](/benchmarks)。

## CI 与发布

仓库有三条 workflow（`.github/workflows/`）：

| 工作流  | 触发                | 做什么                                                                                                                                                                                |
| ------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CI      | push / PR 到 `main` | Node 22 / 24 / 26 矩阵：install → build → lint → 根 typecheck → playground 类型检查 → format:check → test；Node 22 上再跑像素测试、发布前检查、`test:coverage` 与 `coverage:packages` |
| Deploy  | push 到 `main`      | 构建 packages、docs、playground，把 playground 拷进 `dist/playground`，整体发布到 GitHub Pages                                                                                        |
| Release | push 到 `main`      | 先跑 `release:check`，再交给 changesets/action：有未发布变更时开「chore: version packages」PR；该 PR 合并后发 npm（带 provenance）并创建 GitHub Release                               |

覆盖率只在 Node 22 那一档跑：三档矩阵算同一个数没有意义。

发版走 changesets：`pnpm changeset` 记录变更 → 提交并合并 → Release 工作流开版本 PR → 合并该 PR 即发布。发布用仓库密钥 `NPM_TOKEN`。

### 包名与 scope

所有包发布在 `@weiliang0121` scope 下：`@weiliang0121/rendx-<name>`。import、`package.json` 的依赖、`pnpm --filter` 都要写全名；文档正文里简称 `rendx-<name>`。scope 包默认按私有包发布，所以每个包的 `publishConfig.access` 都是 `public`——漏了这一项 npm 会直接拒绝。

0.5 及更早的版本是以不带 scope 的 `rendx-*` 发布的。那批包留在 registry 上不再更新，需要维护者手工标一次弃用（要 npm 登录，CI 不做这件事）：

```bash
for name in engine canvas svg shape path bounding ease curve interpolate core gradient dom \
  graph-plugin selection-plugin drag-plugin connect-plugin history-plugin grid-plugin minimap-plugin zoom-plugin; do
  npm deprecate "rendx-$name" "已迁移到 @weiliang0121/rendx-$name"
done
```

### 发布前检查

`pnpm release:check` 先构建，再把每个公开包 `pnpm pack` 成真正的 tarball，检查入口文件、依赖声明（`workspace:` 已换成版本号、内部依赖带 scope 且版本对得上、产物里的每个 import 都声明过），最后在仓库外的临时目录里把 21 个 tarball 一起装上，ESM 与 CJS 各引入一遍。它不碰 registry 上的任何东西。

测试读的是源码，所以「源码对、发出去的包不对」这一类问题——`files` 漏了产物、`exports` 指向没打进去的文件、依赖写成了不存在的包名——测试一条都拦不住。这一步在 CI 和 Release 工作流里都会跑。

### NPM_TOKEN

`NPM_TOKEN` 必须是**能创建新包名**的 granular token（Packages and scopes 选 All packages、Read and write，或者至少对 `@weiliang0121` scope 有读写权限）。迁到 scope 之后 21 个包名在 registry 上全是新的，首发全部依赖这一条。只勾了 Select packages 的 token 能发已有包的新版本，但发不了一个还没存在过的名字：npm 对此返回 `E404 Not Found - PUT https://registry.npmjs.org/<name>`，读起来像「这个包不存在」，实际是权限。2026-12 连续失败的 Release 就是这么来的 —— `rendx-chart-plugin` 首发，而 token 建于 2026-02、只勾了当时存在的那 20 个包；同一个 run 里「20 packages are already published」说明 token 本身是有效的。

两条与版本号有关的经验：

- **engine 的 minor 会带上所有依赖它的插件一起 patch。** 插件的 `workspace:^` 发布后是 `^0.5.0`，接不上 `0.6.0`，不一起发就会出现两份 engine 同时存在 —— `instanceof` 与 scene 身份都会错。所以要发的不是「改动的那个包」，而是 `pnpm changeset status --verbose` 列出来的整张表。
- **版本 PR 由 bot 开**，其 CI 运行会停在 `action_required`，需要人工批准一次才跑。合并 PR 本身不看这个状态，但发布前最好让矩阵跑完。
