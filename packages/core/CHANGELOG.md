# @dye/core

## 0.3.1

### Patch Changes

- [#20](https://github.com/weiliang0121/rendx/pull/20) [`f4fba2b`](https://github.com/weiliang0121/rendx/commit/f4fba2b618e8d0ea3230bcb7aac52fb8ae7fc7c6) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复极小数值区间的刻度步长倒数溢出，避免线性轴绘制和 SVG 导出时报数组长度错误。倒数无法表示时，`tickIncrement` 返回实际正步长，`ticks` 保留落在刻度上的端点并去除重复值，`Bin` 按实际刻度分箱。倒数仍可表示时，防止往返舍入让刻度越界或让取整区间漏掉原始端点。

## 0.3.0

### Minor Changes

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复静止场景中的延迟动画、裁剪收尾、弧线和扇形动画的零值终点。文本属性变化后刷新测量与拾取范围。复用初始样式的节点独立保存顶层属性。

  Canvas 在低像素比下完整清屏。SVG 与图表静态 SVG 省略填充时留空，原先依靠默认黑色填充的图形请显式设置 `fill`。新增 `svgPaintAttributes()`，将填充与描边的重叠透明度对齐 Canvas。

### Patch Changes

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复分类名与对象内置属性重名时的分组错误。在没有 DOM 的运行环境中，`isHTMLElement()` 返回 `false`。

## 0.2.1

### Patch Changes

- [#10](https://github.com/weiliang0121/rendx/pull/10) [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 为 ESM 与 CommonJS 分别提供匹配的类型声明，修复 Node TypeScript 项目从 CommonJS 导入时的类型解析错误。

## 0.2.0

### Minor Changes

- [`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568) - feat(core): `IGraphicsRenderer.path()` 可带 Path2D 来源，新增可选的 `flush()`

  - `path(path, source?)`：`source` 是 `PathSource`（`{path2d(): Path2D}`）。持有路径的一方自己缓存、自己失效，Canvas 后端直接取，不必每帧把字符串重新解析。SVG 后端忽略它。
  - `flush?()`：一帧画完时调用。保留模式的后端在这里回收上一帧多出来的元素；立即模式的后端不需要实现。

  两处都是可选的，现有的自定义渲染器不需要改。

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

## 0.1.1

### Patch Changes

- [`c100f35`](https://github.com/weiliang0121/rendx/commit/c100f3508027b5dc8ca97a07276801b34d1a1c62) - 补全单元测试覆盖，新增各包测试文件，覆盖核心 API 和主要功能路径；修复 rendx-dom 缺失 tsconfig.json 导致的 DTS 构建错误

## 0.1.0

### Minor Changes

- [`cc65501`](https://github.com/weiliang0121/rendx/commit/cc6550104e620d584321faaa05e7b92cd30cf00c) - 发布第一个正式版本

## 0.0.1

### Patch Changes

- 03f0d74: 发布准备：
  - 所有包添加 license、description、repository、homepage、keywords 元数据
  - 添加 MIT LICENSE 文件
  - 更新 README.md（完整架构图、快速上手、徽章）
  - 添加 GitHub Actions CI/CD 及 GitHub Pages 部署工作流
