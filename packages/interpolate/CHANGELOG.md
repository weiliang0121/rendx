# @vis/interpolate

## 0.1.4

### Patch Changes

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复平滑曲线、旋转椭圆和大弧的包围盒。仿射变换分解及插值保留镜像与剪切分量。
- Updated dependencies [[`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b)]:
  - @weiliang0121/rendx-core@0.3.0

## 0.1.3

### Patch Changes

- [#10](https://github.com/weiliang0121/rendx/pull/10) [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 为 ESM 与 CommonJS 分别提供匹配的类型声明，修复 Node TypeScript 项目从 CommonJS 导入时的类型解析错误。
- Updated dependencies [[`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d)]:
  - @weiliang0121/rendx-core@0.2.1

## 0.1.2

### Patch Changes

- [`cae8327`](https://github.com/weiliang0121/rendx/commit/cae8327c0e75335ca20a50bd5ab2cba8245669d5) - chore: 包名迁到 `@weiliang0121` scope

  所有包从 `rendx-<name>` 改名为 `@weiliang0121/rendx-<name>`，内部依赖随之改名。API 没有因为这次改名发生变化。

  ## 升级

  把依赖与 import 里的包名换成带 scope 的：

  ```diff
  - import {App} from 'rendx-engine';
  + import {App} from '@weiliang0121/rendx-engine';
  ```

  不带 scope 的 `rendx-*` 停在迁移前的版本，不再更新。新旧包不要混装：两份 engine 同时存在时，`instanceof` 与场景身份都会对不上。

- Updated dependencies [[`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568), [`cae8327`](https://github.com/weiliang0121/rendx/commit/cae8327c0e75335ca20a50bd5ab2cba8245669d5)]:
  - @weiliang0121/rendx-core@0.2.0

## 0.1.1

### Patch Changes

- [`c100f35`](https://github.com/weiliang0121/rendx/commit/c100f3508027b5dc8ca97a07276801b34d1a1c62) - 补全单元测试覆盖，新增各包测试文件，覆盖核心 API 和主要功能路径；修复 rendx-dom 缺失 tsconfig.json 导致的 DTS 构建错误

- Updated dependencies [[`c100f35`](https://github.com/weiliang0121/rendx/commit/c100f3508027b5dc8ca97a07276801b34d1a1c62)]:
  - rendx-core@0.1.1

## 0.1.0

### Minor Changes

- [`cc65501`](https://github.com/weiliang0121/rendx/commit/cc6550104e620d584321faaa05e7b92cd30cf00c) - 发布第一个正式版本

### Patch Changes

- Updated dependencies [[`cc65501`](https://github.com/weiliang0121/rendx/commit/cc6550104e620d584321faaa05e7b92cd30cf00c)]:
  - rendx-core@0.1.0

## 0.0.1

### Patch Changes

- 03f0d74: 发布准备：
  - 所有包添加 license、description、repository、homepage、keywords 元数据
  - 添加 MIT LICENSE 文件
  - 更新 README.md（完整架构图、快速上手、徽章）
  - 添加 GitHub Actions CI/CD 及 GitHub Pages 部署工作流
- Updated dependencies [03f0d74]
  - @dye/core@0.0.1

## 1.0.6

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.8

## 1.0.5

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.7

## 1.0.4

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.6

## 1.0.3

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.5

## 1.0.2

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.4

## 1.0.1

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.3

## 0.0.3

### Patch Changes

- 1.更新工作流程后的一次工程更新

## 0.0.2

### Patch Changes

- 更新package.json配置项
