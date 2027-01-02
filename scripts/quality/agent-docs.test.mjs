import assert from 'node:assert/strict';
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';

import { agentDocsPlugin, buildAgentDocs } from '../../docs/.vitepress/agent.ts';
import { excerpt } from '../../docs/.vitepress/doc-text.ts';
import { groupPage, nav, sidebar } from '../../docs/.vitepress/navigation.ts';

const srcDir = resolve(import.meta.dirname, '../../docs');

function build(t) {
  const outDir = mkdtempSync(join(tmpdir(), 'rendx-agent-docs-'));
  t.after(() => rmSync(outDir, { recursive: true, force: true }));
  buildAgentDocs({ srcDir, outDir });
  return outDir;
}

test('从 llms.txt 可沿 Markdown 链接访问全部侧栏页面，图片指向公开资源', (t) => {
  const outDir = build(t);
  const expected = new Set();
  for (const { items } of sidebar) {
    for (const { link } of items) expected.add('markdown' + link + (link.endsWith('/') ? 'index.md' : '.md'));
  }
  const files = globSync('**/*.md', { cwd: outDir }).map((file) => file.split(sep).join('/'));
  assert.deepEqual(new Set(files), expected);
  const queue = new Set(['llms.txt']);
  for (const file of queue) {
    const text = readFileSync(join(outDir, file), 'utf8');
    assert.match(text, /^# /);
    assert.doesNotMatch(text, /<script setup>|<ClientOnly>|\.vitepress\/theme/);
    for (const [, path] of text.matchAll(/\]\((?!https?:\/\/)([^#?)]+)/g)) {
      const target = relative(outDir, resolve(outDir, dirname(file), path))
        .split(sep)
        .join('/');
      if (target === 'llms.txt') continue;
      if (target.endsWith('.md')) {
        assert.ok(expected.has(target), `${file} → ${path}`);
        queue.add(target);
      } else if (target.endsWith('.html')) {
        assert.equal('markdown/' + target.replace(/\.html$/, '.md'), file);
      } else {
        assert.ok(existsSync(join(srcDir, 'public', target)), `${file} → ${path}`);
      }
    }
  }
  assert.deepEqual(queue, new Set(['llms.txt', ...expected]));
});

test('保留 HTML 和嵌套 Mermaid 示例，跨页链接保留锚点', (t) => {
  const outDir = build(t);
  const read = (file) => readFileSync(join(outDir, 'markdown', file), 'utf8');
  assert.match(read('guide/getting-started.md'), /```html\n<div id="stage"><\/div>\n```/);
  assert.match(read('guide/mermaid.md'), /````md\n```mermaid architecture[\s\S]+?\n```\n````/);
  assert.match(read('chart/agent-harness.md'), /\]\(\.\.\/\.\.\/chart\/agent-harness\.html\)/);
  assert.match(read('chart/streaming.md'), /\]\(agent-harness\.md#更新已有图表\)/);
});

test('开发服务按 base 返回构建时的文本，只开放已登记的 Markdown', (t) => {
  const outDir = build(t);
  for (const base of ['/', '/rendx/']) {
    let handle;
    agentDocsPlugin().configureServer({ config: { base, root: srcDir }, middlewares: { use: (fn) => (handle = fn) } });
    const request = (url) => {
      const response = {
        setHeader: (_, type) => (response.type = type),
        writeHead(status) {
          this.status = status;
          return this;
        },
        end: (text) => (response.text = text),
      };
      handle({ url }, response, () => (response.next = true));
      return response;
    };
    for (const file of ['llms.txt', 'markdown/chart/agent-harness.md']) {
      const response = request(base + file + '?v=1');
      assert.equal(response.text, readFileSync(join(outDir, file), 'utf8'));
      assert.equal(response.type, file.endsWith('.md') ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8');
    }
    assert.equal(request(base + 'markdown/agent/eval.md').status, 404);
    assert.equal(request(base + 'markdown/index.md').status, 404);
    assert.equal(request(base + 'guide/getting-started.html').next, true);
  }
});

test('每页只在一个章节和一个顶栏入口中，翻页不越过章节', () => {
  const visited = new Set();
  for (const group of sidebar) {
    for (const [i, { link }] of group.items.entries()) {
      assert.ok(!visited.has(link), link);
      visited.add(link);
      assert.equal(nav.filter(({ activeMatch }) => new RegExp(activeMatch).test(link)).length, 1, link);
      const frontmatter = {};
      groupPage({ relativePath: link.slice(1).replace(/\/$/, '/index') + '.md', frontmatter });
      assert.equal(frontmatter.chapter, group.text, link);
      if (!i) assert.equal(frontmatter.prev, false, link);
      if (i === group.items.length - 1) assert.equal(frontmatter.next, false, link);
    }
  }
});

test('按节复制保留标题、子标题和嵌套代码，忽略示例中的同级标题', () => {
  const body = ['## 第一个任务', '### 示例', '````md', '```ts', '## 代码内的标题', '```', '````'].join('\n');
  const markdown = '# 绘图\n\n介绍\n\n' + body + '\n\n## 第二个任务\n\n结束\n';
  assert.equal(excerpt(markdown, 0), '# 绘图\n\n' + body);
  assert.equal(excerpt(markdown, 1), '# 绘图\n\n## 第二个任务\n\n结束');
  assert.throws(() => excerpt(markdown, 2), /找不到对应章节/);
});
