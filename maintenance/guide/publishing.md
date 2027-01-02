# npm 发布

公开包独立使用 Changesets 定版。工作区依赖使用 `workspace:^`，打包时替换为对应的公开版本范围。包内同时分发 ESM、CommonJS 和各自的类型声明。

## 版本 PR

功能或修复 PR 合入 `main` 后，`Version packages` 根据现有 changeset 创建或更新 `changeset-release/main`。工作流首次以草稿创建版本 PR。维护者核对包名、版本、依赖和 CHANGELOG，标为可审阅后，和普通 PR 一样等 `check`、解决讨论并 squash 合并。版本 PR 由 Actions 创建时，若 CI 等待批准，请在 PR 的 Checks 页面批准运行。检查结果须对应要合并的最新提交。

## 准备、批准与核验

1. `Publish release` 识别同仓版本 PR 的准确合并提交，在该 SHA 运行 CI。通过后生成并验证 tarball，在仓库外实际导入 ESM、CommonJS 入口，并以 TypeScript 的 Node16 模式严格检查两套声明。
2. 对照合并提交的父提交，只选取升号包。Actions artifact 包含本批通过验收的 tarball、版本和 SHA-512 摘要。核对 Actions 摘要后，在 `npm` Environment 批准上传。
3. 发布任务使用 OIDC 按依赖顺序上传原 tarball。已有版本须与摘要吻合。全部版本在 registry 核验通过后，工作流建立 `release/pr-编号` tag 和 GitHub Release，并附上批次清单。

Pages 使用独立部署工作流。

## GitHub 与 npm 的设置

GitHub 仓库允许 Actions 创建版本 PR。普通 CI 保持只读，版本、上传和发布公告分别获得所需权限。把 `check` 设为 `main` 必需检查，要求分支最新、讨论解决和线性历史。启用仅 squash 合并、合并后自动删除工作分支，并将规则应用于维护者。

`npm` Environment 只允许 `main`，维护者为批准人。单维护者仓库允许维护者批准自己触发的部署。已注册包在 npm Settings 为本批次分别登记 GitHub Trusted Publisher。组织或用户填 `weiliang0121`，仓库填 `rendx`，工作流填 `publish.yml`，环境填 `npm`，允许直接 `npm publish`。首次信任配置应在即将正式发版时登记，并按 npm 的时限完成一次发布。[npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)

## 恢复发布

一个批次可能只成功上传部分包。先用原 artifact 逐个查询准确版本的 `dist.integrity`。确认缺项后在原运行选择 **Re-run failed jobs**，沿用已验收产物。仅 GitHub Release 公告失败时可以单独重跑公告。出现版本摘要冲突或 tag 指向不同 SHA 时，先核实公开记录和原批次。

原运行会沿用触发时的工作流代码。若需要用修复后的上传步骤恢复，选择 `main` 手动运行 **Publish release**，填入 `version_pr` 和原运行 ID `restore_from_run`。新运行核对旧运行的准备结果、PR、源码提交和产物清单，随后使用原 tarball 等待 npm 审批。GitHub Release 的清单保留原构建提交。

### 公告重跑

公告任务先核对 `release/pr-编号` 指向的提交，再检查 Release 标题、说明和 `release-manifest.json` 的内容。匹配的草稿可继续上传缺失的清单或转为正式发布。匹配的已发布批次只做核验。遇到标签指向变化、清单冲突或已发布批次缺少清单时，任务会停止。

写入成功后，查询结果可能暂时看不到新标签、草稿、附件或发布状态。每一步先立即读取，再按 1、2、4、8 秒的间隔重读，等待时间合计最多 15 秒。等待期间不会重复写入。超时后先核对 GitHub 上的实际状态，再重跑公告任务。

恢复旧批次时，建草稿仍传入原提交的 SHA。按 [GitHub 创建 Release 的接口说明](https://docs.github.com/en/rest/releases/releases#create-a-release)，已有标签时 GitHub 忽略 `target_commitish`。若标签在核验后消失，这个参数能让重新创建的标签指向原提交。
