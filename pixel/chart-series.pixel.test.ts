import { afterEach, describe, expect, it } from 'vitest';

import { chartFromSpec, parseChartSpec } from '@weiliang0121/rendx-chart-plugin';

import { BLUE, EMPTY, RED, cleanup, mountApp, snapshot } from './helpers';

afterEach(cleanup);

describe.each(['canvas', 'svg'] as const)('%s 图表的通道与窗口', (renderer) => {
  const plot = { x: 10, y: 10, width: 180, height: 80 };

  it('交错折线和稀疏折线在绘图区两端都可见，补入的窗外点仍被裁剪', async () => {
    const app = mountApp({ width: 200, height: 100, renderer });
    const data = [0, 1, 2].flatMap((x) => ['A', 'B'].map((s, i) => ({ x, y: i + 1, s })));
    data.push({ x: -1, y: 3, s: 'C' }, { x: 3, y: 3, s: 'C' });
    const chart = chartFromSpec({
      plot,
      data,
      mark: { type: 'line', options: { stroke: 'red', strokeWidth: 4 } },
      channels: { x: { field: 'x', scale: { type: 'linear', domain: [0.5, 1.5] } }, y: { field: 'y', scale: { type: 'linear', domain: [0, 4] } }, series: 's' },
      window: { pad: 1 },
    });
    app.use(chart);
    app.render();
    const shot = await snapshot(app);
    for (const y of [30, 50, 70]) {
      expect(shot.at(5, y)).toEqual(EMPTY);
      expect(shot.at(14, y)).toEqual(RED);
      expect(shot.at(185, y)).toEqual(RED);
      expect(shot.at(195, y)).toEqual(EMPTY);
    }
  });

  it.each([undefined, { overscan: 2 }, { pad: 1 }])('分面内的线段止于自己的绘图区边界，window=%j', async (window) => {
    const app = mountApp({ width: 200, height: 100, renderer });
    const data = [0, 1, 2].flatMap((x) => ['A', 'B'].map((s, i) => ({ x, y: i + 1, s })));
    const chart = chartFromSpec({
      plot,
      data,
      mark: { type: 'line', options: { stroke: 'red', strokeWidth: 4 } },
      channels: { x: { field: 'x', scale: { type: 'linear', domain: [0.5, 1.5] } }, y: { field: 'y', scale: { type: 'linear', domain: [0, 4] } } },
      window,
      facet: { field: 's', columns: 2 },
    });
    app.use(chart);
    app.render();
    const shot = await snapshot(app);
    expect(shot.at(94, 70)).toEqual(RED);
    expect(shot.at(104, 70)).toEqual(EMPTY);
    expect(shot.at(94, 50)).toEqual(EMPTY);
    expect(shot.at(104, 50)).toEqual(RED);
  });

  it('JSON 中自定义的尺寸通道把数字字符串映射成不同的气泡面积', async () => {
    const app = mountApp({ width: 200, height: 100, renderer });
    const chart = chartFromSpec(
      parseChartSpec({
        plot,
        data: [
          { x: 40, y: 40, value: '1' },
          { x: 140, y: 40, value: '9' },
        ],
        mark: { type: 'point', options: { sizeChannel: 'volume', fill: 'blue' } },
        channels: { x: { field: 'x', scale: 'identity' }, y: { field: 'y', scale: 'identity' }, volume: { field: 'value', scale: { type: 'sqrt', range: [2, 10] } } },
      }),
    );
    app.use(chart);
    app.render();
    const shot = await snapshot(app);
    expect(shot.at(50, 50)).toEqual(BLUE);
    expect(shot.at(55, 50)).toEqual(EMPTY);
    expect(shot.at(157, 50)).toEqual(BLUE);
    expect(shot.at(161, 50)).toEqual(EMPTY);
  });
});
