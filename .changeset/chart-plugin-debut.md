---
'@weiliang0121/rendx-chart-plugin': patch
---

feat(chart): 首个公开版本

以「一套场景 + 一份数据描述」为入口的图表插件，27 个示例页覆盖：

- 直角坐标与极坐标（`arc` 扇区含圆角、环孔、整圆拆两段、玫瑰图；雷达用 `closed` 折线）
- 20 个 mark：`bar` / `line` / `area` / `point` / `arc` / `box` / `violin` / `errorbar` 等，外加自定义 mark 扩展点
- 过渡：普通 mark 的 `update` 按通道插值；系列 mark（`line` / `area`）按行 key 逐点插值，中间帧画的是真实中间值连成的路径
- 三道 guide：轴（含对数轴、给定刻度）、网格、图例，外加自定义 guide 扩展点
- facet 分格、`window` 大数据的逻辑过滤 + 映射、plot 裁剪（与 SVG 后端同一份语义）
- 色卡：d3 定性色与四套设计系统灰阶，附 `sampleRamp`（按索引取样，不插值）
