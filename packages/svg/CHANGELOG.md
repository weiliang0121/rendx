# @vis/svg

## 0.2.2

### Patch Changes

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复静止场景中的延迟动画、裁剪收尾、弧线和扇形动画的零值终点。文本属性变化后刷新测量与拾取范围。复用初始样式的节点独立保存顶层属性。

  Canvas 在低像素比下完整清屏。SVG 与图表静态 SVG 省略填充时留空，原先依靠默认黑色填充的图形请显式设置 `fill`。新增 `svgPaintAttributes()`，将填充与描边的重叠透明度对齐 Canvas。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 清场时释放渲染队列中的旧节点，清场和恢复快照后停止向旧节点派发悬停事件。无图层的 Scene 可直接拾取最新节点。合并大图层队列时避免超出函数参数个数上限。

  直接使用 SvgRenderer 时，`clear()` 会重置绘制属性，避免继续引用上一帧的渐变和裁剪。每帧请在 `clear()` 后重新调用 `setAttributes()`。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 统一场景与图层的坐标换算，修复调整尺寸后缩放丢失、裁剪区拦截点击和渐变区域未随图形更新的问题。同页的 SVG 实例分别管理渐变与裁剪定义。

  Graphics 新增 `localToWorld()` 和 `worldToLocal()`。场景变换不可逆时，`Scene.position()` 返回 `null`，直接解构返回值的调用方需先判空。快照保留普通层、组和节点的基准矩阵与独立变换设置。新增 `bindPointerEnd()` 和 `matchesPointer()` 以统一指针手势的结束与取消。插件可通过 `beforeRestore()` 和 `afterRestore()` 结束旧手势并重绑引用，安装失败后可以重试。

- Updated dependencies [[`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b)]:
  - @weiliang0121/rendx-core@0.3.0
  - @weiliang0121/rendx-gradient@0.1.4
  - @weiliang0121/rendx-dom@0.1.4

## 0.2.1

### Patch Changes

- [#10](https://github.com/weiliang0121/rendx/pull/10) [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 为 ESM 与 CommonJS 分别提供匹配的类型声明，修复 Node TypeScript 项目从 CommonJS 导入时的类型解析错误。
- Updated dependencies [[`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d)]:
  - @weiliang0121/rendx-core@0.2.1
  - @weiliang0121/rendx-dom@0.1.3
  - @weiliang0121/rendx-gradient@0.1.3

## 0.2.0

### Minor Changes

- [`989b24c`](https://github.com/weiliang0121/rendx/commit/989b24cc06d3b94f72c070dd12aedf3530566617) - feat(svg): 渲染 `clipPath` 定义

  - `SvgRenderer.clipPath()` 写出 `<clipPath><path>` 并挂进 `defs`，与 canvas 后端的 `ctx.clip()` 对齐，同一份场景在两种后端下裁出同样的范围。
  - 按 id 去重：`draw()` 是逐节点调过来的，N 个节点共用一个裁剪框时只留一份定义；否则 defs 会随节点数线性膨胀，而 `url(#id)` 只认第一个。
  - `#setup`（清空 defs）时同步重置去重表，否则第二帧起不再写裁剪定义。

- [`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568) - feat(svg): 改为保留模式，跨帧复用 DOM

  之前每帧 `clear()` 都把整棵 DOM 清空重建。现在 `clear()` 只把复用游标拨回开头，绘制时按顺序认领上一帧的元素（标签对得上就复用、只写变了的属性），画完由 `flush()` 摘掉多余的。场景没变的一帧不产生任何 DOM 写入；真实 Chromium 里 2k 矩形整帧从 7.1ms 降到 1.7ms（只算脚本侧）。

  ## 行为变化（升级前请核对）
  - **`clear()` 之后 DOM 不会立刻变空。** 一帧是 `clear()` → 绘制 → `flush()`。引擎会调 `flush()`；单独使用 `SvgRenderer` 时，`clear()` 排的微任务会兜底收尾，需要同步看到结果就自己调 `flush()`。
  - 元素身份跨帧保留：外部拿着的元素引用在下一帧可能已经是另一个节点的图形。

  ## 新增
  - `flush()`。
  - 渐变定义按 id 去重并跨帧保留（之前同一个渐变被 N 个节点引用就写 N 份）；签名变了才重建。
  - 裁剪定义跨帧保留，路径变了只改那一个 `d`。
  - 上一帧有、这一帧没有的属性会被摘掉。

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

- Updated dependencies [[`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568), [`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03), [`cae8327`](https://github.com/weiliang0121/rendx/commit/cae8327c0e75335ca20a50bd5ab2cba8245669d5)]:
  - @weiliang0121/rendx-core@0.2.0
  - @weiliang0121/rendx-dom@0.1.2
  - @weiliang0121/rendx-gradient@0.1.2

## 0.1.1

### Patch Changes

- [`c100f35`](https://github.com/weiliang0121/rendx/commit/c100f3508027b5dc8ca97a07276801b34d1a1c62) - 补全单元测试覆盖，新增各包测试文件，覆盖核心 API 和主要功能路径；修复 rendx-dom 缺失 tsconfig.json 导致的 DTS 构建错误

- Updated dependencies [[`c100f35`](https://github.com/weiliang0121/rendx/commit/c100f3508027b5dc8ca97a07276801b34d1a1c62)]:
  - rendx-core@0.1.1
  - rendx-dom@0.1.1
  - rendx-gradient@0.1.1

## 0.1.0

### Minor Changes

- [`cc65501`](https://github.com/weiliang0121/rendx/commit/cc6550104e620d584321faaa05e7b92cd30cf00c) - 发布第一个正式版本

### Patch Changes

- Updated dependencies [[`cc65501`](https://github.com/weiliang0121/rendx/commit/cc6550104e620d584321faaa05e7b92cd30cf00c)]:
  - rendx-gradient@0.1.0
  - rendx-core@0.1.0
  - rendx-dom@0.1.0

## 0.0.1

### Patch Changes

- 03f0d74: 发布准备：
  - 所有包添加 license、description、repository、homepage、keywords 元数据
  - 添加 MIT LICENSE 文件
  - 更新 README.md（完整架构图、快速上手、徽章）
  - 添加 GitHub Actions CI/CD 及 GitHub Pages 部署工作流
- Updated dependencies [03f0d74]
  - @dye/core@0.0.1
  - @dye/dom@0.0.1
  - @dye/gradient@0.0.1

## 1.0.1

### Patch Changes

- 添加resize方法
- Updated dependencies
  - @vis/renderer@1.0.1

## 0.0.3

### Patch Changes

- 1.更新工作流程后的一次工程更新
- Updated dependencies
  - @vis/gradient@0.0.3
  - @vis/renderer@0.0.3
  - @vis/style@0.0.3

## 0.0.2

### Patch Changes

- 更新package.json配置项
- Updated dependencies
  - @vis/gradient@0.0.2
  - @vis/renderer@0.0.2
  - @vis/style@0.0.2
