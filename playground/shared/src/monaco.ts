import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import tsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';

/**
 * Monaco 的一次性环境配置，`basic/` 与 `chart/` 共用。
 *
 * 两个目录各自是一个 vite 入口，但 worker 挂的是 `self.MonacoEnvironment`（全局），
 * 所以两边必须一致；抄两份的话，改一处忘另一处就会得到「编辑器能开、补全和语法高亮全废」。
 */
self.MonacoEnvironment = {
  getWorker(_: string, label: string) {
    if (label === 'typescript' || label === 'javascript') return new tsWorker();
    return new editorWorker();
  },
};

// `checkJs: false` 是刻意的：示例代码 import 的是 `rendx-*` 包名，
// 而 Monaco 里没有这些包的类型定义，开着检查会让每行 import 都标红。
monaco.typescript.javascriptDefaults.setCompilerOptions({
  allowNonTsExtensions: true,
  checkJs: false,
  target: monaco.typescript.ScriptTarget.ESNext,
  module: monaco.typescript.ModuleKind.ESNext,
  moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
});

/**
 * 编辑器主题：整个 playground 只有一套亮色，和 docs 同一套配色。
 * 页面是白底 + 发丝线，编辑器再留一块深色就会在工作区里切出一个黑洞，
 * 所以用 vs 而不是 vs-dark。basic/ 与 chart/ 都从这里取，避免两边各写一遍。
 */
export const editorTheme = 'vs';

export {monaco};
