import { afterEach, describe, expect, it } from 'vitest';
import { cartesian, chartFromSpec } from '@weiliang0121/rendx-chart-plugin';

import { BLUE, EMPTY, RED, cleanup, mountApp, snapshot } from './helpers';

afterEach(cleanup);

function createChart(id: string, x: number, fill: string, background: string) {
  return chartFromSpec({
    id,
    theme: { background, palette: [fill] },
    plot: { x, y: 10, width: 80, height: 80 },
    data: [{ key: 'A', value: 50 }],
    mark: 'bar',
    channels: {
      x: { field: 'key', scale: 'band' },
      y: { field: 'value', baseline: 0, scale: { type: 'linear', domain: [0, 100] } },
    },
    tooltip: { width: 60, lineHeight: 12 },
  });
}

describe.each(['canvas', 'svg'] as const)('%s 后端的多图表', (renderer) => {
  it.each([false, true])('独立绘制背景、数据与命中，局部更新、清场及单图卸载不污染邻图，lazyLayers=%s', async (lazyLayers) => {
    const app = mountApp({ width: 200, height: 100, renderer, lazyLayers });
    const left = createChart('left', 10, 'red', 'blue');
    const right = createChart('right', 110, 'blue', 'red');
    app.use(left).use(right);
    app.render();
    const rightNode = right.nodes.get(0);
    const first = await snapshot(app);
    const surfaces = () => app.container!.querySelectorAll('canvas,svg').length;
    expect(app.scene.layers).toHaveLength(12);
    expect(surfaces()).toBe(lazyLayers ? 5 : 12);
    expect(first.at(50, 20)).toEqual(BLUE);
    expect(first.at(50, 80)).toEqual(RED);
    expect(first.at(100, 50)).toEqual(EMPTY);
    expect(first.at(150, 20)).toEqual(RED);
    expect(first.at(150, 80)).toEqual(BLUE);
    expect(app.scene.pick([50, 20])).toBeUndefined();
    expect(app.scene.pick([50, 80])).toBe(left.nodes.get(0));
    expect(app.scene.pick([150, 80])).toBe(rightNode);

    left
      .setData([{ key: 'A', value: 100 }])
      .setCoord(cartesian({ x: 20, y: 10, width: 80, height: 80 }))
      .render();
    app.render();
    const updated = await snapshot(app);
    expect(updated.at(15, 30)).toEqual(EMPTY);
    expect(updated.at(50, 20)).toEqual(RED);
    expect(updated.at(150, 20)).toEqual(RED);
    expect(right.nodes.get(0)).toBe(rightNode);

    app.clear();
    app.render();
    const cleared = await snapshot(app);
    expect(cleared.at(50, 20)).toEqual(RED);
    expect(cleared.at(150, 80)).toEqual(BLUE);
    const surface = app.observer.renderer.el;
    const box = surface.getBoundingClientRect();
    const move = (x: number) => surface.dispatchEvent(new PointerEvent('pointermove', { clientX: box.left + x, clientY: box.top + 80, bubbles: true }));
    move(150);
    app.render();
    expect(surfaces()).toBe(lazyLayers ? 6 : 12);
    expect(right.hover?.datum.value).toBe(50);
    expect(left.hover).toBeNull();
    move(50);
    app.render();
    expect(surfaces()).toBe(lazyLayers ? 7 : 12);
    expect(right.hover).toBeNull();
    expect(left.hover?.datum.value).toBe(100);
    const layers = Object.values(left.layerNames)
      .map((name) => app.getLayer(name)!)
      .filter((layer) => layer.hasRenderer)
      .map((layer) => layer.renderer.el);
    app.unuse(left).render();
    expect(surfaces()).toBe(lazyLayers ? 4 : 7);
    expect(layers.every((el) => !el.isConnected)).toBe(true);
    expect(app.observer.dispatcher.last).toBeNull();
    const remaining = await snapshot(app);
    expect(remaining.at(50, 20)).toEqual(EMPTY);
    expect(remaining.at(150, 80)).toEqual(BLUE);
    expect(app.scene.pick([50, 20])).toBeUndefined();
    expect(app.scene.pick([150, 80])).toBe(right.nodes.get(0));
  });
});
