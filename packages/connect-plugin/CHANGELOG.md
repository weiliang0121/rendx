# Changelog

## 0.3.3

### Patch Changes

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复缩放和快照恢复后的普通连线，清场、恢复和指针中断时结束旧手势。空格和中键平移独占指针操作，避免同时拖动节点。网格拒绝无效间距，并在过密时限制单帧绘制量。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - History 新增 `begin()` 和 `HistoryStep`，支持暂存操作前的快照，成功后提交，取消时保留重做记录。Connect 跳过重复边时会发出 `connect:cancel`。Selection 卸载时移除自己的覆盖层节点，支持与 Connect 共用图层时反复重装。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 框选、连线吸附、小地图和视口适配跳过隐藏目标。框选也会跳过不响应指针的叶子节点。修复拖拽回滚或历史回放后选框位置滞后、复用自定义覆盖节点时裁剪范围未更新，以及重装 Zoom 后焦点缩放偏移的问题。

  Connect 建边抛错时清理预览、端点和交互锁，发送取消事件供宿主丢弃暂存步骤，再抛出原始异常。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 单指手势忽略次触点。移动端滚动接管、指针取消和插件卸载时清理预览与交互锁，拖拽和连线在通知手势结束前完成清理。
- Updated dependencies [[`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b)]:
  - @weiliang0121/rendx-engine@0.7.0
  - @weiliang0121/rendx-core@0.3.0

## 0.3.2

### Patch Changes

- [#10](https://github.com/weiliang0121/rendx/pull/10) [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 为 ESM 与 CommonJS 分别提供匹配的类型声明，修复 Node TypeScript 项目从 CommonJS 导入时的类型解析错误。
- Updated dependencies [[`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d), [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d)]:
  - @weiliang0121/rendx-core@0.2.1
  - @weiliang0121/rendx-engine@0.6.1

## 0.3.1

### Patch Changes

- [`ff53ea3`](https://github.com/weiliang0121/rendx/commit/ff53ea34bd4065232c1b43eef5b884ff2d234616) - 修好 `connectable: true` 模式的重复边检测

  判重里「两端都没有端口信息」用的是 `!data` 判断，而 `Graphics.data` 默认就是 `{}`——
  `!{}` 恒为假，那条分支从来没进去过。结果是：节点级连接（`connectable: true`）连两次会
  建出两条相同的边，而 PortResolver 模式反而正常——文档里写的「节点 ID 相同即为重复」只
  在后一种模式下成立。

  改为和 `#buildEdgeData` 用同一条判据：`data` 是**非空对象**才算有端口信息。空 `{}` 与
  没有 `data` 现在是同一件事（都是「没有端口」），节点 ID 相同即判为重复；两端都带端口时
  仍逐个比较端口 data。

  纯引擎模式（无 graph-plugin）不受影响：那条路本来就不做重复检测。

- [`40baefb`](https://github.com/weiliang0121/rendx/commit/40baefb0d3ddd2004e557981a72326e8decf76d6) - `edgeType` 允许显式传 `null`

  内部一直是 `edgeType: string | null`（`options.edgeType ?? null`），但公开的选项类型只写了
  `string`，于是「这里就是不要边类型」只能靠省略这个键来表达，写 `null` 会过不了类型检查。
  类型跟着内部实际语义走：`edgeType?: string | null`。行为没变。

- [`043bc8b`](https://github.com/weiliang0121/rendx/commit/043bc8b57ab866a1da9a7889339d023d02771d40) - 预览线离层后会自愈；新增 `clear()` 响应 `app.clear()`

  预览线是常驻节点，但只在 `install()` 时挂一次，之后只改 shape 与 `display`。层被别人清空
  （`app.clear()`，或同层插件重建自己的节点）之后它就成了一个离层节点：手在动、屏幕上什么都没有，
  也不报错。现在每次显示前先确认它还在层上，不在就挂回去（必要时重建）。

  `clear()` 顺手丢掉纯引擎模式的连接记录——那些线挂在场景层上，端点指向的元素已经不在场景里了，
  留着只会是一条指向空处的线。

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

## 0.3.0

### Minor Changes

- [`069e2a3`](https://github.com/weiliang0121/rendx/commit/069e2a39bc501716c68bf1346dcde0fd805063aa) - 集成 InteractionManager 及多项修复
  - 集成 InteractionManager 通道锁，连线开始时获取 `pointer-exclusive` 锁，结束时释放
  - 通过 `app.interaction.queryTraits()` 查询 connectable 端口，替代旧版 className 硬编码
  - 修复 anchor 计算使用局部坐标的 bug，改为世界坐标
  - 修复重复边检测逻辑，正确判断 sourceId/targetId 组合

### Patch Changes

- Updated dependencies [[`069e2a3`](https://github.com/weiliang0121/rendx/commit/069e2a39bc501716c68bf1346dcde0fd805063aa)]:
  - rendx-engine@0.5.0

## 0.2.0

### Minor Changes

- [`ca9c014`](https://github.com/weiliang0121/rendx/commit/ca9c01452ce527aa3cb98044134de0e50a9898e3) - feat: 新增 rendx-connect-plugin 连线交互插件
  - 支持纯引擎模式和 graph-plugin 集成两种边创建路径
  - className 标记可连接端口，吸附检测自动对齐
  - parent chain 自动桥接：从端口 Graphics 溯源 element ID
  - 预览线、Escape 取消、canConnect 过滤、自环控制
  - 与 drag-plugin 互斥：拖拽中不触发连接
  - 32 个测试用例全部通过

### Patch Changes

- Updated dependencies [[`f7a3d1b`](https://github.com/weiliang0121/rendx/commit/f7a3d1ba29eb94cf4dc2b825b0e04d0a74f1eb7f)]:
  - rendx-engine@0.4.1

All notable changes to this project will be documented in this file.
