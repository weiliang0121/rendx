# Rendx 仓库维护指南

## 工作区

Rendx 是 TypeScript 2D 场景图引擎，支持 Canvas 2D 和 SVG。使用 pnpm workspace、Turborepo、tsup、Vitest、ESLint、Prettier 与 Changesets。Node.js 要求和 pnpm 固定版本以根目录 `package.json` 为准。

| 目录               | 职责                                                  |
| ------------------ | ----------------------------------------------------- |
| `packages/*/src`   | 各包实现与公开入口 `main.ts`                          |
| `packages/*/tests` | 行为与 API 测试                                       |
| `pixel/`           | Chromium、Firefox 和 WebKit 的 Canvas 与 SVG 像素断言 |
| `bench/`           | 空后端与真实后端基准                                  |
| `playground/`      | 引擎示例、图表示例和图编辑器                          |
| `docs/`            | VitePress 指南、API、包参考和维护文档                 |

先阅读目标包的 `AGENTS.md`。公开用法见 [文档入口](./README.md#阅读路线)，开发命令见 [本地开发](./docs/guide/development.md)。分支与 PR 遵循 [贡献说明](./CONTRIBUTING.md)，正式发布见 [npm 发布](./docs/guide/publishing.md)。

## 模块与编码约定

- 跨包依赖通过 `@weiliang0121/rendx-<name>` 引用，并在包清单中声明 `workspace:^`。以各包 `package.json` 核对真实依赖。工具和几何包供渲染器与引擎使用，插件依赖引擎，保持依赖无环。
- 包入口为 `src/main.ts`，使用命名导出。外部类型用 `import type`；公开选项优先用 `interface`。TypeScript 开启 strict，构建目标 ES2020，输出 ESM、CJS 和 DTS，仓内包在 tsup 中外部化。
- 类用 PascalCase，函数用 camelCase，工厂以 `create` 开头，常量用 UPPER_SNAKE_CASE。私有字段使用 `#`。逐节点逐帧访问的热字段可使用 TypeScript `private _x`，避免 ES2020 产物中的 WeakMap 查找。
- 矩阵与向量运算复用 gl-matrix。引入 DOM、`OffscreenCanvas`、`Path2D` 和 rAF 时，保持各包现有的运行环境边界。

## 引擎与插件约束

- 形状更新走 `shape.from()` / `shape.options()`，以同步几何、路径缓存和包围盒。样式更新走 `attrs`。渲染由层调度，修改时核对 `dirty`、`needUpdate` 与世界矩阵传播。
- `Scene.add(child)` 追加到默认层，指定插入位置用 `Layer.add(child, index)` 或 `Group.add(child, index)`。`App.render()` 同步绘制脏层，`App.advance(time)` 推进帧；测试动画直接提供时间戳。
- 交互插件通过 `InteractionManager` 协调。进入手势时检查 `pointer-exclusive`，优先级为 chart 刷选 25、connect 15、drag 10、selection 5、zoom 平移 0。用 `matchesPointer()` 过滤移动事件，用 `bindPointerEnd()` 处理松手、取消、失焦和抢占。结束手势或释放插件时释放锁。
- 跨插件能力用 `queryTraits()` 查询，保留选择插件对声明状态的兼容读取。恢复快照时，在 `beforeRestore()` 结束旧手势，在 `afterRestore()` 按稳定标识重新绑定跨插件引用。
- 状态键由 `Plugin.state` 声明。读未声明键返回 `undefined`，写未声明键抛错。可选插件通过 `app.getPlugin()` 探测并处理缺失。插件声明层由 `app.use()` 获取，`app.clear()` 后由插件管理自己的节点引用。
- 图表以通道、标度、坐标系、mark 和 guide 生成引擎节点。每张图声明五个逻辑层，实际层级取决于已占用的索引。启用 `lazyLayers` 后，统计已分配的画布用 `layer.hasRenderer`。

## 验证

| 修改范围                   | 验证入口                                                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| 源码与契约                 | `pnpm lint`、`pnpm typecheck`、`pnpm test`                                                |
| 后端、包围盒、命中或可见性 | 再运行 `pnpm test:pixel`，首次安装用 `pnpm exec playwright install chromium --only-shell` |
| 文档                       | `pnpm format:check`、`pnpm --filter rendx-docs build`；可运行示例应对照源码和测试         |
| 公开 API、包体积或性能     | `pnpm quality:check --ref origin/main`，对比口径见[合并前检查](./docs/guide/quality.md)   |
| 发布包                     | `pnpm release:check`，验证打包、安装和两种模块入口                                        |

单元测试、像素测试和根类型检查解析到源码。Playground 的独立类型检查消费 `dist` 中的声明文件。

## 文档分工

- 根 README 提供安装、最小示例和阅读入口。包 README 由 `scripts/package-readmes.mjs` 生成，编辑模板后运行 `pnpm build && pnpm readmes`。
- `docs/guide/` 按学习顺序组织，`docs/api/`、`docs/packages/` 用于按名称查阅。包级 `AGENTS.md` 记录实现入口、维护约束和验证点。
- 对齐当前可执行行为。编辑公开示例时使用完整包名。把版本变动保留在对应包的 `CHANGELOG.md`。继续阶段任务前先读[路线图](./docs/roadmap.md)，按其中的验收目标核对进度。

## 子 agent 的模型与推理强度

每次使用子 agent，按任务的复杂度、不确定性、影响范围和验证难度分别选择 6.2 或更高的模型与推理强度。根据环境实际提供的模型能力和可用参数配置，留出适度余量，并在任务超出预期或结果不可靠时重新评估。

通过工具支持的参数落实配置。若环境无法单独配置，按实际限制执行。主 agent 负责提供上下文、整合结果并完成必要验证。
