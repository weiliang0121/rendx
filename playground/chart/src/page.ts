import {editorTheme, monaco} from '../../shared/src/monaco';
import {findChart} from './registry';
import {runChartCode} from './runtime';
import {mountShell} from './shell';

import type {ChartRun} from './runtime';

/**
 * 图表页 = 左边源码 + 右边画布，跟 `basic/` 同一套操作习惯（Run / Reset / Ctrl+Enter）。
 *
 * 编辑器里显示的就是 `charts/<id>.js` 那份源码本身（`?raw` 导入），不是另写一份展示用的副本。
 * 所以这里没有 `draw()` 这种「用 TS 再实现一遍」的入口：只有一条执行路径，
 * 用户改的代码和被构建的代码不可能是两份。
 */

const demo = findChart(document.body.dataset.chart);
const root = document.getElementById('app');

if (!demo) {
  if (root) root.textContent = `没有这个示例：${document.body.dataset.chart ?? '(未指定 data-chart)'}`;
} else {
  const main = mountShell(demo.id);
  main.innerHTML = `
    <div class="page">
      <header class="page-head">
        <p class="eyebrow">图表示例 · ${demo.group}</p>
        <h1>${demo.title}</h1>
        <p class="summary">${demo.summary}</p>
      </header>
      <section class="workbench">
        <div class="pane-bar">
          <span class="pane-label">示例源码</span>
          <button id="btn-run" class="btn btn-primary" type="button" title="Run (Ctrl/Cmd+Enter)">▶ Run</button>
          <button id="btn-reset" class="btn" type="button" title="Reset：把编辑器恢复成原始示例">↺ Reset</button>
          <kbd class="kbd-hint">Ctrl/Cmd ↵</kbd>
          <span id="status" class="pane-status">就绪</span>
        </div>
        <div class="workbench-body">
          <div id="editor-pane"></div>
          <div id="divider"></div>
          <div id="preview-pane">
            <div id="canvas-container"></div>
            <pre id="console-output"></pre>
          </div>
        </div>
      </section>
      <section class="notes-block">
        <h2>为什么这么画</h2>
        <ol class="notes">${demo.notes.map(note => `<li>${note}</li>`).join('')}</ol>
      </section>
    </div>
  `;

  const byId = (id: string): HTMLElement => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`页面缺少 #${id}`);
    return el;
  };

  const editorPane = byId('editor-pane');
  const previewPane = byId('preview-pane');
  const workbench = main.querySelector('.workbench');
  const canvasContainer = byId('canvas-container');
  const consoleOutput = byId('console-output');
  const statusEl = byId('status');
  const btnRun = byId('btn-run') as HTMLButtonElement;
  const btnReset = byId('btn-reset') as HTMLButtonElement;
  const divider = byId('divider');

  const editor = monaco.editor.create(editorPane, {
    value: demo.code,
    language: 'javascript',
    theme: editorTheme,
    minimap: {enabled: false},
    automaticLayout: true,
    fontSize: 12,
    lineNumbers: 'on',
    scrollBeyondLastLine: false,
    padding: {top: 12},
    tabSize: 2,
  });

  editor.addAction({
    id: 'run-chart-code',
    label: 'Run',
    keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
    run: () => void run(),
  });

  // ── 输出区：示例里的 console.log 会落到这里，报错也是 ──

  function log(text: string, cls = ''): void {
    const line = document.createElement('div');
    if (cls) line.className = cls;
    line.textContent = text;
    consoleOutput.appendChild(line);
    consoleOutput.scrollTop = consoleOutput.scrollHeight;
  }

  function setStatus(text: string, state: '' | 'ok' | 'error' = ''): void {
    statusEl.textContent = text;
    statusEl.dataset.state = state;
  }

  function format(args: unknown[]): string {
    return args
      .map(arg => {
        if (typeof arg === 'string') return arg;
        try {
          return JSON.stringify(arg);
        } catch {
          return String(arg);
        }
      })
      .join(' ');
  }

  /** 接管 console 三个方法，返回恢复函数的——finally 里一定要调。 */
  function captureConsole(): () => void {
    const original = {log: console.log, warn: console.warn, error: console.error};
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

  // ── 执行 ──

  let current: ChartRun | null = null;
  let running = false;

  async function run(): Promise<void> {
    // 防连点：上一次还没跑完就再点，会得到两份 App 抢同一个容器
    if (running) return;
    running = true;
    btnRun.disabled = true;
    setStatus('运行中…');
    consoleOutput.textContent = '';

    if (current) {
      current.dispose();
      current = null;
    }

    const restore = captureConsole();
    try {
      current = await runChartCode(editor.getValue(), canvasContainer);
      // 尺寸是跑完从 canvas 读的，不是页面上写死的常量：改代码里的 width/height，这里跟着变
      setStatus(`已渲染 ${current.width} × ${current.height} CSS px`, 'ok');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log(`Error: ${message}`, 'console-error');
      if (error instanceof Error && error.stack) log(error.stack, 'console-error');
      setStatus('出错，见下方输出', 'error');
    } finally {
      restore();
      running = false;
      btnRun.disabled = false;
    }
  }

  btnRun.addEventListener('click', () => void run());
  btnReset.addEventListener('click', () => {
    editor.setValue(demo.code);
    void run();
  });

  // ── 拖动分栏：编辑器宽度是本地偏好，不存 ──

  let dragging = false;
  divider.addEventListener('mousedown', event => {
    dragging = true;
    divider.classList.add('dragging');
    event.preventDefault();
  });

  document.addEventListener('mousemove', event => {
    if (!dragging || !workbench) return;
    const rect = workbench.getBoundingClientRect();
    const ratio = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0.2), 0.8);
    editorPane.style.flex = `0 0 ${ratio * 100}%`;
    previewPane.style.flex = `0 0 ${(1 - ratio) * 100}%`;
  });

  document.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    divider.classList.remove('dragging');
  });

  void run();
}
