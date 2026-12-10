import { beforeEach, describe, expect, it } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, CHART_LAYERS, domainKeys, domainRange, identityScale, linearScale, logScale, pointScale, scaleResolution, timeScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { Layer } from '@weiliang0121/rendx-engine';
import type { ChartPluginOptions, Scale } from '../src/main';

beforeEach(() => {
  installMockCanvas();
});

function keys(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `k${i}`);
}

describe('scaleResolution / 类别标度', () => {
  it('12 个类别放在 600px：每个占 50px，寻址与成像都成立', () => {
    const scale = bandScale({ domain: keys(12), range: [0, 600] });
    const res = scaleResolution(scale, { dpr: 1 });

    expect(res.kind).toBe('band');
    expect(res.stepPx).toBe(50);
    expect(res.stepDevicePx).toBe(50);
    expect(res.bandwidthPx).toBe(50);
    expect(res.slots).toBe(601);
    expect(res.expressible).toBe(true);
    expect(res.visible).toBe(true);
    expect(res.level).toBe('ok');
    expect(res.reasons).toEqual([]);
  });

  it('2000 个类别放在 600px：间距 0.3px，寻址和成像一起不成立', () => {
    const res = scaleResolution(bandScale({ domain: keys(2000), range: [0, 600] }), { dpr: 1 });

    expect(res.stepPx).toBeCloseTo(0.3, 10);
    expect(res.stepDevicePx).toBeCloseTo(0.3, 10);
    expect(res.slots).toBe(601);
    expect(res.expressible).toBe(false);
    expect(res.visible).toBe(false);
    expect(res.level).toBe('warn');
    expect(res.reasons).toEqual(['类别数 2000 超过像素槽位 601', '类别间距 0.3 设备像素，不足 1', '带宽 0.3 设备像素，柱体会淡到看不出']);
  });

  it('dpr 2 把槽位翻倍，但 2000 个类别仍不够（0.6 < 1）', () => {
    const res = scaleResolution(bandScale({ domain: keys(2000), range: [0, 600] }), { dpr: 2 });

    expect(res.slots).toBe(1201);
    expect(res.stepDevicePx).toBeCloseTo(0.6, 10);
    expect(res.expressible).toBe(false);
  });

  it('同样 dpr 2，1000 个类别够用（间距 1.2 设备像素）', () => {
    const res = scaleResolution(bandScale({ domain: keys(1000), range: [0, 600] }), { dpr: 2 });

    expect(res.stepDevicePx).toBeCloseTo(1.2, 10);
    expect(res.expressible).toBe(true);
    expect(res.visible).toBe(true);
    expect(res.reasons).toEqual([]);
  });

  it('minPx 是可调的判定阈值：要求 60px 间距时 12 个类别也不达标', () => {
    const res = scaleResolution(bandScale({ domain: keys(12), range: [0, 600] }), { dpr: 1, minPx: 60 });

    expect(res.expressible).toBe(false);
    expect(res.level).toBe('warn');
    expect(res.reasons).toContain('类别间距 50 设备像素，不足 60');
  });

  it('point 的带宽为 0，成像交给 mark，只看寻址', () => {
    const res = scaleResolution(pointScale({ domain: keys(24), range: [0, 600] }), { dpr: 1 });

    expect(res.kind).toBe('point');
    expect(res.bandwidthPx).toBe(0);
    // 点标度的分母是 n - 1（paddingInner = 1），首尾贴边
    expect(res.stepPx).toBeCloseTo(600 / 23, 8);
    expect(res.expressible).toBe(true);
    expect(res.visible).toBe(true);
    expect(res.reasons).toEqual([]);
  });

  it('空域没有要画的东西，不算不成立', () => {
    const res = scaleResolution(bandScale({ domain: [], range: [0, 600] }), { dpr: 1 });

    expect(Number.isNaN(res.stepPx)).toBe(true);
    expect(res.expressible).toBe(true);
    expect(res.reasons).toEqual([]);
  });
});

