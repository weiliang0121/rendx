# rendx-gradient 维护指南

把渐变配置转换成 CanvasGradient 或 SVG 渐变元素。

## 源码地图

| 入口                               | 职责                                            |
| ---------------------------------- | ----------------------------------------------- |
| [`gradient.ts`](./src/gradient.ts) | 配置与 DSL 解析、区域转换、色标和 Canvas 缓存。 |

## 修改约束

- Canvas 与 SVG 使用同一份配置。修改径向渐变、region 或缓存键时，覆盖方向和区域变化。
- 结构化配置和字符串都支持小数色标。字符串语法允许省略逗号后的空格，颜色中的逗号需保留。指定 `region` 后径向半径按长边缩放。

## 验证

从仓库根目录运行 `pnpm test packages/gradient/tests`。

| 测试                                                                                                           | 覆盖内容                      |
| -------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| [`gradient.test.ts`](./tests/gradient.test.ts)、[`gradient-options.test.ts`](./tests/gradient-options.test.ts) | DSL、结构化配置、区域与后端。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/gradient.md) · [版本记录](./CHANGELOG.md)
