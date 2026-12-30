# @weiliang0121/rendx-history-plugin

用场景快照和可逆操作实现撤销与重做，支持按节点记录位移。

## 安装

```bash
npm install @weiliang0121/rendx-history-plugin @weiliang0121/rendx-engine
```

## 用法

在浏览器页面中添加 `<div id="container"></div>`。

```ts
import { App, Node } from '@weiliang0121/rendx-engine';
import { historyPlugin } from '@weiliang0121/rendx-history-plugin';

const app = new App({ width: 800, height: 600 });
app.mount(document.getElementById('container')!);

const node = Node.create('rect', { fill: '#2563eb' });
node.shape.from(80, 80, 140, 72);
app.scene.add(node);
app.render();

const history = historyPlugin({ maxSteps: 50 });
app.use(history);

history.push(); // 在修改场景之前保存快照
node.translate(160, 0);
app.render();
history.undo();
```

快照在操作前保存。频繁移动节点时可以只记录节点 ID 和起止位置。恢复快照后请重新查找节点。

## 参考

`historyPlugin`

- [使用文档](https://weiliang0121.github.io/rendx/packages/history-plugin.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/history-plugin/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/history-plugin/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/history-plugin/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