describe('scaleResolution / round 的塌缩', () => {
  it('round 只在间距至少 1px 时生效，否则 step 会归零', () => {
    const scale = bandScale({ domain: keys(2000), range: [0, 600], round: true });

    // 修复前：Math.floor(0.3) === 0，所有类别塌到同一个点，invert 全部 undefined
    expect(scale.step?.()).toBeCloseTo(0.3, 10);
    expect(scale.bandwidth?.()).toBeCloseTo(0.3, 10);
  });

  it('sub-pixel 间距下每个 key 仍能精确反查（map 取中心 + 最近取整）', () => {
    const scale = bandScale({ domain: keys(2000), range: [0, 600], round: true });
    const spots = new Set<number>();

    keys(2000).forEach((key) => {
      const pixel = scale.map(key);
      spots.add(pixel);
      expect(scale.invert(pixel)).toBe(key);
    });

    // 位置互不重叠，只是落不到独立的设备像素上
    expect(spots.size).toBe(2000);
  });

  it('间距足够时 round 照常取整', () => {
    const scale = bandScale({ domain: keys(12), range: [0, 601], round: true });

    expect(scale.step?.()).toBe(50);
    expect(scale.bandwidth?.()).toBe(50);
  });

  it('point 在 sub-pixel 间距下按最近点位归属，不判给左侧', () => {
    const scale = pointScale({ domain: keys(2000), range: [0, 600] });
    const pixel = scale.map('k7');

    // 落点稍偏右半个步长以内，仍是 k7；偏出去才换人
    expect(scale.invert(pixel + 0.1)).toBe('k7');
    expect(scale.invert(pixel - 0.1)).toBe('k7');
    expect(scale.invert(pixel + 0.2)).toBe('k8');
  });
});

describe('scaleResolution / 连续标度', () => {
  it('linear：一个设备像素覆盖多少域单位', () => {
    const res = scaleResolution(linearScale({ domain: [0, 100], range: [0, 300] }), { dpr: 2 });

    expect(res.kind).toBe('continuous');
    // 300 CSS px × dpr 2 = 600 设备像素装 100 个域单位
    expect(res.domainPerPx).toBeCloseTo(1 / 6, 8);
    expect(res.slots).toBe(601);
    expect(res.expressible).toBe(true);
    expect(res.reasons).toEqual([]);
  });

  it('dpr 越高，一个设备像素覆盖的域单位越少', () => {
    const scale = linearScale({ domain: [0, 100], range: [0, 300] });

    expect(scaleResolution(scale, { dpr: 1 }).domainPerPx).toBeCloseTo(1 / 3, 8);
    expect(scaleResolution(scale, { dpr: 2 }).domainPerPx).toBeCloseTo(1 / 6, 8);
  });

  it('log：密度不均匀，取中点的量级', () => {
    const res = scaleResolution(logScale({ domain: [1, 1e6], range: [0, 300] }), { dpr: 1 });

    // 6 个数量级铺在 300px 上，中点像素 150 落在 1e3：一个像素跨 0.02 个数量级，约 46 个单位
    expect(res.domainPerPx).toBeGreaterThan(40);
    expect(res.domainPerPx).toBeLessThan(55);
    expect(res.expressible).toBe(true);
    // 同一支标度在低端一个像素只跨很少的值，所以 density 是“局部量”
    expect(res.domainPerPx).toBeLessThan(1e3);
  });

  it('time：报的是毫秒', () => {
    const res = scaleResolution(timeScale({ domain: [new Date(Date.UTC(2024, 0, 1)), new Date(Date.UTC(2024, 11, 31))], range: [0, 360] }), { dpr: 1 });

    expect(res.kind).toBe('time');
    // 365 天铺在 360px 上
    expect(res.domainPerPx).toBeCloseTo(87_600_000, -3);
    expect(res.expressible).toBe(true);
  });

  it('值域宽度为 0 时判为不成立', () => {
    const res = scaleResolution(linearScale({ domain: [0, 100], range: [50, 50] }), { dpr: 1 });

    expect(res.expressible).toBe(false);
    expect(res.level).toBe('warn');
    expect(res.reasons).toContain('值域宽度为 0，整条轴退化成一个点');
  });
});

