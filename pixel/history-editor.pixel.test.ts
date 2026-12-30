import { expect, it } from 'vitest';

it('编辑器清空再撤销后，取消连线或拖拽仍可重做，完成编辑才替换重做分支', async ({ onTestFinished }) => {
  const frame = document.createElement('iframe');
  frame.width = '1700';
  frame.height = '900';
  frame.src = '/playground/basic/editor.html';
  onTestFinished(() => frame.remove());
  await new Promise<void>((resolve) => {
    frame.onload = () => resolve();
    document.body.append(frame);
  });

  const doc = frame.contentDocument!;
  const count = () => [doc.querySelector('#status-nodes')?.textContent, doc.querySelector('#status-edges')?.textContent];
  expect(count()).toEqual(['节点: 7', '边: 8']);
  const undo = doc.querySelector<HTMLButtonElement>('#btn-undo')!;
  const redo = doc.querySelector<HTMLButtonElement>('#btn-redo')!;
  const { left, top } = doc.querySelector('#canvas-container')!.getBoundingClientRect();
  const pointer = (type: string, x: number, y: number) => {
    const clientX = left + x;
    const clientY = top + y;
    doc.elementFromPoint(clientX, clientY)!.dispatchEvent(new PointerEvent(type, { clientX, clientY, bubbles: true, pointerId: 1 }));
  };
  const escape = () => frame.contentWindow!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

  doc.querySelector<HTMLButtonElement>('#btn-clear')!.click();
  expect(count()).toEqual(['节点: 0', '边: 0']);
  undo.click();
  expect(count()).toEqual(['节点: 7', '边: 8']);

  // 起点右端口和节点本体分别触发连线和拖拽。
  for (const [x, cursor] of [
    [200, 'crosshair'],
    [115, 'grabbing'],
  ] as const) {
    pointer('pointerdown', x, 250);
    pointer('pointermove', 210, 85);
    expect(doc.querySelector<HTMLElement>('#canvas-container > div')!.style.cursor).toBe(cursor);
    escape();
    pointer('pointerup', 210, 85);
    expect(redo.disabled).toBe(false);
    redo.click();
    expect(count()).toEqual(['节点: 0', '边: 0']);
    undo.click();
    expect(count()).toEqual(['节点: 7', '边: 8']);
    expect(undo.disabled).toBe(true);
  }

  // 越过拖拽阈值后又回到原位，仍保留重做。
  pointer('pointerdown', 115, 250);
  pointer('pointermove', 145, 250);
  pointer('pointermove', 115, 250);
  pointer('pointerup', 115, 250);
  expect(undo.disabled).toBe(true);
  expect(redo.disabled).toBe(false);

  pointer('pointerdown', 115, 250);
  pointer('pointermove', 145, 250);
  pointer('pointerup', 145, 250);
  expect(redo.disabled).toBe(true);
  expect(undo.disabled).toBe(false);
  undo.click();

  // 撤销后端口回到原处，连接到尚未相连的节点。
  pointer('pointerdown', 200, 250);
  pointer('pointermove', 520, 250);
  pointer('pointerup', 520, 250);
  expect(count()).toEqual(['节点: 7', '边: 9']);
  expect(redo.disabled).toBe(true);
  undo.click();
  expect(count()).toEqual(['节点: 7', '边: 8']);
  expect(undo.disabled).toBe(true);
});
