import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';

import { checkDocSources } from './quality/public-site.mjs';
import { publicPackages } from './release/packages.mjs';

checkDocSources();
const packages = publicPackages();
const read = (file) => readFileSync(file, 'utf8');
const sources = new Map();

function snippets(file) {
  const blocks = [...read(file).matchAll(/^```(?:ts|typescript)\r?\n([\s\S]*?)^```\s*$/gm)].map((m) => m[1]);
  if (!blocks.length) throw new Error(`${file} 缺少 TypeScript 示例`);
  return blocks;
}

// 连续教程共用一个模块。独立示例分别编译，防止借用前一段的变量或导入。
function examples(file, mode = 'independent', setup = '') {
  const blocks = snippets(file);
  let modules = blocks;
  if (mode === 'tutorial') modules = [[setup, ...blocks].join('\n')];
  if (mode === 'imports') modules = blocks.filter((block) => /^import /m.test(block));
  if (!modules.length) throw new Error(`${file} 缺少可验证的示例`);
  for (const [index, source] of modules.entries()) sources.set(resolve(`${file}.example-${index + 1}.ts`), source);
}

examples('README.md');
for (const { directory } of packages) examples(directory + '/README.md');
for (const page of ['guide/getting-started', 'guide/interactive-editor', 'chart/getting-started']) examples(`docs/${page}.md`, 'tutorial');
for (const page of ['chart/agent-harness', 'chart/streaming', 'chart/configuration', 'chart/transforms', 'guide/mermaid', 'packages/bounding', 'packages/canvas', 'packages/curve', 'packages/diagram', 'packages/dom', 'packages/ease', 'packages/gradient', 'packages/interpolate', 'packages/mini-chart', 'packages/path', 'packages/runtime', 'packages/shape', 'packages/svg']) examples(`docs/${page}.md`);

// 扩展示例接着快速开始的第一段代码运行。插件指南假定宿主已挂载 App。
examples('docs/chart/custom.md', 'tutorial', snippets('docs/chart/getting-started.md')[0]);
const mounted = "declare const app: import('@weiliang0121/rendx-engine').App;";
for (const name of ['drag', 'grid', 'history', 'minimap', 'zoom']) examples(`docs/guide/plugins/${name}.md`, 'tutorial', mounted);
examples('docs/guide/plugins/selection.md', 'tutorial', mounted + "\ndeclare const node1: import('@weiliang0121/rendx-engine').Node, node2: typeof node1;");
// API 页还展示接口摘录和单行调用，单独检查包含导入的完整示例。
for (const name of ['engine', 'events', 'plugin', 'scene', 'shapes', 'transforms']) examples(`docs/api/${name}.md`, 'imports');

const options = {
  noEmit: true,
  strict: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  types: [],
  verbatimModuleSyntax: true,
  paths: Object.fromEntries(packages.map(({ directory, manifest }) => [manifest.name, [resolve(directory, manifest.types)]])),
};
const host = ts.createCompilerHost(options);
const readSource = host.readFile;
host.readFile = (path) => sources.get(path) ?? readSource(path);
const program = ts.createProgram([...sources.keys()], options, host);
const errors = ts.getPreEmitDiagnostics(program);
if (errors.length) throw new Error(ts.formatDiagnostics(errors, host));

// VitePress 只处理站内链接。仓库导航及带查询参数的 Playground 入口另外核对。
for (const file of ['README.md', 'AGENTS.md', 'playground/agent/AGENTS.md', 'CONTRIBUTING.md', ...globSync('maintenance/**/*.md'), ...packages.map(({ directory }) => directory + '/AGENTS.md')]) {
  for (const [, path] of read(file).matchAll(/\]\((\.[^)\s#]+)(?:#[^)]*)?\)/g)) {
    if (!existsSync(resolve(dirname(file), path))) throw new Error(`${file} 指向不存在的路径 ${path}`);
  }
}
const gallery = read('docs/playground.md');
for (const kind of ['basic', 'chart']) {
  const registry = read(`playground/${kind}/src/registry.ts`);
  const ids = new Set(Array.from(registry.matchAll(/\bid:\s*['"]([^'"]+)['"]/g), (m) => m[1]));
  const links = new Set(Array.from(gallery.matchAll(new RegExp(`/playground/${kind}/example\\.html\\?id=([\\w-]+)`, 'g')), (m) => m[1]));
  const difference = [...ids].filter((id) => !links.has(id)).concat([...links].filter((id) => !ids.has(id)));
  if (!ids.size || difference.length) throw new Error(`Playground ${kind} 目录和文档不一致 ${difference.join('、')}`);
}
console.log(`通过 ${sources.size} 组示例的严格类型检查，已核对仓库链接和 Playground 目录。`);
