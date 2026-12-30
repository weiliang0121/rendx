---
'@weiliang0121/rendx-engine': patch
---

新增 `App.unuse(plugin)`，可按实例卸载插件并回收安装期间登记的资源。卸载时保留用户预建层与仍被其他插件声明的图层。插件可通过 `validateInstall(app)` 在资源分配前检查安装条件。
