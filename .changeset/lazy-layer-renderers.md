---
'@weiliang0121/rendx-engine': minor
'@weiliang0121/rendx-chart-plugin': patch
---

新增 `AppConfig.lazyLayers` 和 `Layer.hasRenderer`。按需模式推迟创建空层的渲染器，保留图层顺序、拾取和快照行为。默认分配方式不变。图表静态导出在内部启用按需模式，跳过空层。
