# @vis/canvas

## 0.3.0

### Minor Changes

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 图层新增可选的拾取网格索引 `spatialIndex` 与 Canvas 局部重绘 `dirtyRect`，默认关闭。快照保留两项设置。修复分组改变层级后提前拾取导致下一帧绘制顺序过期的问题。

  CanvasRenderer 新增 `pixelRatio` 和 `drawRegion()`。局部绘制按设备像素对齐边界，保留相交节点的绘制顺序。无法可靠限定区域时引擎回退到整层绘制。

### Patch Changes

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复静止场景中的延迟动画、裁剪收尾、弧线和扇形动画的零值终点。文本属性变化后刷新测量与拾取范围。复用初始样式的节点独立保存顶层属性。

  Canvas 在低像素比下完整清屏。SVG 与图表静态 SVG 省略填充时留空，原先依靠默认黑色填充的图形请显式设置 `fill`。新增 `svgPaintAttributes()`，将填充与描边的重叠透明度对齐 Canvas。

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

- [`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568) - feat(canvas): 复用 Path2D；透明度与 SVG 对齐；裁剪 / 渐变表按帧回收

  ## 行为变化（升级前请核对）
  - **`opacity` 与 `fillOpacity` / `strokeOpacity` 现在相乘**，与 SVG 的语义一致。之前是「有 `fillOpacity` 就用它，否则用 `opacity`」，同一份属性在两个后端上深浅不一样。同时写了两者的节点在 Canvas 上会比以前更淡。
  - `image()` 现在吃 `opacity`（之前沿用上一次绘制留下的 `globalAlpha`）。

  ## 新增
  - `path(d, source?)`：给了 `source`（`{path2d(): Path2D}`）就用它缓存的 `Path2D`，不再每帧解析路径字符串。真实 Chromium 里 5k 路径节点整帧从 6.8ms 降到 4.1ms。
  - 裁剪路径的 `Path2D` 解析一次后复用，同一个 id 换了路径才重建。5k 节点共用一个裁剪框时整帧从 9.9ms 降到 5.2ms。

  ## 修复
  - 裁剪与渐变的 id 表只登记不回收，会随出现过的 id 无限增长。现在连续两帧没人登记的 id 会被删掉。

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

## 1.0.7

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.8

## 1.0.6

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.7

## 1.0.5

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.6

## 1.0.4

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.5

## 1.0.3

### Patch Changes

- 添加resize方法
- Updated dependencies
  - @vis/renderer@1.0.1

## 1.0.2

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.4

## 1.0.1

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.3

## 0.1.6

### Patch Changes

- Updated dependencies [7204be8]
- Updated dependencies [7204be8]
  - @vis/util@0.2.0

## 0.1.5

### Patch Changes

- Updated dependencies [449bf49]
  - @vis/util@0.1.0

## 0.1.4

### Patch Changes

- 75c4088: 1.修复 svg 和 canvas 在 dominantBaseline 样式属性上对齐的问题

## 0.1.3

### Patch Changes

- 6bf0cc6: 1.修复在 canvas 中应用 fillOpacity 之后没有重置全局透明度，导致影响 stroke 的透明度的问题

## 0.1.2

### Patch Changes

- 1.更新工作流程后的一次工程更新
- Updated dependencies
  - @vis/gradient@0.0.3
  - @vis/renderer@0.0.3
  - @vis/style@0.0.3
  - @vis/util@0.0.3

## 0.1.1

### Patch Changes

- 更新package.json配置项
- Updated dependencies
  - @vis/gradient@0.0.2
  - @vis/renderer@0.0.2
  - @vis/style@0.0.2
  - @vis/util@0.0.2

## 0.1.0

### Minor Changes

- 1.canvas 渲染器增加 globalCompositeOperation 属性配置，可以实现多种图像合成操作。
