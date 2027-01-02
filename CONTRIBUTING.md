# 参与 Rendx

从最新 `main` 建立短工作分支。Codex 使用 `codex/` 前缀，外部贡献可从 fork 提交。一个 PR 聚焦一个可验证的改动，小修可以直接提 PR。已有对应 issue 时，用 `Closes #编号` 关联。

## 文档放在哪里

面向使用者的教程、API 和可运行示例放在 `docs/`，并登记到文档站导航。项目开发、发布、调研与评测材料放在 [maintenance/](./maintenance/README.md)。原始实验记录只保存在本机的 `.local/`。

## 提交 PR

- 说明问题、改动行为和影响范围，列出实际运行的验证。按[本地开发](maintenance/guide/development.md)选用检查，渲染和命中行为带上像素验证。跨浏览器复现、API 迁移、包体积预算和性能阈值见[合并前检查](maintenance/guide/quality.md)。
- 同步更新公开示例、源码注释与相关包的维护说明。包 README 请改 `scripts/package-readmes.mjs`，构建后运行 `pnpm readmes` 和 `pnpm docs:check`。
- 修改公开接口、运行行为或 npm 产物时运行 `pnpm changeset`，选择受影响的包与版本升幅。仅文档或仓库维护的 PR 可以在描述里说明无需升号。
- 维护者阅读 diff 和测试，确认分支跟上 `main`、最新提交的 `check` 通过、讨论已解决，再以 squash 合并。单维护者流程保留人工审阅，批准票数设为 0。合并后 GitHub 清理工作分支。

## 维护版本

各包使用独立版本。Changesets 自动维护 `changeset-release/main` 版本 PR，包含版本、CHANGELOG 和必要的锁文件更新。版本 PR 和普通 PR 使用同样的 CI 与合并门槛。合并后准备发布批次，维护者在批准前核对本批版本及摘要。[发布与重跑](maintenance/guide/publishing.md)
