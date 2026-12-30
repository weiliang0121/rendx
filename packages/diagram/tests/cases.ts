import type { DiagramOptions } from '../src/main';

interface Example {
  name: string;
  source: string;
  labels: string[];
  options?: DiagramOptions;
}

export const examples: Example[] = [
  {
    name: '渲染链路架构',
    source: `flowchart LR
subgraph Engine[Rendx Engine]
  App --> Scene --> Layer --> Renderer
  App -. 安装 .-> Plugin
  App -. 绑定 .-> Observer
  Observer -. 命中 .-> Scene
end
Renderer --> Canvas[Canvas 2D]
Renderer --> SVG`,
    labels: ['Rendx Engine', 'App', 'Canvas 2D', '组织场景与层'],
    options: {
      architecture: {
        mainPath: ['App', 'Scene', 'Layer', 'Renderer'],
        nodes: {
          App: { detail: '管理生命周期和帧' },
          Scene: { detail: '组织场景与层' },
          Layer: { detail: '收集并裁剪节点' },
          Renderer: { detail: '派发绘制命令' },
          Observer: { tone: 'secondary', detail: '接收原生指针事件' },
          Plugin: { tone: 'secondary', detail: '扩展交互能力' },
        },
      },
    },
  },
  {
    name: '编辑器分组与跨组依赖',
    source: `flowchart LR
subgraph Editor[编辑器]
  Graph[图数据]
  subgraph Controls[交互插件]
    Drag[拖拽]
    Connect[连线]
  end
  Drag --> Graph
  Connect --> Graph
end
subgraph Engine[引擎]
  App --> History[历史快照]
end
Graph --> App`,
    labels: ['编辑器', '交互插件', '历史快照'],
    options: { kind: 'architecture' },
  },
  {
    name: '构建与文档站点',
    source: `---
title: 构建与发布
---
graph TB
subgraph Build[构建产物]
  Source[工作区源码] --> BuildPackages[构建包]
end
BuildPackages --> Tests[运行单元与像素测试]
BuildPackages --> Docs[VitePress 构建站点]
Docs --> Publish[GitHub Pages]`,
    labels: ['构建与发布', '构建产物', 'VitePress 构建站点', 'GitHub Pages'],
    options: { kind: 'architecture', theme: 'light' },
  },
  {
    name: '视口裁剪',
    source: `flowchart TD
Start([Layer.draw]) --> Collect[收集队列] --> Cull{启用视口裁剪？}
Cull -->|是| Visible[筛选视口内节点] --> Draw([Renderer.draw])
Cull -. 否 .-> Full[保留完整队列] --> Draw`,
    labels: ['Layer.draw', '启用视口裁剪？', '是', '否', 'Renderer.draw'],
  },
  {
    name: '逐帧重绘与回环',
    source: `flowchart LR
Start((开始)) --> Tick[推进动画] --> Dirty{图层变脏？}
Dirty -->|是| Draw[绘制]
Draw --> Tick
Dirty -->|否| Wait([等待请求])`,
    labels: ['开始', '推进动画', '等待请求'],
  },
  {
    name: '交互锁竞争',
    source: `flowchart TB
subgraph Request[交互入口]
  Check{通道已被占用？}
  Check -->|否| Lock[占用通道]
  Check -->|是| Priority{请求优先级较高？}
  Priority -->|是| Lock
end
Priority -->|否| Skip([结束])
Lock --> Release[操作结束后释放]`,
    labels: ['交互入口', '请求优先级较高？', '操作结束后释放'],
  },
  {
    name: '快照导出',
    source: `flowchart TB
App[App] --> State[(场景快照)] --> Restore([恢复])
App --- Restore`,
    labels: ['App', '场景快照', '恢复'],
  },
  {
    name: '浏览器逐帧调用',
    source: `sequenceDiagram
participant B as 浏览器
participant A as App
participant S as Scene
participant L as Layer
A->>B: requestAnimationFrame()
B->>+A: advance(time)
A->>S: scene.tick(time)
A->>A: 执行帧回调
A->>L: 绘制脏层
A-->>-B: 等待下一帧`,
    labels: ['浏览器', 'App', '执行帧回调', '等待下一帧'],
  },
  {
    name: '帧循环和分支',
    source: `sequenceDiagram
A->>R: 请求一帧
loop 有帧请求
  alt 存在脏层
    R->>A: 绘制当前帧
  else 场景静止
    R-->>A: 跳过绘制
  end
end
Note over A,R: 测试可传入固定时间戳`,
    labels: ['loop', '[有帧请求]', 'alt', '[场景静止]', '跳过绘制', '测试可传入固定时间戳'],
  },
  {
    name: '编辑器连线',
    source: `sequenceDiagram
actor U as 用户
box 编辑器
participant C as Connect
participant G as Graph
end
autonumber
U->>C: 拖出连线
C->>C: 查找目标端口
C->>G: 创建边
G-->>C: 边已添加`,
    labels: ['用户', '编辑器', '查找目标端口', '边已添加', '1', '4'],
  },
  {
    name: '快照恢复与注释',
    source: `---
title: 恢复场景快照
---
sequenceDiagram
participant H as History
participant A as App
H->>+A: restore(snapshot)
Note right of A: 复用插件声明的层
A->>A: 重建普通节点
A-->>-H: 快照应用完成`,
    labels: ['恢复场景快照', '复用插件声明的层', '重建普通节点', '快照应用完成'],
  },
];
