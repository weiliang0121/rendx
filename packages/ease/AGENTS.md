# rendx-ease 维护指南

提供归一化时间到进度的缓动函数。

## 源码地图

| 入口                       | 职责                             |
| -------------------------- | -------------------------------- |
| [`ease.ts`](./src/ease.ts) | 缓动函数、幂函数工厂和名称查找。 |

## 修改约束

- 具名函数使用 quadIn 等后缀形式；easeMap 与 easing(name) 使用 inQuad 等前缀形式。
- ease(name) 对未知键返回 linear；部分过冲或弹性曲线允许超出 0–1。

## 验证

从仓库根目录运行 `pnpm test packages/ease/tests`。

| 测试                                   | 覆盖内容                     |
| -------------------------------------- | ---------------------------- |
| [`ease.test.ts`](./tests/ease.test.ts) | 端点、查找、工厂及曲线行为。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/ease.md) · [版本记录](./CHANGELOG.md)
