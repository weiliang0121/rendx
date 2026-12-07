---
'@weiliang0121/rendx-bounding': patch
'@weiliang0121/rendx-canvas': patch
'@weiliang0121/rendx-chart-plugin': patch
'@weiliang0121/rendx-connect-plugin': patch
'@weiliang0121/rendx-core': patch
'@weiliang0121/rendx-curve': patch
'@weiliang0121/rendx-dom': patch
'@weiliang0121/rendx-drag-plugin': patch
'@weiliang0121/rendx-ease': patch
'@weiliang0121/rendx-engine': patch
'@weiliang0121/rendx-gradient': patch
'@weiliang0121/rendx-graph-plugin': patch
'@weiliang0121/rendx-grid-plugin': patch
'@weiliang0121/rendx-history-plugin': patch
'@weiliang0121/rendx-interpolate': patch
'@weiliang0121/rendx-minimap-plugin': patch
'@weiliang0121/rendx-path': patch
'@weiliang0121/rendx-selection-plugin': patch
'@weiliang0121/rendx-shape': patch
'@weiliang0121/rendx-svg': patch
'@weiliang0121/rendx-zoom-plugin': patch
---

chore: 包名迁到 `@weiliang0121` scope

所有包从 `rendx-<name>` 改名为 `@weiliang0121/rendx-<name>`，内部依赖随之改名。API 没有因为这次改名发生变化。

## 升级

把依赖与 import 里的包名换成带 scope 的：

```diff
- import {App} from 'rendx-engine';
+ import {App} from '@weiliang0121/rendx-engine';
```

不带 scope 的 `rendx-*` 停在迁移前的版本，不再更新。新旧包不要混装：两份 engine 同时存在时，`instanceof` 与场景身份都会对不上。
