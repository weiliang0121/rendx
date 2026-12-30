import { applyEditorTheme, editorTheme, monaco } from '../monaco';
import { onThemeChange, themeState } from '../theme';
import { mountShell } from './layout';
import { runExample } from './runtime';

import type { ExampleRun } from './runtime';
import type { Example, SectionKey } from './types';

/**
 * 用例页：两节共用。
 *
 * 版式固定成四段，目录页与它一一对应：
 *   介绍（标题 + 一句话）→ 代码与渲染（左右平分、可拖分栏条）→ 说明（为什么这么画）→ 上一/下一
 *
 * 左右平分是可拖的起点，不是死规定：640px 宽的示例画布在窄屏上放不下时，
 * 拖一下分栏条就能把右边的空间让出来，代价是编辑器变窄——反过来也一样。
 */
export interface ExamplePageOptions {
  section: SectionKey;
  /** 这一节的名字，面包屑里的返回项 */
  sectionName: string;
  /** 目录页链接；同目录下就是 './' */
  indexHref: string;
  /** 这一节的全部示例，用来排上一/下一 */
  entries: readonly Example[];
  /** URL 里的 id；缺省或找不到时落到第一条 */
  id: string | undefined;
}

function format(args: unknown[]): string {
  return args
    .map((arg) => {
      if (typeof arg === 'string') return arg;
      try {
        return JSON.stringify(arg);
      } catch {
        return String(arg);
      }
    })
    .join(' ');
}

