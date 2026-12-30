# @vis/shape

## 0.1.5

### Patch Changes

- Updated dependencies [[`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b)]:
  - @weiliang0121/rendx-core@0.3.0
  - @weiliang0121/rendx-path@0.2.3

## 0.1.4

### Patch Changes

- [#10](https://github.com/weiliang0121/rendx/pull/10) [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 为 ESM 与 CommonJS 分别提供匹配的类型声明，修复 Node TypeScript 项目从 CommonJS 导入时的类型解析错误。
- Updated dependencies [[`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d)]:
  - @weiliang0121/rendx-core@0.2.1
  - @weiliang0121/rendx-curve@0.1.4
  - @weiliang0121/rendx-path@0.2.2

## 0.1.3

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

- [`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03) - `createArea()` 与 `createSector()` 不再改写调用方传进来的数据

  两处都是「算对了，但把入参动了」：

  - `createArea()` 用 `lowerPoints.reverse()` 让下边界从右往左回描。`reverse()` 是原地操作，
    于是调用方手里的数组被翻了过来；同一个 points 第二次画时方向就反了。引擎的
    `AreaShape` 正是复用同一批 `lowerSegments`，所以它在重绘时下边界会交替翻转。
    现在反转的是副本。
  - `createSector()` 为了两边各让 `padAngle / 2`，把结果写回 `options.startAngle / endAngle`。
    调用方复用同一个 spec 时，每画一次角度就再缩一点，缝隙越画越大。现在算在局部变量里。

  两次调用的输出与改之前逐字相同（单次调用时），变的只是不再有副作用。

- Updated dependencies [[`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568), [`cae8327`](https://github.com/weiliang0121/rendx/commit/cae8327c0e75335ca20a50bd5ab2cba8245669d5)]:
  - @weiliang0121/rendx-core@0.2.0
  - @weiliang0121/rendx-curve@0.1.3
  - @weiliang0121/rendx-path@0.2.1

## 0.1.2

### Patch Changes

- Updated dependencies [[`f1cb892`](https://github.com/weiliang0121/rendx/commit/f1cb892ad9f30e7760b804e886718f15bbdff51f)]:
  - rendx-path@0.2.0
  - rendx-curve@0.1.2

## 0.1.1

### Patch Changes

- [`c100f35`](https://github.com/weiliang0121/rendx/commit/c100f3508027b5dc8ca97a07276801b34d1a1c62) - 补全单元测试覆盖，新增各包测试文件，覆盖核心 API 和主要功能路径；修复 rendx-dom 缺失 tsconfig.json 导致的 DTS 构建错误

- Updated dependencies [[`c100f35`](https://github.com/weiliang0121/rendx/commit/c100f3508027b5dc8ca97a07276801b34d1a1c62)]:
  - rendx-core@0.1.1
  - rendx-curve@0.1.1
  - rendx-path@0.1.1

## 0.1.0

### Minor Changes

- [`cc65501`](https://github.com/weiliang0121/rendx/commit/cc6550104e620d584321faaa05e7b92cd30cf00c) - 发布第一个正式版本

### Patch Changes

- Updated dependencies [[`cc65501`](https://github.com/weiliang0121/rendx/commit/cc6550104e620d584321faaa05e7b92cd30cf00c)]:
  - rendx-curve@0.1.0
  - rendx-core@0.1.0
  - rendx-path@0.1.0

## 0.0.1

### Patch Changes

- 03f0d74: 发布准备：
  - 所有包添加 license、description、repository、homepage、keywords 元数据
  - 添加 MIT LICENSE 文件
  - 更新 README.md（完整架构图、快速上手、徽章）
  - 添加 GitHub Actions CI/CD 及 GitHub Pages 部署工作流
- Updated dependencies [03f0d74]
  - @dye/core@0.0.1
  - @dye/path@0.0.1
  - @dye/curve@0.0.1

## 1.0.7

### Patch Changes

- 添加新的常用图形symbol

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

- 变更版本
- Updated dependencies
  - @vis/util@1.0.4

## 1.0.1

### Patch Changes

- Updated dependencies
  - @vis/util@1.0.3

## 0.2.0

### Minor Changes

- 7204be8: 1.弧形增加间距角度配置项，默认为0，用于控制弧形之间的间距角度。

### Patch Changes

- Updated dependencies [7204be8]
- Updated dependencies [7204be8]
  - @vis/util@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [449bf49]
  - @vis/util@0.1.0

## 0.1.0

### Minor Changes

- 6bf0cc6: 1.line shape 增加闭合配置

### Patch Changes

- Updated dependencies [6bf0cc6]
  - @vis/curve@0.1.0

## 0.0.4

### Patch Changes

- 33f11b2: 1.修复创建弧形时大小弧选择问题

## 0.0.3

### Patch Changes

- 1.更新工作流程后的一次工程更新
- Updated dependencies
  - @vis/curve@0.0.3
  - @vis/path@0.0.3
  - @vis/util@0.0.3

## 0.0.2

### Patch Changes

- 更新package.json配置项
- Updated dependencies
  - @vis/curve@0.0.2
  - @vis/path@0.0.2
  - @vis/util@0.0.2
