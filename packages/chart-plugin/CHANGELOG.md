# @weiliang0121/rendx-chart-plugin

## 0.1.3

### Patch Changes

- [#10](https://github.com/weiliang0121/rendx/pull/10) [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 为 ESM 与 CommonJS 分别提供匹配的类型声明，修复 Node TypeScript 项目从 CommonJS 导入时的类型解析错误。
- Updated dependencies [[`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d), [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d)]:
  - @weiliang0121/rendx-core@0.2.1
  - @weiliang0121/rendx-ease@0.1.3
  - @weiliang0121/rendx-engine@0.6.1

## 0.1.2

### Patch Changes

- `createArcMark({gap})` 为圆环扇区绘制像素等宽的平行缝。窄扇区按角宽缩小间隙，圆角沿切边计算。
- 修复轴、网格和图例在淡入后意外透明的问题。辅助元素的动画状态独立于配置样式，自定义 guide 淡入到指定的不透明度。

## 0.1.1

### Patch Changes

- [`043bc8b`](https://github.com/weiliang0121/rendx/commit/043bc8b57ab866a1da9a7889339d023d02771d40) - 响应 `app.clear()`：丢掉已离层的节点，并按同一份 spec 重画

  提示框 / 刷选框的池、guide 节点、过渡引擎里的引用全部作废；spec、编码、标度不动——它们是
  「要画什么」，节点是「已经画出来的那些」。只清不建的话，`clear()` 之后五个层都是空的，而
  `#cells` 仍指着旧节点：画面空白，控制台一句都没有，直到下一次改数据。

  `GuideRenderer.clear()` 顺带丢掉节点表：`render()` 按 id 复用，表里留着离层节点时它会以为
  「这个 id 已经有了」，于是只改样式、不重新挂层。

- [`989b24c`](https://github.com/weiliang0121/rendx/commit/989b24cc06d3b94f72c070dd12aedf3530566617) - feat(chart): 首个公开版本

  以「一套场景 + 一份数据描述」为入口的图表插件，27 个示例页覆盖：

  - 直角坐标与极坐标（`arc` 扇区含圆角、环孔、整圆拆两段、玫瑰图；雷达用 `closed` 折线）
  - 20 个 mark：`bar` / `line` / `area` / `point` / `arc` / `box` / `violin` / `errorbar` 等，外加自定义 mark 扩展点
  - 过渡：普通 mark 的 `update` 按通道插值；系列 mark（`line` / `area`）按行 key 逐点插值，中间帧画的是真实中间值连成的路径
  - 三道 guide：轴（含对数轴、给定刻度）、网格、图例，外加自定义 guide 扩展点
  - facet 分格、`window` 大数据的逻辑过滤 + 映射、plot 裁剪（与 SVG 后端同一份语义）
  - 色卡：d3 定性色与四套设计系统灰阶，附 `sampleRamp`（按索引取样，不插值）

- [`af654d2`](https://github.com/weiliang0121/rendx/commit/af654d21063c4a1036fc1e2cf3efecf6cb609108) - 修好对数标度在负域上的 `nice()`

  `logNice()` 里「向下取整」对幅值做 `Math.floor`、再乘 `Math.sign(x)`，所以负数的取整方向
  反了：`[-90, -2]` 会被取整成 `[-10, -10]`——一个零宽的域。域宽为 0 之后 `map()` 走
  「平铺」分支，全负数据在对数轴上会被全部画在正中，而刻度数量算出来是 0。

  改为按符号分别扩边：正数用 `floor/ceil`，负数用 `ceil/floor` 再翻回符号，反向域同样
  保持方向。`[2, 90]` 仍是 `[1, 100]`、`[90, 2]` 仍是 `[100, 1]`、`[1, 100]` 不变；
  `[-90, -2]` 现在是 `[-100, -1]`。

  `nice()` 仍返回一把新标度，不就地修改入参。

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
  - @weiliang0121/rendx-ease@0.1.2
