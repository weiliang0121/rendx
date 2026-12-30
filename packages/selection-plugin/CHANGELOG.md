# @weiliang0121/rendx-selection-plugin

## 0.2.5

### Patch Changes

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复缩放和快照恢复后的普通连线，清场、恢复和指针中断时结束旧手势。空格和中键平移独占指针操作，避免同时拖动节点。网格拒绝无效间距，并在过密时限制单帧绘制量。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - History 新增 `begin()` 和 `HistoryStep`，支持暂存操作前的快照，成功后提交，取消时保留重做记录。Connect 跳过重复边时会发出 `connect:cancel`。Selection 卸载时移除自己的覆盖层节点，支持与 Connect 共用图层时反复重装。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 框选、连线吸附、小地图和视口适配跳过隐藏目标。框选也会跳过不响应指针的叶子节点。修复拖拽回滚或历史回放后选框位置滞后、复用自定义覆盖节点时裁剪范围未更新，以及重装 Zoom 后焦点缩放偏移的问题。

  Connect 建边抛错时清理预览、端点和交互锁，发送取消事件供宿主丢弃暂存步骤，再抛出原始异常。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 单指手势忽略次触点。移动端滚动接管、指针取消和插件卸载时清理预览与交互锁，拖拽和连线在通知手势结束前完成清理。
- Updated dependencies [[`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b)]:
  - @weiliang0121/rendx-engine@0.7.0
  - @weiliang0121/rendx-core@0.3.0

## 0.2.4

### Patch Changes

- [#10](https://github.com/weiliang0121/rendx/pull/10) [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 为 ESM 与 CommonJS 分别提供匹配的类型声明，修复 Node TypeScript 项目从 CommonJS 导入时的类型解析错误。
- Updated dependencies [[`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d), [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d)]:
  - @weiliang0121/rendx-bounding@0.2.1
  - @weiliang0121/rendx-core@0.2.1
  - @weiliang0121/rendx-engine@0.6.1

## 0.2.3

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

- [`11cb48c`](https://github.com/weiliang0121/rendx/commit/11cb48ccc750bd655012e33284a93421329466a8) - 覆盖层节点改为池化：选中框 / 悬停框的默认矩形按需扩池，多出来的用 `display = false` 隐藏，
  不再每次 `refreshOverlay()` 都 `removeChildren()` + 重建（拖动时每帧都会刷新）。`renderOverlay`
  返回的自定义节点仍按需挂/摘。读 `getLayer('selection')` 的组时注意：组内会保留已隐藏的池节点，
  判断显隐看 `display`，不要用 `children.length`。

- [`043bc8b`](https://github.com/weiliang0121/rendx/commit/043bc8b57ab866a1da9a7889339d023d02771d40) - `deserialize()` 不再清空整个 `selection` 层：只摘自己的三个覆盖层节点，并新增 `clear()`

  这一层与 `connect-plugin` 共用。`restoreFromJSON()` 保留插件层之后，`deserialize()` 里的
  `layer.removeChildren()` 会把同层别人的常驻节点一起删掉——连线预览线就是受害者，它只在
  `install()` 时挂一次，于是「撤销一次之后再连线看不到预览线」。

  - `deserialize()`：只移除 `__sel_boxes__` / `__sel_hover__` / 框选矩形，再重建容器与池
  - `clear()`：`app.clear()` 清空各层之后调用，重建容器并清掉选中集（广播一次 `selection:change`）

- Updated dependencies [[`eed6d92`](https://github.com/weiliang0121/rendx/commit/eed6d92d7e4acaa8cfbf866b2001047f9db25b98), [`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03), [`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568), [`043bc8b`](https://github.com/weiliang0121/rendx/commit/043bc8b57ab866a1da9a7889339d023d02771d40), [`989b24c`](https://github.com/weiliang0121/rendx/commit/989b24cc06d3b94f72c070dd12aedf3530566617), [`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568), [`eed6d92`](https://github.com/weiliang0121/rendx/commit/eed6d92d7e4acaa8cfbf866b2001047f9db25b98), [`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03), [`cae8327`](https://github.com/weiliang0121/rendx/commit/cae8327c0e75335ca20a50bd5ab2cba8245669d5)]:
  - @weiliang0121/rendx-bounding@0.2.0
  - @weiliang0121/rendx-engine@0.6.0
  - @weiliang0121/rendx-core@0.2.0

## 0.2.2

### Patch Changes

- [`069e2a3`](https://github.com/weiliang0121/rendx/commit/069e2a39bc501716c68bf1346dcde0fd805063aa) - 集成 InteractionManager 通道锁
  - 注册 `pointer-exclusive` 通道（优先级 5）
  - 在 click/hover/marquee 事件入口检查通道锁状态，被其他插件锁定时跳过处理
  - 保留 state 软感知作为向后兼容 fallback

- Updated dependencies [[`069e2a3`](https://github.com/weiliang0121/rendx/commit/069e2a39bc501716c68bf1346dcde0fd805063aa)]:
  - rendx-engine@0.5.0

## 0.2.1

### Patch Changes

- [`9c1daec`](https://github.com/weiliang0121/rendx/commit/9c1daec1606478b4858967d8e4cc2bff025b74f0) - feat(selection-plugin): 新增 `refreshOverlay()` 公开方法
  - 新增 `refreshOverlay()` 方法，暴露内部选框 overlay 刷新能力
  - 供外部插件（如 drag-plugin）在移动节点后主动调用，确保选中框/悬停框与节点位置同步
  - 遵循「谁改谁通知」原则：drag-plugin 作为位置修改方，主动通知 selection-plugin 刷新

## 0.2.0

### Minor Changes

- [`f1cb892`](https://github.com/weiliang0121/rendx/commit/f1cb892ad9f30e7760b804e886718f15bbdff51f) - feat(selection-plugin): 新增光标样式管理和 renderOverlay 自定义覆盖层

  ### 光标样式
  - 悬停到可选节点时自动设置 `pointer` 光标
  - 框选拖拽中设置 `crosshair` 光标
  - 离开节点/框选结束/dispose 时自动重置光标
  - 通过 `app.setCursor()` / `app.resetCursor()` 统一管理

  ### renderOverlay
  - 新增 `renderOverlay` 配置项，支持自定义选中/悬停覆盖层渲染
  - 默认绘制虚线矩形（基于 worldBBox），可返回自定义 Node（如路径描边）
  - 适配路径类节点（曲线边）的选中效果

  新增 5 个光标样式测试用例

### Patch Changes

- Updated dependencies [[`f1cb892`](https://github.com/weiliang0121/rendx/commit/f1cb892ad9f30e7760b804e886718f15bbdff51f)]:
  - rendx-engine@0.4.0
