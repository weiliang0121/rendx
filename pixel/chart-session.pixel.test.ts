import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import { createChartSession } from '@weiliang0121/rendx-chart-plugin';
import { BLUE, EMPTY, RED, cleanup, mountApp, snapshot } from './helpers';

afterEach(cleanup);

function create(id: string, x: number, split = false) {
  return createChartSession({
    id,
    key: 'id',
    plot: { x, y: 20, width: 180, height: 120 },
    data: [
      { id: 'A', n: 20, region: '西' },
      { id: 'B', n: 40, region: '西' },
      { id: 'C', n: 60, region: '东' },
    ],
    channels: { x: 'id', y: { field: 'n', scale: { type: 'linear', domain: [0, 100] } } },
    mark: { type: 'bar', options: { fill: 'red' } },
    ...(split && { facet: { field: 'region', columns: 2 } }),
    accessibility: { label: id, keyboard: true },
    tooltip: { width: 80, lineHeight: 16 },
    brush: { axes: 'y' },
  });
}

function pointer(app: ReturnType<typeof mountApp>) {
  const el = app.observer.renderer.el;
  const bounds = el.getBoundingClientRect();
  return (type: string, x: number, y: number) => el.dispatchEvent(new PointerEvent(type, { clientX: bounds.left + x, clientY: bounds.top + y, bubbles: true }));
}

describe.each(['canvas', 'svg'] as const)('%s 图表会话', (renderer) => {
  it('分组柱的指针、刷选和键盘只访问当前色域内的行', () => {
    const app = mountApp({ width: 280, height: 160, renderer });
    const session = create('订单', 60);
    const channels = (domain: string[]) => ({ x: 'region', y: { field: 'n', scale: { type: 'linear', domain: [0, 100] } }, color: { field: 'id', scale: { type: 'band', domain } } });
    session.update({ mark: { type: 'bar', options: { grouped: true } }, channels: channels(['B']) });
    const { chart } = session;
    app.use(chart).render();
    const fire = pointer(app);
    fire('pointermove', 105, 80);
    expect(chart.hover?.keys).toEqual(['B']);
    expect(chart.hitTest(195, 80)).toBeNull();
    const control = app.container!.querySelector<HTMLElement>('[role="listbox"]')!;
    control.focus();
    expect(control.textContent).toContain('1 / 1 · 西 · B 40');
    fire('pointerdown', 105, 25);
    fire('pointermove', 105, 135);
    fire('pointerup', 105, 135);
    expect(chart.brushSelection?.keys).toEqual(['B']);
    session.update({ channels: channels(['A', 'B', 'C']) });
    app.render();
    expect(chart.hitTest(105, 80)?.keys).toEqual(['A', 'B']);
    expect(chart.hitTest(195, 80)?.keys).toEqual(['C']);
    expect(control.textContent).toContain('2 / 3 · 西 · B 40');
    expect(chart.brushSelection?.keys).toEqual(['A', 'B', 'C']);
  });

  it('指针停在原处时重算提示，键盘焦点按行键跟随更新，失败后保留画面和读数', async () => {
    const app = mountApp({ width: 280, height: 160, renderer });
    const session = create('订单', 60);
    const { chart } = session;
    app.use(chart).render();
    const control = app.container!.querySelector<HTMLElement>('[role="listbox"]')!;
    control.focus();
    await userEvent.keyboard('{ArrowRight}');
    pointer(app)('pointermove', 165, 30);
    expect(chart.hover?.key).toBe('B');
    expect((await snapshot(app)).at(165, 55)).toEqual(EMPTY);

    session.update({ upsert: [{ id: 'B', n: 80 }], guides: [{ type: 'axis', axis: 'y', tick: { format: { type: 'number', suffix: '件' } } }] });
    app.render();
    expect(chart.hover?.datum.n).toBe(80);
    expect(chart.tooltipNodes.at(-1)?.shape).toMatchObject({ text: 'bar 80件' });
    expect(control.textContent).toContain('B · bar 80件');
    expect((await snapshot(app)).at(165, 55)).toEqual(RED);

    const current = session.current;
    const result = session.safeUpdate({ remove: ['B'], channels: { x: 'id', y: 'missing' } });
    app.render();
    expect(result).toMatchObject({ success: false, error: { path: 'channels.y' } });
    expect(session.current).toBe(current);
    expect(chart.hover?.key).toBe('B');
    expect(document.activeElement).toBe(control);
    expect((await snapshot(app)).at(165, 55)).toEqual(RED);

    // 删除首行后，同一像素落在 C 上，键盘仍停在 B。
    session.update({ remove: ['A'] });
    app.render();
    expect(chart.hover?.key).toBe('C');
    expect(chart.hover).toEqual(chart.hitTest(165, 30));
    expect((await snapshot(app)).at(165, 55)).toEqual(EMPTY);
    expect(document.activeElement).toBe(control);
    expect(control.textContent).toContain('1 / 2 · B · bar 80件');
    await userEvent.keyboard('{ArrowRight}');
    expect(control.textContent).toContain('C · bar 60件');
  });

  it('变更主题和绘图区后刷新背景并按比例移动选框，切换主图形清除选区', async () => {
    const app = mountApp({ width: 280, height: 160, renderer });
    const session = create('订单', 60);
    const { chart } = session;
    app.use(chart).render();
    const fire = pointer(app);
    fire('pointerdown', 90, 80);
    fire('pointermove', 90, 110);
    fire('pointerup', 90, 110);
    expect(chart.brushSelection?.keys).toEqual(['B']);
    session.update({ theme: { background: 'blue' }, plot: { x: 10, y: 10, width: 200, height: 60 } });
    app.render();
    expect(chart.brushSelection).toMatchObject({ keys: ['B'], box: { x: 10, y: 40, width: 200, height: 15 } });
    expect((await snapshot(app)).at(20, 20)).toEqual(BLUE);
    session.update({ theme: null, mark: 'line' });
    app.render();
    expect(chart.brushSelection).toBeNull();
    expect(chart.brushNode).toBeNull();
    expect((await snapshot(app)).at(20, 20)).toEqual(EMPTY);
  });

  it('按原框重算选中行，移除拖动中的面板释放指针锁，邻图保留选区', () => {
    const app = mountApp({ width: 480, height: 160, renderer, lazyLayers: true });
    const left = create('订单', 60, true);
    const right = create('发货', 280).chart;
    app.use(left.chart).use(right).render();
    const fire = pointer(app);
    for (const x of [350, 90]) {
      fire('pointerdown', x, 80);
      fire('pointermove', x, 110);
      fire('pointerup', x, 110);
    }
    const neighbor = right.brushSelection;
    expect(neighbor?.keys).toEqual(['B']);
    expect(left.chart.brushSelection).toMatchObject({ panel: '西', keys: ['B'] });
    left.update({
      upsert: [
        { id: 'A', n: 40 },
        { id: 'B', n: 80 },
      ],
    });
    app.render();
    expect(left.chart.brushSelection).toMatchObject({ panel: '西', keys: ['A'] });
    expect(left.chart.brushNode?.display).toBe(true);

    fire('pointerdown', 90, 30);
    fire('pointermove', 90, 120);
    expect(app.interaction.isLocked('pointer-exclusive')).toBe(true);
    left.update({ remove: ['A', 'B'] });
    app.render();
    expect(app.interaction.isLocked('pointer-exclusive')).toBe(false);
    expect(left.chart.brushSelection).toBeNull();
    expect(left.chart.brushNode).toBeNull();
    expect(right.brushSelection).toBe(neighbor);
    expect(right.brushNode?.display).toBe(true);
  });
});
