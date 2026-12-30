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
 * 编辑器主题：跟着 playground 的明暗走，底色取 docs 的 --doc-card（#fff / #171717）。
 *
 * 只在 monaco 自带的 vs / vs-dark 上改底色与行号色，语法规则仍用它自己的：
 * 手写一套配色只会和 docs 的代码块越漂越远。
 */
const NAMES = { light: 'rendx-light', dark: 'rendx-dark' } as const;

let defined = false;

function ensureThemes(): void {
  if (defined) return;
  defined = true;
  monaco.editor.defineTheme(NAMES.light, {
    base: 'vs',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#ffffff',
      'editorGutter.background': '#ffffff',
      'editor.lineHighlightBackground': '#f5f5f5',
      'editorLineNumber.foreground': '#a1a1a1',
    },
  });
  monaco.editor.defineTheme(NAMES.dark, {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#171717',
      'editorGutter.background': '#171717',
      'editor.lineHighlightBackground': '#262626',
      'editorLineNumber.foreground': '#737373',
    },
  });
}

/** 当前该用的主题名；顺手保证已定义——`editor.create` 那一刻名字就得存在 */
export function editorTheme(dark: boolean): string {
  ensureThemes();
  return dark ? NAMES.dark : NAMES.light;
}

/** 运行中换主题：编辑器是画在 canvas 上的，不跟 CSS 走，必须显式通知 */
export function applyEditorTheme(dark: boolean): void {
  monaco.editor.setTheme(editorTheme(dark));
}

export { monaco };
