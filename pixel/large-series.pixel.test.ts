import { afterEach, expect, it } from 'vitest';
import { chartFromSpec } from '@weiliang0121/rendx-chart-plugin';

import { BLUE, EMPTY, RED, cleanup, mountApp, snapshot } from './helpers';

afterEach(cleanup);

it.each(['canvas', 'svg'] as const)('%s · 密集折线与面积保留尖峰、缺口和原始命中', async (renderer) => {
  const plot = { width: 120, height: 100 };
  const data = Array.from({ length: 1001 }, (_, i) => ({
    x: 10 + i / 10,
    y: i === 155 ? 10 : i >= 400 && i <= 600 ? null : 40,
  }));
  const chart = chartFromSpec({
    data,
    plot,
    channels: { x: { field: 'x', scale: 'identity' }, y: { field: 'y', scale: 'identity', baseline: 80 } },
    children: [
      { type: 'area', options: { sampling: 'minmax', fill: 'blue' } },
      { type: 'line', options: { sampling: 'minmax', stroke: 'red', strokeWidth: 4 } },
    ],
  });
  const app = mountApp({ ...plot, renderer });
  app.use(chart);
  app.render();
  const shot = await snapshot(app);
  expect(shot.at(25, 20)).toEqual(RED);
  expect(shot.at(30, 20)).toEqual(EMPTY);
  expect(shot.at(60, 40)).toEqual(EMPTY);
  expect(shot.at(60, 60)).toEqual(EMPTY);
  expect(shot.at(80, 40)).toEqual(RED);
  expect(shot.at(80, 60)).toEqual(BLUE);
  expect(chart.hitTest(80.5, 60)?.datum).toBe(data[705]);
});
