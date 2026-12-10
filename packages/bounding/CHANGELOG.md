# @vis/bounding

## 0.2.1

### Patch Changes

- [#10](https://github.com/weiliang0121/rendx/pull/10) [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 为 ESM 与 CommonJS 分别提供匹配的类型声明，修复 Node TypeScript 项目从 CommonJS 导入时的类型解析错误。

## 0.2.0

### Minor Changes

- [`eed6d92`](https://github.com/weiliang0121/rendx/commit/eed6d92d7e4acaa8cfbf866b2001047f9db25b98) - refactor(bounding): 删掉已废弃的 `in()`

  `BoundingBox.in(px, py)` 的注释写着 `@deprecated 使用 containsPoint 代替`，全仓零调用。
  两者实现相同，留着只是让「点是否在盒内」有两个名字。

### Patch Changes

- [`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03) - `BoundingBox.fromPoints()` 的端点顺序不再影响结果

  它接受的是「两个对角点」，但实现直接算 `x2 - x1`，传进来的点若是反序就得到负宽高。
  负宽度下 `right < x`，而 `containsPoint` 判的是 `x <= px <= right`，于是这样的盒子
  永远不包含任何点——从右往左画的线（`LineShape.from(10, 20, -5, 40)`）命中不到，
  包围盒裁剪也会把它当空盒丢掉。

  现在按 min/max 归一化，宽高恒为非负。已按 min/max 显式传参的调用方（弧、扇形、
  曲线、多边形、面积）结果不变。

- [`cae8327`](https://github.com/weiliang0121/rendx/commit/cae8327c0e75335ca20a50bd5ab2cba8245669d5) - chore: 包名迁到 `@weiliang0121` scope

  所有包从 `rendx-<name>` 改名为 `@weiliang0121/rendx-<name>`，内部依赖随之改名。API 没有因为这次改名发生变化。

  ## 升级

  把依赖与 import 里的包名换成带 scope 的：

  ```diff
  - import {App} from 'rendx-engine';
  + import {App} from '@weiliang0121/rendx-engine';
  ```

  不带 scope 的 `rendx-*` 停在迁移前的版本，不再更新。新旧包不要混装：两份 engine 同时存在时，`instanceof` 与场景身份都会对不上。

## 0.1.1

### Patch Changes

- [`c100f35`](https://github.com/weiliang0121/rendx/commit/c100f3508027b5dc8ca97a07276801b34d1a1c62) - 补全单元测试覆盖，新增各包测试文件，覆盖核心 API 和主要功能路径；修复 rendx-dom 缺失 tsconfig.json 导致的 DTS 构建错误

## 0.1.0

### Minor Changes

- [`cc65501`](https://github.com/weiliang0121/rendx/commit/cc6550104e620d584321faaa05e7b92cd30cf00c) - 发布第一个正式版本

## 0.0.1

### Patch Changes

- 03f0d74: 发布准备：
  - 所有包添加 license、description、repository、homepage、keywords 元数据
  - 添加 MIT LICENSE 文件
  - 更新 README.md（完整架构图、快速上手、徽章）
  - 添加 GitHub Actions CI/CD 及 GitHub Pages 部署工作流

## 0.0.3

### Patch Changes

- 1.更新工作流程后的一次工程更新

## 0.0.2

### Patch Changes

- 更新package.json配置项
