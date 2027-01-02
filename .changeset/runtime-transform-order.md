---
'@weiliang0121/rendx-runtime': patch
---

修复 `transformSeries()` 在聚合或计算变化率后将不同结果误判为并列的问题。排序与截取保留十进制计算的精度，精确并列时仍按原顺序返回。
