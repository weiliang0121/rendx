# @weiliang0121/rendx-drag-plugin

## 0.2.4

### Patch Changes

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复缩放和快照恢复后的普通连线，清场、恢复和指针中断时结束旧手势。空格和中键平移独占指针操作，避免同时拖动节点。网格拒绝无效间距，并在过密时限制单帧绘制量。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 单指手势忽略次触点。移动端滚动接管、指针取消和插件卸载时清理预览与交互锁，拖拽和连线在通知手势结束前完成清理。
- Updated dependencies [[`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b)]:
  - @weiliang0121/rendx-engine@0.7.0
  - @weiliang0121/rendx-core@0.3.0

## 0.2.3

### Patch Changes

- [#10](https://github.com/weiliang0121/rendx/pull/10) [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 为 ESM 与 CommonJS 分别提供匹配的类型声明，修复 Node TypeScript 项目从 CommonJS 导入时的类型解析错误。
- Updated dependencies [[`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d), [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d)]:
  - @weiliang0121/rendx-core@0.2.1
  - @weiliang0121/rendx-engine@0.6.1

## 0.2.2

### Patch Changes

- [`cae8327`](https://github.com/weiliang0121/rendx/commit/cae8327c0e75335ca20a50bd5ab2cba8245669d5) - chore: 包名迁到 `@weiliang0121` scope

  所有包从 `rendx-<name>` 改名为 `@weiliang0121/rendx-<name>`，内部依赖随之改名。API 没有因为这次改名发生变化。

  ## 升级

  把依赖与 import 里的包名换成带 scope 的：

  ```diff
  - import {App} from 'rendx-engine';
  + import {App} from '@weiliang0121/rendx-engine';
  ```

  不带 scope 的 `rendx-*` 停在迁移前的版本，不再更新。新旧包不要混装：两份 engine 同时存在时，`instanceof` 与场景身份都会对不上。

- Updated dependencies [[`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03), [`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568), [`043bc8b`](https://github.com/weiliang0121/rendx/commit/043bc8b57ab866a1da9a7889339d023d02771d40), [`989b24c`](https://github.com/weiliang0121/rendx/commit/989b24cc06d3b94f72c070dd12aedf3530566617), [`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568), [`eed6d92`](https://github.com/weiliang0121/rendx/commit/eed6d92d7e4acaa8cfbf866b2001047f9db25b98), [`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03), [`cae8327`](https://github.com/weiliang0121/rendx/commit/cae8327c0e75335ca20a50bd5ab2cba8245669d5)]:
  - @weiliang0121/rendx-engine@0.6.0
  - @weiliang0121/rendx-core@0.2.0

## 0.2.1

### Patch Changes

- [`069e2a3`](https://github.com/weiliang0121/rendx/commit/069e2a39bc501716c68bf1346dcde0fd805063aa) - 集成 InteractionManager 通道锁
  - 注册 `pointer-exclusive` 通道（优先级 10）
  - 拖拽开始时获取锁，拖拽结束时释放锁
  - 通过 `app.interaction.queryTraits()` 查询元素 draggable 特征

- Updated dependencies [[`069e2a3`](https://github.com/weiliang0121/rendx/commit/069e2a39bc501716c68bf1346dcde0fd805063aa)]:
  - rendx-engine@0.5.0

## 0.2.0

### Minor Changes

- [`9c1daec`](https://github.com/weiliang0121/rendx/commit/9c1daec1606478b4858967d8e4cc2bff025b74f0) - feat(drag-plugin): 新增拖拽交互插件

  ### 核心能力
  - **拖拽状态机** — idle → pending → dragging，pointerdown 后超过 threshold（默认 3px）才进入拖拽，避免点击误触发
  - **约束系统** — 轴锁定（`axis`）、网格吸附（`grid`）、边界限制（`bounds`），按 axis → grid → bounds 顺序依次应用
  - **多选联动** — 当 `enableGroupDrag: true`（默认）且安装了 selection-plugin 时，拖拽选中集合中的节点将带动所有选中节点一起移动
  - **Escape 取消** — 拖拽中按 Escape 回滚到起始位置，触发 `drag:cancel` 事件
  - **命中委托** — `hitDelegate` 将叶子命中映射为逻辑拖拽目标（Group 场景）
  - **过滤器** — `filter` 控制哪些节点可被拖拽
  - **光标管理** — 拖拽中自动设置 `grabbing`，结束后重置

  ### 插件软感知（无硬依赖）
  - 通过 `app.getPlugin('graph')` 运行时探测 graph-plugin，存在时使用 `element.update({x,y})` 写入位置（自动触发 edge 依赖重绘）
  - 通过 `app.getPlugin('selection')` 运行时探测 selection-plugin，拖拽后主动调用 `refreshOverlay()` 刷新选框 overlay 位置
  - 通过 `app.getState('selection:selected')` 读取选中集合实现多选联动
  - 未安装对应插件时自动降级为纯 engine 模式（`target.translate()` 直接移动）

  ### 事件总线

  | 事件          | 触发时机             |
  | ------------- | -------------------- |
  | `drag:start`  | 移动超过 threshold   |
  | `drag:move`   | 每帧 pointermove     |
  | `drag:end`    | pointerup 完成       |
  | `drag:cancel` | Escape 或 `cancel()` |

  ### State

  | Key             | 类型         |
  | --------------- | ------------ |
  | `drag:dragging` | `boolean`    |
  | `drag:targets`  | `Graphics[]` |

  ### 工具函数
  - `constrainDelta` — 轴约束
  - `snapToGrid` — 网格吸附
  - `clampToBounds` — 边界限制
  - `applyConstraint` — 综合约束

  新增 33 个测试用例覆盖约束计算、拖拽流程、hitDelegate、filter、多选联动、cancel 回滚、dispose 等场景。
