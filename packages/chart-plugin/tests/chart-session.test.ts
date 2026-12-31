import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { chartFromSpec, createChartSession, parseChartRequest, prepareChartDataset, renderChartSVG } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { ChartPatch, ChartRequest, ChartSession } from '../src/main';

beforeEach(installMockCanvas);

const data = [
  { id: 'A', value: 4, target: 8, region: '北', group: '南' },
  { id: 'B', value: 9, target: 3, region: '南', group: '北' },
  { id: 'C', value: 6, target: 5, region: '北', group: '南' },
];
const channels = { x: 'id', y: 'value' };
const size = { width: 360, height: 180 };
const request = { data, key: 'id', channels, theme: 'light', tooltip: { width: 100, lineHeight: 16 } } satisfies ChartRequest;
function mount(input: ChartRequest = request) {
  const app = new App({ ...size, renderer: 'svg' });
  onTestFinished(() => app.dispose());
  const session = createChartSession(input, { size });
  app.use(session.chart);
  return { app, session, chart: session.chart };
}

// 同一份原始声明完整解析、重建插件，逐层比较实际图形、颜色、标度与能命中的行。
function compare(session: ChartSession) {
  const { current, chart } = session;
  const resolved = parseChartRequest(session.request, { size: current.size });
  expect(current).toEqual(resolved);
  const app = new App({ ...current.size, renderer: 'svg' });
  const fresh = chartFromSpec(resolved.spec);
  try {
    app.use(fresh);
    expect(chart.children).toEqual(fresh.children);
    expect(chart.panels).toEqual(fresh.panels);
    for (const id of fresh.children)
      for (const panel of fresh.panels.length ? fresh.panels : [undefined]) {
        expect(chart.keysOf(id, panel)).toEqual(fresh.keysOf(id, panel));
        expect(chart.domainsOf(id, panel)).toEqual(fresh.domainsOf(id, panel));
        for (const kind of ['nodesOf', 'seriesNodesOf'] as const) {
          const nodes = chart[kind](id, panel);
          for (const [key, ref] of fresh[kind](id, panel)) {
            const node = nodes.get(key)!;
            expect(node.visible).toBe(ref.visible);
            expect(node.attrs.get('fill')).toEqual(ref.attrs.get('fill'));
            expect(node.attrs.get('stroke')).toEqual(ref.attrs.get('stroke'));
            expect(node.shape).toMatchObject({ type: ref.shape.type });
            node.shape.build();
            ref.shape.build();
            expect(node.shape.boundingBox).toEqual(ref.shape.boundingBox);
          }
        }
      }
    for (const x of [25, 160, 320]) expect(chart.hitTest(x, 80)).toEqual(fresh.hitTest(x, 80));
  } finally {
    app.dispose();
  }
}

