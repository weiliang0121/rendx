import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';

import type { Plugin, SiteConfig } from 'vitepress';

import { sidebar } from './navigation.ts';

export const agentPages = new Set<string>();
for (const group of sidebar) {
  for (const { link } of group.items) agentPages.add(link.slice(1).replace(/\/$/, '/index'));
}

const AGENT_INDEX = `# Rendx

> Rendx 用场景图组织 2D 绘制与交互。按输入选择下方的 Markdown 指南，示例中的包名可直接用于安装和导入。

## 选择任务

- [绘图任务与输入](markdown/guide/why-rendx.md) 从交付结果选择入口和运行环境。
- [与 Agent 协作](markdown/guide/agent.md) 从已有工程、数据和验收要求组织绘图任务。按需查阅[可运行示例](markdown/playground.md)。

## 数据与图表

- [Agent 请求与导出](markdown/chart/agent-harness.md) 用 ChartRequest 描述图形和字段。宿主提供数据集与尺寸，用 safeParseChartRequest 校验，成功后可在 Node.js 调用 renderChartSVG。
- [交互图表](markdown/chart/getting-started.md) 从数据行绘制第一张图，再查[数据变换](markdown/chart/transforms.md)与[图表配置](markdown/chart/configuration.md)。
- [流式绘图](markdown/chart/streaming.md) 用 NDJSON 依次发送 create、patch 和 done。
- [Runtime](markdown/packages/runtime.md) 绑定结果表字段，管理图号、版本和焦点。追问时保存目标，收到回复后检查版本。
- [表格行内图](markdown/packages/mini-chart.md) 在浏览器中创建和更新单元格里的 SVG。

## 配图与底层渲染

- [Mermaid 配图](markdown/guide/mermaid.md) 在浏览器用 renderDiagram 生成 SVG 元素，在 Node.js 用 createDiagram 获取场景和尺寸。
- [Canvas 2D 与 SVG](markdown/guide/getting-started.md) 在浏览器挂载 App，创建节点并调用 app.render()。
- [逐帧动画](markdown/api/engine.md) 用 app.onFrame 更新[图形几何](markdown/api/shapes.md)，调用 app.requestRender 启动，卸载时调用 app.dispose。
- [图编辑器](markdown/guide/interactive-editor.md) 为节点和端口接入选择、拖拽、连线和撤销。
- [API 与包参考](markdown/reference.md) 按任务查找方法、类型和插件。
`;

// 站内链接相对于输出文件解析，兼容子目录部署和离线阅读。
function localLink(page: string, path: string) {
  const target = posix.resolve('/', posix.dirname(page), path).slice(1);
  const slug = path.endsWith('/') ? target + '/index' : target.replace(/\.(html|md)$/, '');
  const file = agentPages.has(slug) ? `markdown/${slug}.md` : target;
  return posix.relative(posix.dirname('markdown/' + page), file);
}

function markdown(srcDir: string, page: string) {
  const source = readFileSync(join(srcDir, page + '.md'), 'utf8').replace(/^---\r?\n[\s\S]*?\n---\r?\n/, '');
  const lines: string[] = [];
  let fence = '';
  let skipUntil = '';
  for (const line of source.split('\n')) {
    const text = line.trim();
    if (fence) {
      lines.push(line);
      if (text.startsWith(fence) && /^(`+|~+)$/.test(text)) fence = '';
      continue;
    }
    if (skipUntil) {
      if (text.endsWith(skipUntil)) skipUntil = '';
      continue;
    }
    if (/^<[A-Z]\w*\b.*\/>$/.test(text)) continue;
    const tag = text.match(/^<(script|style|ClientOnly)\b/);
    if (tag) {
      if (tag[1] === 'ClientOnly') {
        const html = posix.relative(posix.dirname('markdown/' + page), page + '.html');
        lines.push(`[在网页中运行交互示例](${html})`);
      }
      if (!text.endsWith(`</${tag[1]}>`)) skipUntil = `</${tag[1]}>`;
      continue;
    }
    fence = text.match(/^`{3,}|^~{3,}/)?.[0] ?? '';
    if (!text && lines.at(-1) === '') continue;
    lines.push(fence ? line : line.replace(/`+[^`]*`+|\]\((?![\w+.-]+:|\/\/)([^\s)#?]+)/g, (match, path) => (path ? '](' + localLink(page, path) : match)));
  }
  return lines.join('\n').trim() + '\n';
}

// 构建和开发共用同一份输出清单。开发时每次读取当前正文。
const files = new Map<string, (srcDir: string) => string>([['llms.txt', () => AGENT_INDEX]]);
for (const page of agentPages) files.set(`markdown/${page}.md`, (srcDir) => markdown(srcDir, page));

export function buildAgentDocs({ srcDir, outDir }: SiteConfig) {
  for (const [file, render] of files) {
    const output = join(outDir, file);
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, render(srcDir));
  }
}

export function agentDocsPlugin(): Plugin {
  return {
    name: 'rendx-agent-docs',
    configureServer({ config, middlewares }) {
      middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0];
        if (!path?.startsWith(config.base)) return next();
        const file = path.slice(config.base.length);
        const render = files.get(file);
        if (!render) {
          if (!file.startsWith('markdown/')) return next();
          res.writeHead(404).end();
          return;
        }
        res.setHeader('Content-Type', file.endsWith('.md') ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8');
        res.end(render(config.root));
      });
    },
  };
}
