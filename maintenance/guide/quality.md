# 合并前检查

PR 的 `check` 汇总三组结果。Node 22、24、26 分别构建和测试工作区，三个浏览器分别验证渲染和交互，另一个独立任务用 Node 22 对比公开 API、包体积和性能。任一组失败或被跳过，汇总检查都会失败。浏览器和产物对比的结果见 GitHub Actions 运行摘要。

## 在本地复现

先按[本地开发](./development.md)安装依赖。检查未提交改动时，默认用当前 `HEAD` 作为对照。检查整个分支时，指定目标分支的最新提交。

```bash
pnpm quality:check
pnpm quality:check --ref origin/main
```

命令会先构建当前工作区，再把指定提交解包到临时目录，按该提交的锁文件安装依赖并构建包。对比结束后自动清理临时目录。PR 使用目标分支的提交，推送到 `main` 时使用推送前的提交，手动运行 CI 时使用 `HEAD^`。对照提交必须在本地可用。

已有构建好的独立工作区时，可用 `pnpm quality:check --base /path/to/baseline` 复用其依赖和产物。三项对比都会运行。退出码 `1` 表示有未通过的检查，`2` 表示对照准备或检查本身出错。修改检查脚本后，用 `pnpm quality:test` 验证通过、失败和边界条件。

## 浏览器差异

```bash
pnpm exec playwright install --only-shell chromium firefox webkit
pnpm test:pixel
RENDX_BROWSER=webkit pnpm test:pixel
RENDX_BROWSER=all pnpm test:pixel
```

默认只启动 Chromium。`RENDX_BROWSER` 接受 `chromium`、`firefox`、`webkit` 或 `all`。CI 在独立任务中跑同一套 Canvas 和 SVG 断言，摘要列出失败及跳过的用例。排查时先用对应浏览器重跑单个文件。

```bash
RENDX_BROWSER=firefox pnpm test:pixel pixel/resources.pixel.test.ts
```

- Chromium 通过 CDP 注入原生触控，验证次触点、手势取消和页面滚动。Firefox 与 WebKit 跳过这三项。三个浏览器都检查键盘行为和 ARIA 属性，Chromium 还验证可访问性树。
- WebKit 的同色渐变会有颜色抖动。相关断言只允许 RGB 各偏差 1，透明度仍精确比较。
- `pnpm bench:real` 的堆采样依赖 CDP，始终使用 Chromium。

## 公开 API

对照范围是公开包的 `dist/main.js` 具名导出和 `dist/main.d.ts` 声明。检查会报告包、导出或成员删除，选项改为必填、可写属性改为只读，以及调用参数或返回值的不兼容变化。报告列出包名、成员与变更前后的签名。

TypeScript 会把两次构建中的 `unique symbol` 视为不同的键。比较声明时，检查器将同一包中同名的顶层 `unique symbol` 声明配对，再检查以这些符号为键的成员。配对只用于类型检查，发布产物不增加导出。

优先保留旧调用方式并补消费方测试。确需迁移时，在 changeset 中写清原调用如何修改，在 `scripts/quality/migrations.mjs` 记录包名、成员、前后签名与对应 changeset。只有签名精确匹配、说明随本次变更新增、包含该成员且相应包标为 minor 或 major 时，检查才将其列为已记录的迁移。版本 PR 消费说明后，记录自动失效，可一并清理。

对象类型以旧输入能否继续使用为准，调用签名检查新函数能否替代旧函数。同名公开类和接口按各自的定义检查，避免一处变动在所有引用者上重复报告。静态对比对泛型推断、重载选择和嵌套返回值的覆盖有限。例如，返回对象引用的接口中，字段从 `number` 放宽到 `number | null` 时，沿用原调用的代码仍可能报错。修改这类字段时应增加消费方类型测试。行为契约继续用单元测试和浏览器测试验证，ESM 与 CJS 的安装和加载由 `pnpm release:check` 验证。

## 产物体积

报告列出每个包的 ESM、CJS 和声明文件字节数及变化量。两种 JS 格式都按文件独立执行 gzip 后求和，包含拆出的分块，排除源码映射和外部依赖。声明统计含 `.d.ts` 和 `.d.cts`。应用最终下载量还取决于打包器、使用的导出和依赖。

`scripts/quality/size-budgets.json` 分别记录每个包的 ESM 和 CJS 压缩字节上限。只有超过上限才算超量。缺少入口、空文件和预算与包清单不匹配也会失败。

图表包还会从构建好的 `dist/main.js` 分别导入十个常用 API，用仓库固定版本的 esbuild 打包到 ES2020，移除未使用的导出并压缩，再计算 gzip 字节数。单项读数计入相对路径引用的分块，排除外部依赖。再把 `parseChartRequest`、`createChartSession` 和 `createChartStream` 分别与 `renderChartSVG` 一起打包，计入引擎等依赖，比较一次性绘图、连续更新和流式绘图的成本。组合读数中共享代码只算一次。

