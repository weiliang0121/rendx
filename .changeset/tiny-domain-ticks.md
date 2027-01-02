---
'@weiliang0121/rendx-core': patch
---

修复极小数值区间的刻度步长倒数溢出，避免线性轴绘制和 SVG 导出时报数组长度错误。倒数无法表示时，`tickIncrement` 返回实际正步长，`ticks` 保留落在刻度上的端点并去除重复值，`Bin` 按实际刻度分箱。
