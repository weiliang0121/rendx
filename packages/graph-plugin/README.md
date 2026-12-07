# @weiliang0121/rendx-graph-plugin

图元素管理：节点/边 CRUD、类型注册、依赖追踪、按名字查元素、序列化。

## 安装

```bash
npm install @weiliang0121/rendx-graph-plugin
```

## 用法

```typescript
import {createNode, graphPlugin} from '@weiliang0121/rendx-graph-plugin';

// createNode 收的是 render 函数（第二参数是这一行的数据，第三是图查询）
const Card = createNode<{title: string}>((ctx, data) => {
  // 把节点放进 ctx.group；返回的 Group 由 graph-plugin 负责挂载/回收
});

const graph = graphPlugin();
app.use(graph);
graph.register('card', Card); // 任意数据类型的定义都能注册，不必 as never
graph.add('card', {id: 'c1', x: 0, y: 0, title: 'A'});
```

## 导出

ElementImpl、GraphPlugin、createEdge、createNode、graphPlugin

## 文档

- 在线文档：<https://weiliang0121.github.io/rendx/packages/graph-plugin.html>
- 包级 API 与架构说明：[`packages/graph-plugin/AGENTS.md`](https://github.com/weiliang0121/rendx/blob/main/packages/graph-plugin/AGENTS.md)
- 源码：<https://github.com/weiliang0121/rendx/tree/main/packages/graph-plugin>

## License

MIT © wei.liang