describe('scaleResolution / identity 与自建标度', () => {
  it('identity：值即像素，槽位数无意义，没有异议', () => {
    const res = scaleResolution(identityScale(), { dpr: 1 });

    expect(res.kind).toBe('identity');
    expect(res.domainPerPx).toBe(1);
    expect(Number.isNaN(res.slots)).toBe(true);
    expect(res.expressible).toBe(true);
    // “值即像素”是语义说明，不是问题，所以不进 reasons，也不该把级别抬成 warn
    expect(res.level).toBe('ok');
    expect(res.reasons).toEqual([]);
  });

  it('没填 kind 的标度按结构推断，不抛错', () => {
    const custom: Scale = { domain: [0, 1], range: [0, 100], map: (value) => Number(value), invert: (pixel) => pixel };

    expect(scaleResolution(custom).kind).toBe('identity');
  });

  it('非法 dpr / minPx 退回默认值，不做静默折算', () => {
    const res = scaleResolution(bandScale({ domain: keys(12), range: [0, 600] }), { dpr: 0, minPx: -1 });

    expect(res.stepDevicePx).toBe(50);
    expect(res.expressible).toBe(true);
  });
});

describe('chart.resolution', () => {
  interface Row {
    m: string;
    v: number;
  }

  function chartOf(count: number) {
    const data: Row[] = Array.from({ length: count }, (_, i) => ({ m: `m${i}`, v: i }));
    const options: ChartPluginOptions<Row> = {
      data,
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100] }) },
        y: { field: 'v', scale: (domain) => linearScale({ domain: [domainRange(domain)[0], domainRange(domain)[1]], range: [100, 0] }) },
      },
      coord: cartesian({ x: 0, y: 0, width: 100, height: 100 }),
    };
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<Row>(options);
    app.use(chart);
    return chart;
  }

  it('100px 里放 12 个类别成立，200 个不成立', () => {
    const wide = chartOf(12).resolution({ dpr: 1 });
    const tight = chartOf(200).resolution({ dpr: 1 });

    expect(wide.x.expressible).toBe(true);
    expect(wide.x.level).toBe('ok');
    expect(wide.y.kind).toBe('continuous');
    expect(tight.x.expressible).toBe(false);
    expect(tight.x.level).toBe('warn');
    expect(tight.x.reasons.length).toBeGreaterThan(0);
  });

  it('只报告，不改标度：判定前后 domain 不变', () => {
    const chart = chartOf(200);
    const before = [...chart.scales.x.domain];

    chart.resolution({ dpr: 1 });

    expect([...chart.scales.x.domain]).toEqual(before);
  });
});

describe('可表达性只是警告：强行绘制仍然成立', () => {
  interface Row {
    m: string;
    v: number;
  }

  /** 100px 的 plot：类别过密时判定为 warn，但画不画由调用方决定 */
  function forcedChart(count: number) {
    const data: Row[] = Array.from({ length: count }, (_, i) => ({ m: `m${i}`, v: (i % 10) + 1 }));
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<Row>({
      data,
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100] }) },
        y: { field: 'v', baseline: 0, scale: () => linearScale({ domain: [0, 10], range: [100, 0] }) },
      },
      coord: cartesian({ x: 0, y: 0, width: 100, height: 100 }),
    });
    app.use(chart);
    return { app, chart };
  }

  it('100px 里 400 个类别：判定 warn，但节点一个不少、也都可见', () => {
    const { app, chart } = forcedChart(400);
    const layer = app.getLayer(CHART_LAYERS.marks) as Layer;
    const res = chart.resolution({ dpr: 1 }).x;

    expect(res.level).toBe('warn');
    expect(res.expressible).toBe(false);
    expect(res.visible).toBe(false);
    // 框架不因为 warn 少画：400 根柱全部建出并保持可见
    expect(layer.getQueue().length).toBe(400);
    expect(layer.getQueue().every((node) => node.visible)).toBe(true);
  });

  it('亚像素间距下每个 key 仍能精确寻址', () => {
    const { chart } = forcedChart(400);

    for (const i of [0, 7, 123, 399]) {
      const key = `m${i}`;
      expect(chart.scales.x.invert(chart.scales.x.map(key))).toBe(key);
    }
  });

  it('判定不抛错、不改标度、不弄脏图层', () => {
    const { app, chart } = forcedChart(400);
    const layer = app.getLayer(CHART_LAYERS.marks) as Layer;
    const domain = [...chart.scales.x.domain];
    const dirty = layer.dirty;

    const res = chart.resolution({ dpr: 1 });

    expect(res.x.level).toBe('warn');
    expect([...chart.scales.x.domain]).toEqual(domain);
    expect(layer.dirty).toBe(dirty);
  });
});