describe('ChartSession', () => {
  it('通道与标度的属性换序保留选区和节点，分类域换序清除选区', () => {
    const domain = ['A', 'B', 'C'];
    const scale = { type: 'point', domain, padding: 0.5 } as const;
    const { session, chart } = mount({ ...request, mark: 'point', channels: { x: { field: 'id', scale }, y: 'value' }, brush: {} });
    const node = chart.nodes.get('B');
    chart.startBrush(120, 90);
    chart.brushTo(240, 90);
    const selection = chart.endBrush();
    expect(selection?.keys).toEqual(['B']);

    session.update(JSON.stringify({ channels: { x: { scale, field: 'id' }, y: 'value' } }));
    expect(chart.brushSelection).toEqual(selection);
    expect(chart.nodes.get('B')).toBe(node);
    const reordered = { padding: 0.5, domain, type: 'point' };
    session.update({ channels: { x: { scale: reordered, field: 'id' }, y: 'value' } });
    expect(chart.brushSelection).toEqual(selection);
    expect(chart.nodes.get('B')).toBe(node);

    session.update({ channels: { x: { scale: { ...reordered, domain: ['B', 'A', 'C'] }, field: 'id' }, y: 'value' } });
    expect(chart.brushSelection).toBeNull();
    compare(session);
  });

  it('子层属性换序复用节点，换色保留刷选，变更驱动轴字段清除选区', () => {
    const y = { field: 'value', scale: { type: 'linear', domain: [0, 10] } } as const;
    const layer = { type: 'point', channels: { y }, options: { r: 4, fill: 'red' } } as const;
    const { session, chart } = mount({ ...request, children: [layer], brush: { axes: 'xy' } });
    const node = chart.nodes.get('B');
    chart.startBrush(120, 5);
    chart.brushTo(240, 45);
    const selection = chart.endBrush();
    expect(selection?.keys).toEqual(['B']);

    session.update({ children: [{ options: { fill: 'red', r: 4 }, channels: { y: { scale: y.scale, field: 'value' } }, type: 'point' }] });
    expect(chart.nodes.get('B')).toBe(node);
    expect(chart.brushSelection).toEqual(selection);
    const blue = { ...layer, options: { r: 4, fill: 'blue' } };
    session.update({ children: [blue] });
    expect(chart.nodes.get('B')?.attrs.get('fill')).toBe('blue');
    expect(chart.brushSelection).toEqual(selection);
    session.update({ children: [{ ...blue, channels: { y: { ...y, field: 'target' } } }] });
    expect(chart.brushSelection).toBeNull();
    compare(session);
  });

  it('按键更正、追加和删除，保持节点身份，重排后按本次出现顺序着色', () => {
    const { session, chart } = mount({ ...request, channels: { ...channels, color: 'region' } });
    const node = chart.nodes.get('A');
    const original = session.request;
    const initial = session.current;
    expect(session.update({ upsert: [{ id: 'A', value: 4 }] })).toBe(initial);
    expect(session.update({})).toBe(initial);
    const patch = {
      upsert: [
        { id: 'A', value: 17 },
        { id: 'D', value: 11, region: '南' },
      ],
      remove: ['C'],
    } satisfies ChartPatch;
    expect(session.update(JSON.stringify(patch))).toBe(session.current);
    expect(original.data).toEqual(data);
    expect(chart.nodes.get('A')).toBe(node);
    expect(chart.lastJoin).toMatchObject({ enter: ['D'], remove: ['C'], update: ['A', 'B'] });
    expect(chart.rowOf('A')).toEqual({ ...data[0], value: 17 });
    compare(session);
    session.update({ data: [...data].reverse().slice(1) });
    expect(chart.nodes.get('A')).toBe(node);
    compare(session);
    session.update({ guides: [{ type: 'axis', axis: 'x' }] });
    expect(chart.nodes.get('A')).toBe(node);
    compare(session);
  });

  it('更改变换时从原始行重新计算，重新排版和切换主题复用结果，不保留上次自动推导的通道', () => {
    const { session, chart } = mount({ ...request, transform: [{ type: 'waterfall', field: 'value' }] });
    const first = session.current.spec.data;
    const node = chart.nodes.get('A');
    session.update({ upsert: [{ id: 'C', value: 9 }] });
    expect(chart.nodes.get('A')).toBe(node);
    session.update({ upsert: [{ id: 'C', value: 6 }] });
    expect(first[2].value).toBe(19);
    expect(session.current.spec.channels.y0).toBe('value0');
    const restored = session.current.spec.data;
    const next = session.update({ theme: 'dark' }, { size: { width: 270, height: 160 } });
    expect(next.spec.data).toBe(restored);
    expect(session.update({ upsert: [{ id: 'B', value: -10 }] }).spec.data[2].value).toBe(0);
    compare(session);
    session.update({ transform: null, theme: null });
    expect(chart.rowOf('C')?.value).toBe(6);
    expect(session.current.spec.channels).not.toHaveProperty('y0');
    expect(session.current.size.width).toBe(270);
    compare(session);
  });

  it('命名数据集只在显式刷新时取新快照，失败不替换宿主映射或尺寸', () => {
    const source = data.map((row) => ({ ...row }));
    const datasets = new Map([['daily', source]]);
    const session = createChartSession({ ...request, data: { dataset: 'daily' } }, { datasets, size });
    source[0].value = 52;
    expect(session.update({ mark: 'point' }).spec.data[0].value).toBe(4);
    const previous = session.current;
    expect(session.safeUpdate({}, { datasets: new Map(), size: { width: 128, height: 64 } })).toMatchObject({ success: false, error: { path: 'data.dataset' } });
    expect(session.current).toBe(previous);
    expect(session.update({ data: { dataset: 'daily' } }).spec.data[0].value).toBe(52);
    const frozen = prepareChartDataset(data);
    expect(session.update({}, { datasets: new Map([['daily', frozen]]) }).spec.data).toBe(frozen);
    expect(session.current.size).toEqual(size);
    expect(Object.isFrozen(session.current.spec.plot)).toBe(true);
    expect(Object.isFrozen(session.request)).toBe(true);
    expect(Object.isFrozen(source)).toBe(false);
    expect(renderChartSVG(session.current.spec, session.current.size)).toContain('<circle');
  });

  it('无效的组合修改不会提交部分行、领域或布局，下一条补丁仍从上次成功的请求出发', () => {
    const { session, chart } = mount();
    const initial = session.current;
    const node = chart.nodes.get('A');
    const hit = chart.hoverAt(50, 70);
    expect(session.safeUpdate({ upsert: [{ id: 'A', value: 100 }], channels: { x: 'id', y: 'bad' } })).toMatchObject({ success: false, error: { path: 'channels.y' } });
    expect(session.safeUpdate({ remove: ['A'] }, { size: { width: 0, height: 180 } })).toMatchObject({ success: false, error: { path: 'size.width' } });
    expect(() => session.update({ upsert: [{ id: 'A', value: 'oops' }] })).toThrow('data[0].value');
    expect(session.current).toBe(initial);
    expect(chart.hover).toBe(hit);
    expect(chart.nodes.get('A')).toBe(node);
    expect(chart.rowOf('A')?.value).toBe(4);
    expect(session.safeUpdate({ mark: 'line' })).toMatchObject({ success: true });
    compare(session);
  });

  it('更换同名分面字段和子层通道，重新排序、切换图形后与重建一致', () => {
    const child = { id: '实际', type: 'bar' } as const;
    const second = { id: '计划', type: 'point', channels: { y: 'target' } } as const;
    const { session, chart } = mount({ ...request, children: [child, second], facet: { field: 'region', columns: 2, scales: 'free' } });
    compare(session);
    const first = chart.nodesOf(child.id, '北').get('A');
    session.update({ children: [child, { ...second, channels: { y: 'value' } }] });
    expect(chart.nodesOf(child.id, '北').get('A')).toBe(first);
    compare(session);
    session.update({ children: [second, child], facet: { field: 'group', columns: 2, scales: 'free' } });
    expect(chart.keysOf(child.id, '北')).toEqual(['B']);
    compare(session);
    session.update({ children: [{ id: '计划', type: 'line' }, child], facet: null, clip: false });
    compare(session);
    expect(chart.plotClip).toBeNull();
    session.update({ mark: { type: 'point', options: { r: 5 } }, theme: { palette: ['#305ce9'] } });
    compare(session);
  });

  it('按键删除全部行后，自动域生成的轴和网格在过渡结束时移除', () => {
    const { session, app, chart } = mount({
      ...request,
      guides: [
        { type: 'axis', axis: 'x' },
        { type: 'grid', axis: 'y' },
      ],
      transition: { update: { duration: 80 } },
    });
    expect(chart.guideNodes.size).toBeGreaterThan(0);
    session.update({ remove: ['A', 'B', 'C'] });
    app.advance(0);
    app.advance(80);
    expect(chart.reflowing).toBe(false);
    expect(chart.guideNodes.size).toBe(0);
    compare(session);
  });

  it('追加分面时原面板从上次位置开始移动，仅切换主题时不触发重排', () => {
    const { session, app, chart } = mount({ ...request, facet: { field: 'region', columns: 1 }, transition: { update: { duration: 80, easing: 'linear' } } });
    // B 是最大值，柱顶就是第二个面板的上边缘。两行变为三行时，应从 90 移到 60。
    const bar = chart.nodesOf('bar', '南').get('B')!;
    expect(bar.shape).toMatchObject({ y: 90 });
    session.update({ upsert: [{ id: 'D', value: 5, region: '东' }] });
    expect(chart.plotClip?.path).toMatch(/^M0 0 L360 0 L360 90 /);
    app.advance(0);
    expect(bar.shape).toMatchObject({ y: 90 });
    app.advance(40);
    expect(bar.shape).toMatchObject({ y: 75 });
    app.advance(80);
    expect(bar.shape).toMatchObject({ y: 60 });
    compare(session);
    session.update({ theme: 'dark' });
    expect(chart.reflowing).toBe(false);
  });

  it('分类折线更新保留系列节点，过渡结束时静止指针与当前命中一致', () => {
    const { session, app, chart } = mount({ ...request, mark: 'line', channels: { ...channels, color: 'region' }, transition: { update: { duration: 80 } } });
    const series = chart.seriesNodes.get('北');
    chart.hoverAt(160, 60);
    session.update({ data: [data[1], data[0], data[2], { ...data[0], id: 'D', value: 20 }] });
    expect(chart.seriesNodes.get('北')).toBe(series);
    app.advance(1);
    app.advance(90);
    expect(chart.reflowing).toBe(false);
    expect(chart.hover).toEqual(chart.hitTest(160, 60));
    compare(session);
  });
});