`scripts/quality/chart-import-budgets.json` 分别记录单项（`external`）和组合（`bundle`）的上限。`pnpm quality:check` 同时列出对照提交与当前读数。新增导出在对照列显示「—」，当前产物缺少受检导出或超过预算都会阻止合并。若只导入 `formatNumber` 却带上了图表渲染器，可先检查模块顶层的初始化和 ESM 分块。

新增包或评估扩容时，构建后运行 `node scripts/quality/size.mjs --suggest`。建议值在实测 gzip 字节数上留出 10% 或 512 字节中较大的一项，再向上取整到 256 字节的倍数。命令只打印结果。先排查重复打包和意外引入的依赖，再在 PR 中说明需要调整的具体预算。

## 网站发布范围

`pnpm docs:check` 将 `docs/` 中的页面与[文档导航](../../docs/.vitepress/navigation.ts)对照。VitePress 会把目录中没有链接的 Markdown 编入搜索，研发资料要放到 [maintenance/](../README.md)。本地读图与标注实验通过开发服务访问，公开演示在 [Playground 入口](../../playground/entries.ts)登记。

`pnpm site:check` 核对两份构建产物，包含 `llms.txt` 和公开文档的 Markdown 副本。`pnpm quality:test` 从索引逐层核对相对链接、示例代码与正文范围。GitHub Pages 合并文档和示例后，上传前再次运行 `node scripts/quality/public-site.mjs`。新增、遗漏或残留的页面都会列出路径。先检查文件位置和导航，再判断是否应当公开。

## 站点首屏体积

安装 Chromium 后，在根目录运行 `pnpm site:check`。命令构建 Playground 和文档站，再让 Chromium 直接读取本地生产文件。CI 的 Chromium 任务把逐页结果写入运行摘要。

- 每页使用独立的浏览器上下文。基础和图表目录、自由绘图、读表分析、文档首页、任务指南、引擎快速开始与 Mermaid 指南使用 1440 px 窗口。基础图形、柱状图、文档首页和任务指南另测 390 px 窄屏。
- 等待页面就绪且网络空闲后，按文件去重，统计已请求的 JS 和 CSS，包含预载和 Worker。每个文件独立按 gzip 第 9 级压缩再求和。HTML、字体、图片以及后续交互加载的资源单独看待。这个数字不能直接换算为加载时间。
- 完成统计后再打开源码编辑器，在首页切换粒子、图表和流程图，核对追问、参数、复制与重播，再进入 Mermaid 指南，滚动后返回并搜索。任务指南检查编辑和复制任务、整页和分节复制、Agent 章节翻页与 API 筛选。资源缺失、页面报错、交互失败或任何一页超过预算都会阻止合并。

首页直接运行 Rendx 引擎绘制粒子动画，首屏预算为 145,000 字节。订单图和 Mermaid 在选择相应场景时加载。检查首页体积时，留意 VitePress 自动生成的模块预载和首页组件对页面脚本的反向引用。

上限与受检页面一起维护在 `scripts/quality/site.mjs`。超限时先查浏览器的网络请求，确认目录是否打包了全部源码，预览时是否提前启动编辑器，普通文档是否下载了配图或搜索索引。确需调整上限时，在 PR 中列出受影响页面、前后读数及新增依赖的用途。

## 性能回退

同一台机器按交替顺序运行两侧构建，每项先预热 120 ms，再计时至少 200 ms。每轮采集 7 对独立进程的结果。

| 场景     | 计时范围                                       |
| -------- | ---------------------------------------------- |
| 队列重建 | 把包含 10,000 个矩形的场景标脏，重新收集和排序 |
| 拾取     | 在同一场景命中队列中段的矩形                   |
| 类别标度 | 对 10,000 个类别各执行一次 `band.map`          |

报告分别给出两侧耗时中位数。变化率先按每对样本计算，再取中位数。MAD 是配对变化相对其中位数的绝对偏差中位数，单位为百分点。

任一场景的耗时增幅中位数超过 30% 时，交换起始顺序再测一轮。**同一场景连续两轮各有至少 6 对增幅超过 30%** 才阻断合并。单次尖峰会保留在统计中。样本缺失、非正或非有限时检查报错。

初始阈值参考了在 Apple M3 Max、Node 22.23.2 上的五轮同版本对照，三个场景的配对变化中位数绝对值最大为 2.16%。该阈值用于捕捉持续的大幅回退。定位原因时，在空闲机器上重跑对比，再用[性能基准](../benchmarks.md)分析具体路径和真实浏览器中的帧耗时。
