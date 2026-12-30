---
'@weiliang0121/rendx-chart-plugin': minor
---

新增图表工具的 JSON Schema、结构化输入校验和带字段路径的错误结果，支持浅色、深色和自定义主题。Node.js 和浏览器均可导出 SVG，浏览器还可合成 Canvas 或导出 PNG。

同一 App 可通过不同的 `id` 安装多张图表，分别更新、交互和卸载。修复数字键与同名字符串键导致图元命名冲突的问题。

`ChartPlugin.name` 和 `ChartPlugin.layers` 改为只读属性。创建图表时用 `id` 指定实例，避免安装后再改名。具名图表的层名随实例变化，类型从固定字符串联合扩展为 `string`。需要定位图层时，读取实例的 `layerNames`。
