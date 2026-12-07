---
'@weiliang0121/rendx-engine': minor
---

refactor(engine): 删掉零调用的便利方法与死兜底

这些方法在全仓（含测试、playground、bench、文档）零调用，也不在文档的变换一节里，
留着只是让「哪个才是设置变换」这个问题多六个可选答案：

- `Graphics.is(name)`：`name` 本来就是可选字段，判断类型用 `shapeType` / `type`；
  同一类的 `equals(target)` 有内部调用，保留
- `Graphics.translateX` / `translateY` / `rotateZ` / `scaleX` / `scaleY` / `scaleXY`：
  都是「在当前值上累加」的变体。真正被用的增量入口只有 `translateXY`（zoom 拖拽平移），
  保留它；其余六个从未被调用过，也没有文档
