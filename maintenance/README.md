# Rendx 仓库维护

这里收录参与开发、验证和发布时使用的资料。要在项目中使用 Rendx，请从[快速开始](../docs/guide/getting-started.md)或[图表接入](../docs/chart/agent-harness.md)阅读。

## 开发与交付

| 任务                           | 入口                                                              |
| ------------------------------ | ----------------------------------------------------------------- |
| 安装工作区、调试示例和预览文档 | [本地开发](./guide/development.md)                                |
| 提交改动、排查 CI 和比较包体积 | [贡献说明](../CONTRIBUTING.md) · [合并前检查](./guide/quality.md) |
| 复现性能问题、添加测量场景     | [性能基准](./benchmarks.md)                                       |
| 核对版本、发布与恢复中断的批次 | [npm 发布](./guide/publishing.md)                                 |
| 回顾阶段进展与待验证的问题     | [路线图](./roadmap.md)                                            |

## Agent 与 Playground

- 在[本地 Playground](./playground.md)连接模型，复现图表交互、读图实验和 CAPiX 离线报告。源文件与验证入口见 [Agent 维护指南](../playground/agent/AGENTS.md)。
- [技术调研](./agent/overview.md)记录方案取舍。[宿主与多轮更新](./agent/runtime.md)描述工具参数、会话与选区如何协调。对外接口以 [Runtime 参考](../docs/packages/runtime.md)为准。
- [评测与失败归因](./agent/eval.md)说明如何复跑题集和核对离线基线。[实验记录](./agent/experiments.md)和[读表分析报告](./agent/analysis.md)保留当时的样本、成本和结论。

## 文档发布范围

`docs/` 只放对外教程、参考和示例。公开页面在[文档导航](../docs/.vitepress/navigation.ts)与 [Playground 入口](../playground/entries.ts)登记。新增内容后运行 `pnpm docs:check` 和 `pnpm site:check`。

本目录随仓库管理，不进入文档站或站内搜索。原始回放和个人实验记录留在本机的 `.local/`，不要提交密钥、私有数据或未经脱敏的会话。
