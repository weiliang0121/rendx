# 覆盖层节点的复用

框选、悬停、刷选与连线预览需要频繁更新临时图形。覆盖层的节点生命周期取决于节点所有者和同一时刻需要的数量。

## 默认节点

| 场景                         | 策略                                                |
| ---------------------------- | --------------------------------------------------- |
| 单个预览、刷选框或框选矩形   | 首次需要时挂载，后续通过 `setDisplay()` 控制显隐    |
| 多个选中框或 tooltip 文本    | 按需扩充节点池，隐藏本次未使用的节点                |
| 用户返回的 Selection overlay | 按本次返回的节点集合挂载和移除                      |
| 自定义 chart guide           | 返回 `GuideNodeSpec[]` 描述，图表按 id 管理实际节点 |

隐藏使用 `display: false`，此时节点及其后代退出 tick、更新、绘制和命中。再次显示时用 `shape.from()` 更新几何。

## 公开状态与生命周期

`chart.tooltipNodes` 返回正在显示的节点，隐藏时为 `[]`。`chart.brushNode` 返回显示中的刷选框或 `null`。`chart.brushSelection` 保存已选出的行和范围，低于阈值的手势保留已有选择。

`app.clear()` 会摘除覆盖层里的节点。插件通过 `clear()` 丢弃失效引用，再按需重建。`restoreFromJSON()` 保留插件声明层；多个插件共享一层时，恢复插件只处理自己拥有的节点。

相关测试位于 `packages/selection-plugin/tests/selection-plugin.test.ts`、`packages/chart-plugin/tests/interaction.test.ts` 和 `packages/connect-plugin/tests/connect-plugin.test.ts`。
