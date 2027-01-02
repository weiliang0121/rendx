## 联动中的主图

当前主图展示分渠道单量，副图展示合计。

- 「只留下副图」要改为 `source=daily`，传 `mode=single`。沿用 `current` 会错误地保留主图。
- 「只留下主图」才沿用 `source=current` 并传 `mode=single`。仅回复已关闭，控件仍会留在页面上。
