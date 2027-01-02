// Vite 构建与发布检查共用。读图和标注布局实验通过开发服务直接访问源 HTML。
export const publicEntries = {
  home: 'index.html',
  agent: 'agent/index.html',
  agentHourly: 'agent/hourly.html',
  agentBrief: 'agent/brief.html',
  agentInsight: 'agent/insight.html',
  agentBinding: 'agent/binding.html',
  agentLive: 'agent/live.html',
  agentViews: 'agent/views.html',
  // 基础和图表各用一个目录页和一个用例页，?id= 决定展示哪条示例。
  basic: 'basic/index.html',
  basicExample: 'basic/example.html',
  editor: 'basic/editor.html',
  chart: 'chart/index.html',
  chartExample: 'chart/example.html',
  palette: 'palette/index.html',
};