export function mountExamplePage(options: ExamplePageOptions): void {
  const index = Math.max(
    0,
    options.entries.findIndex((entry) => entry.id === options.id),
  );
  const entry = options.entries[index];
  const main = mountShell(options.section);

  if (!entry) {
    main.innerHTML = `<div class="page"><p class="summary">这一节还没有示例。</p></div>`;
    return;
  }

  const prev = options.entries[index - 1];
  const next = options.entries[index + 1];
  const eyebrow = entry.subtitle ? `${entry.group} · ${entry.subtitle}` : entry.group;

  main.innerHTML = `
    <div class="page">
      <nav class="crumbs">
        <a href="${options.indexHref}">← ${options.sectionName}</a>
        <span class="crumbs-sep">/</span>
        <span class="crumbs-here">${entry.title}</span>
      </nav>
      <header class="intro">
        <p class="eyebrow">${eyebrow}</p>
        <h1>${entry.title}</h1>
        <p class="summary">${entry.summary}</p>
      </header>
      <section class="workbench">
        <div class="pane-bar">
          <span class="pane-label">示例源码</span>
          <button id="btn-run" class="btn btn-primary" type="button" title="Run (Ctrl/Cmd+Enter)">▶ Run</button>
          <button id="btn-reset" class="btn" type="button" title="Reset：把编辑器恢复成这一页的原始示例">↺ Reset</button>
          <kbd class="kbd-hint">Ctrl/Cmd ↵</kbd>
          <span id="status" class="pane-status">就绪</span>
        </div>
        <div class="workbench-body" id="workbench-body">
          <div id="editor-pane"></div>
          <div id="divider" role="separator" aria-orientation="vertical"></div>
          <div id="preview-pane">
            <div id="canvas-container"></div>
            <pre id="console-output"></pre>
          </div>
        </div>
      </section>
      <section class="notes-block">
        <h2>说明</h2>
        <ol class="notes">${entry.notes.map((note) => `<li>${note}</li>`).join('')}</ol>
        <nav class="pager">
          ${prev ? `<a class="pager-link" href="?id=${prev.id}"><span class="pager-dir">← 上一个</span><span class="pager-title">${prev.title}</span></a>` : '<span></span>'}
          ${next ? `<a class="pager-link pager-next" href="?id=${next.id}"><span class="pager-dir">下一个 →</span><span class="pager-title">${next.title}</span></a>` : '<span></span>'}
        </nav>
      </section>
    </div>
  `;

  const byId = (id: string): HTMLElement => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`页面缺少 #${id}`);
    return el;
  };

  const editorPane = byId('editor-pane');
  const workbenchBody = byId('workbench-body');
  const canvasContainer = byId('canvas-container');
  const consoleOutput = byId('console-output');
  const statusEl = byId('status');
  const btnRun = byId('btn-run') as HTMLButtonElement;
  const btnReset = byId('btn-reset') as HTMLButtonElement;
  const divider = byId('divider');

  let current: ExampleRun | null = null;

  const editor = monaco.editor.create(editorPane, {
    value: entry.code,
    language: 'javascript',
    theme: editorTheme(themeState().dark),
    minimap: { enabled: false },
    automaticLayout: true,
    fontSize: 12,
    lineNumbers: 'on',
    scrollBeyondLastLine: false,
    padding: { top: 12 },
    tabSize: 2,
  });

  // 主题切换：编辑器画在 canvas 上，CSS 换了它不知道，得再告诉它一次。
  // 示例的画布同理——颜色是重建时从 CSS 读出来的字面值，所以整页重跑一遍才会换。
  // 只在「上一次跑成功了」时重跑：编辑器里改坏了代码，切主题不该顺手把报错刷成新的一份。
  onThemeChange((state) => {
    applyEditorTheme(state.dark);
    if (current) void run();
  });

  editor.addAction({
    id: 'run-example-code',
    label: 'Run',
    keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
    run: () => void run(),
  });

  function log(text: string, cls = ''): void {
    const line = document.createElement('div');
    if (cls) line.className = cls;
    line.textContent = text;
    consoleOutput.appendChild(line);
    consoleOutput.scrollTop = consoleOutput.scrollHeight;
  }

  function setStatus(text: string, state: '' | 'running' | 'ok' | 'error' = ''): void {
    statusEl.textContent = text;
    statusEl.dataset.state = state;
  }

  /** 接管 console 三个方法，返回恢复函数——finally 里一定要调 */
  function captureConsole(): () => void {
    const original = { log: console.log, warn: console.warn, error: console.error };
    console.log = (...args: unknown[]) => {
      original.log(...args);
      log(format(args));
    };
    console.warn = (...args: unknown[]) => {
      original.warn(...args);
      log(format(args), 'console-warn');
    };
    console.error = (...args: unknown[]) => {
      original.error(...args);
      log(format(args), 'console-error');
    };
    return () => {
      console.log = original.log;
      console.warn = original.warn;
      console.error = original.error;
    };
  }

  async function run(): Promise<void> {
    if (statusEl.dataset.state === 'running') return;
    setStatus('运行中…', 'running');
    current?.dispose();
    current = null;
    consoleOutput.innerHTML = '';

    const restore = captureConsole();
    try {
      const reportSize = (width: number, height: number) => {
        if (canvasContainer.querySelector('[role="alert"]:not([hidden])')) setStatus('出错', 'error');
        else setStatus(`${width} × ${height}`, 'ok');
      };
      current = await runExample(editor.getValue(), canvasContainer, reportSize);
      reportSize(current.width, current.height);
    } catch (error) {
      const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      log(text, 'console-error');
      if (error instanceof Error && error.stack) log(error.stack, 'console-error');
      setStatus('出错', 'error');
    } finally {
      restore();
    }
  }

  btnRun.addEventListener('click', () => void run());
  btnReset.addEventListener('click', () => {
    editor.setValue(entry.code);
    void run();
  });

  // ── 分栏条：默认 50/50，拖动改两栏的 fr 比 ──
  let dragging = false;
  divider.addEventListener('mousedown', (event) => {
    dragging = true;
    divider.classList.add('dragging');
    event.preventDefault();
  });
  document.addEventListener('mousemove', (event) => {
    if (!dragging) return;
    const rect = workbenchBody.getBoundingClientRect();
    const ratio = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0.25), 0.75);
    workbenchBody.style.gridTemplateColumns = `${ratio}fr 4px ${1 - ratio}fr`;
  });
  document.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    divider.classList.remove('dragging');
  });

  void run();
}
