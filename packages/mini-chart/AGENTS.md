# rendx-mini-chart 维护指南

为表格等紧凑容器绘制行内 SVG。由宿主管理挂载、数据更新与回收。

## 生命周期与几何

- [main.ts](./src/main.ts) 管理单个 SVG 的生命周期。更新输入先验证，失败时保留已有画面。
- [drawing.ts](./src/drawing.ts) 准备几何并调用 SVG 后端。箱线复用 `createBoxY()`，二维码把每行的连续黑色模块合并为同一个路径的子路径。
- 折线、柱状和面积图保留缺失样本的位置。折线和面积按连续样本分段，柱状图按填色合并路径。值域和基线须在更新前验证。
- 依赖保持在 SVG 后端和几何层。尺寸调整须复用同一个 SVG，连续重绘遵循 `clear()` 与 `flush()`。
- 缺少 `label` 时根元素标为装饰图。改动时核对行复用前后的名称与角色。

## 验证

[实例测试](./tests/mini-chart.test.ts)覆盖更新、尺寸和释放，[序列测试](./tests/series.test.ts)覆盖缺失值、基线和共用值域。运行 `pnpm test packages/mini-chart/tests`、`pnpm typecheck` 和 `pnpm --filter @weiliang0121/rendx-mini-chart build`。公开用法见[包参考](../../docs/packages/mini-chart.md)。
