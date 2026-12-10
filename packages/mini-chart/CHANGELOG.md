# @weiliang0121/rendx-mini-chart

## 0.1.1

### Patch Changes

- [#10](https://github.com/weiliang0121/rendx/pull/10) [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 为 ESM 与 CommonJS 分别提供匹配的类型声明，修复 Node TypeScript 项目从 CommonJS 导入时的类型解析错误。
- Updated dependencies [[`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d)]:
  - @weiliang0121/rendx-path@0.2.2
  - @weiliang0121/rendx-shape@0.1.4
  - @weiliang0121/rendx-svg@0.2.1

## 0.1.0

- 提供单 SVG 的行内进度条、分段条、横向箱线图和二维码矩阵绘制。
- 支持更新、调整尺寸与回收。二维码按水平连续模块压缩为一个路径。
- 支持无轴折线、柱状图和面积图，保留缺失样本位置，可共用值域比较多行数据。
