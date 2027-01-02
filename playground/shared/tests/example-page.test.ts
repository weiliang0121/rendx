import { beforeEach, expect, it, vi } from 'vitest';

import { mountExamplePage } from '../src/example/page';

const { runExample, createEditor, loadEditor } = vi.hoisted(() => ({
  runExample: vi.fn<typeof import('../src/example/runtime').runExample>(async () => ({ width: 640, height: 400, dispose: vi.fn() })),
  createEditor: vi.fn(),
  loadEditor: vi.fn(),
}));

vi.mock('../src/example/runtime', () => ({ runExample }));
vi.mock('../src/monaco', () => {
  loadEditor();
  return { createExampleEditor: createEditor };
});

const loadCode = vi.fn(async (id: string) => `// ${id}`);
const button = (name: string) => document.querySelector<HTMLButtonElement>(`#btn-${name}`)!;

async function click(name: string) {
  button(name).click();
  await vi.dynamicImportSettled();
}

async function mount(id: string) {
  mountExamplePage({
    section: 'basic',
    sectionName: '基础示例',
    indexHref: './',
    entries: ['first', 'second'].map((id) => ({ id, title: id, summary: '', group: '', notes: [] })),
    loadCode,
    id,
  });
  await vi.dynamicImportSettled();
  return document.querySelector<HTMLTextAreaElement>('#example-source')!;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  document.body.innerHTML = '<div id="app"></div>';
});

it('首次运行只加载选中的示例，浏览、运行和重置都不需要加载 Monaco', async () => {
  const source = await mount('second');
  expect(loadCode.mock.calls).toEqual([['second']]);
  expect(source.value).toBe('// second');
  expect(button('edit').getAttribute('aria-expanded')).toBe('false');
  source.value = '// edited';
  await click('run');
  await click('reset');
  expect(runExample.mock.calls.map(([code]) => code)).toEqual(['// second', '// edited', '// second']);
  expect(source.value).toBe('// second');
  expect(loadCode).toHaveBeenCalledTimes(1);
  expect(loadEditor).not.toHaveBeenCalled();
});

it('未知 id 回退到首条，加载失败可以重试', async () => {
  loadCode.mockRejectedValueOnce(new Error('offline'));
  const source = await mount('missing');
  expect(source.disabled).toBe(true);
  expect(button('reset').disabled).toBe(true);
  expect(button('run').textContent).toContain('重试');
  expect(document.querySelector('#console-output')?.textContent).toContain('offline');
  expect(runExample).not.toHaveBeenCalled();
  await click('run');
  expect(loadCode.mock.calls).toEqual([['first'], ['first']]);
  expect(source.disabled).toBe(false);
  expect(source.value).toBe('// first');
  expect(button('run').textContent).toContain('Run');
  expect(document.querySelector<HTMLElement>('#status')?.dataset.state).toBe('ok');
});

it('展开源码才加载编辑器，保留等待期间的输入，收起后继续用编辑器中的代码', async () => {
  const editor = { focus: vi.fn(), getValue: () => '// edited', setValue: vi.fn() };
  let initial: string | undefined;
  createEditor.mockImplementationOnce((_host, source) => {
    initial = source.value;
    return editor;
  });
  const source = await mount('first');
  button('edit').click();
  source.dispatchEvent(new Event('compositionstart'));
  await vi.dynamicImportSettled();
  expect(createEditor).not.toHaveBeenCalled();
  source.value = '// 输入';
  source.dispatchEvent(new Event('compositionend'));
  await vi.dynamicImportSettled();
  expect(button('edit').getAttribute('aria-expanded')).toBe('true');
  expect(initial).toBe('// 输入');
  expect(editor.focus).toHaveBeenCalledOnce();
  button('edit').click();
  expect(button('edit').getAttribute('aria-expanded')).toBe('false');
  await click('run');
  expect(runExample.mock.lastCall?.[0]).toBe('// edited');
  await click('reset');
  expect(editor.setValue).toHaveBeenCalledWith('// first');
});

it('Monaco 不可用时，文本框仍可编辑并用快捷键运行', async () => {
  createEditor.mockImplementationOnce(() => {
    throw new Error('unavailable');
  });
  const source = await mount('first');
  source.focus();
  await vi.dynamicImportSettled();
  expect(source.isConnected).toBe(true);
  expect(document.querySelector('.console-warn')?.textContent).toContain('补全加载失败');
  for (const key of ['ctrlKey', 'metaKey']) {
    source.value = `// ${key}`;
    source.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', [key]: true }));
    await vi.dynamicImportSettled();
    expect(runExample.mock.lastCall?.[0]).toBe(source.value);
  }
});
