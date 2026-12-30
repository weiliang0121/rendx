import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App, Node } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, CHART_LAYERS, domainKeys, linearScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { ChartPluginOptions } from '../src/main';

let app: App;

beforeEach(() => {
  installMockCanvas();
  vi.stubGlobal('Path2D', class Path2DStub {});
  app = new App({ width: 240, height: 120 });
});

afterEach(() => {
  app.dispose();
  vi.unstubAllGlobals();
});

interface Row {
  key: string;
  value: number;
}

function createChart(id: string | undefined, x: number, options?: ChartPluginOptions<Row>) {
  return chartPlugin<Row>({
    id,
    data: [{ key: 'A', value: 50 }],
    key: (row) => row.key,
    channels: {
      x: { field: 'key', scale: (domain, plot) => bandScale({ domain: domainKeys(domain), range: [0, plot.width] }) },
      y: { field: 'value', scale: (_domain, plot) => linearScale({ domain: [0, 100], range: [plot.height, 0] }), baseline: 0 },
    },
    coord: cartesian({ x, y: 10, width: 100, height: 100 }),
    guides: [{ type: 'grid', axis: 'y', tick: { values: [25] } }],
    tooltip: { width: 60, lineHeight: 14, crosshair: {} },
    brush: {},
    ...options,
  });
}

function pointer(type: 'pointermove' | 'pointerdown', x: number, pointerId = 1) {
  app.scene.emit(type, { offsetX: x, offsetY: 50, nativeEvent: new PointerEvent(type, { pointerId }) });
}

describe('同一 App 内的独立图表', () => {
  it('默认图、具名图都使用独立图层，避开已有层级，更新只影响自己的行和裁剪', () => {
    app.addLayer('ordinary', 2);
    const left = createChart(undefined, 10);
    const right = createChart('销量_2', 130);
    app.use(left).use(right);
    expect(left.name).toBe('chart');
    expect(left.layerNames).toBe(CHART_LAYERS);
    expect(right.name).toBe('chart:销量_2');
    expect(app.getPlugin(right.name)).toBe(right);
    expect(Object.values(right.layerNames)).toEqual(['chart:销量_2:grid', 'chart:销量_2:marks', 'chart:销量_2:labels', 'chart:销量_2:guides', 'chart:销量_2:overlay']);
    const names = [...Object.values(left.layerNames), ...Object.values(right.layerNames)];
    expect(app.scene.layers.filter((layer) => names.includes(layer.layerName)).map((layer) => layer.layerName)).toEqual(names);
    for (const chart of [left, right]) {
      for (const name of Object.values(chart.layerNames)) {
        expect(app.getLayer(name)?.independentTransform).toBe(true);
        expect(app.getLayer(name)?.pointerEvents).toBe(name === chart.layerNames.marks);
      }
      expect(chart.nodes.get('A')?.parent).toBe(app.getLayer(chart.layerNames.marks));
      expect([...chart.guideNodes.values()][0].parent).toBe(app.getLayer(chart.layerNames.grid));
    }
    expect(left.plotClip?.id).not.toBe(right.plotClip?.id);
    const other = right.nodes.get('A');
    left.setData([{ key: 'A', value: 75 }]).render();
    expect(left.nodes.get('A')?.shape).toMatchObject({ height: 75 });
    expect(right.nodes.get('A')).toBe(other);
    expect(other?.shape).toMatchObject({ height: 50 });
    expect(app.toJSON().layers.map((layer) => layer.name)).toEqual(['default', 'ordinary']);
  });

  it('拒绝无效 id、重名、跨 App 复用和用户层冲突，保持已有实例与图层不变', () => {
    for (const id of ['', ' ', 'a b', 'a:b', 'a\tb', 12, null]) expect(() => chartPlugin({ id: id as string })).toThrow(/Chart id/);
    const left = createChart('left', 10);
    app.use(left);
    const other = new App();
    expect(() => other.use(left)).toThrow(/another App/);
    other.dispose();
    const original = left.nodes.get('A');
    const occupied = app.addLayer('chart:right:labels', 15);
    expect(() => app.use(createChart('left', 130))).toThrow(/chart:left.*already registered/);
    expect(() => app.use(createChart('right', 130))).toThrow(/chart:right:labels.*already exists/);
    expect(app.getLayer('chart:right:labels')).toBe(occupied);
    expect(app.getLayer('chart:right:grid')).toBeUndefined();
    expect(left.nodes.get('A')).toBe(original);
    expect(app.getPlugin('chart:left')).toBe(left);
  });

  it('背景位于网格之下，复用节点并按新 plot 同步。清场后重建，卸载后不留节点', () => {
    const chart = createChart('left', 10, { background: 'yellow' });
    const right = createChart('right', 130);
    app.use(chart).use(right);
    const grid = app.getLayer(chart.layerNames.grid)!;
    const [background, line] = grid.getQueue();
    expect(background.attrs.get('fill')).toBe('yellow');
    expect(background.pointerEvents).toBe(false);
    expect(background.shape).toMatchObject({ x: 10, y: 10, width: 100, height: 100 });
    expect(line.shapeType).toBe('line');
    expect(app.getLayer(right.layerNames.grid)?.children).toHaveLength(1);
    const plot = { x: 22, y: 27, width: 65, height: 80 };
    chart.setCoord(cartesian(plot)).render();
    expect(grid.children[0]).toBe(background);
    expect(background.shape).toMatchObject(plot);
    chart.startBrush(30, 30);
    chart.brushTo(50, 30);
    app.clear();
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
    expect(chart.brushNode).toBeNull();
    expect(grid.children[0]).not.toBe(background);
    expect(grid.getQueue()[0].shape).toMatchObject(plot);
    expect(right.nodes.size).toBe(1);
    const rebuilt = grid.children[0];
    app.unuse(chart);
    expect(rebuilt.parent).toBeNull();
    expect(grid.children).toHaveLength(0);
  });

  it('移入另一张图切换提示，跨图拖动仅发起者响应，抢占和取消按实例释放', () => {
    const onSelect = vi.fn();
    const left = createChart(undefined, 10);
    const right = createChart('right', 130, { brush: { onSelect } });
    app.use(left).use(right);
    pointer('pointermove', 55);
    expect(left.hover?.key).toBe('A');
    expect(right.hover).toBeNull();
    pointer('pointermove', 185);
    expect(left.tooltipNodes).toHaveLength(0);
    expect(right.tooltipNodes[0].parent).toBe(app.getLayer(right.layerNames.overlay));
    pointer('pointerdown', 215);
    expect(app.interaction.getOwner('pointer-exclusive')).toBe(right.name);
    expect(app.interaction.getPriority(right.name)).toBe(25);
    expect(left.startBrush(55, 60)).toBe(false);
    pointer('pointermove', 50, 2);
    expect(right.brushNode).toBeNull();
    pointer('pointermove', 50);
    expect(right.brushNode?.parent).toBe(app.getLayer(right.layerNames.overlay));
    expect(left.hover).toBeNull();
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(right.brushSelection?.keys).toEqual(['A']);
    expect(left.brushSelection).toBeNull();
    right.clearBrush();
    pointer('pointerdown', 135);
    pointer('pointermove', 180);
    app.interaction.register('priority', { priority: 30 });
    expect(app.interaction.acquire('pointer-exclusive', 'priority')).toBe(true);
    expect(right.brushNode).toBeNull();
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it('先安装再挂载也能处理指针离开，重复调用 install 不重复订阅', () => {
    const left = createChart('left', 10);
    const right = createChart('right', 130);
    app.use(left).use(right);
    left.install(app);
    expect(app.scene.listeners('pointermove')).toHaveLength(2);
    app.mount(document.createElement('div'));
    pointer('pointermove', 55);
    expect(left.hover).not.toBeNull();
    app.observer.renderer.el.dispatchEvent(new Event('pointerleave'));
    expect(left.hover).toBeNull();
    app.unuse(left);
    expect(app.scene.listeners('pointermove')).toHaveLength(1);
    app.unuse(right);
    expect(app.scene.listeners('pointermove')).toHaveLength(0);
  });

  it('绘图区重叠时，上层接收提示与刷选，卸载后下层恢复，旧实例可重新安装', () => {
    const lower = createChart('lower', 10);
    const upper = createChart('upper', 10);
    app.use(lower).use(upper);
    const other = lower.nodes.get('A');
    const original = upper.nodes.get('A');
    pointer('pointermove', 55);
    expect(upper.hover?.key).toBe('A');
    expect(lower.hover).toBeNull();
    pointer('pointerdown', 55);
    expect(app.interaction.getOwner('pointer-exclusive')).toBe(upper.name);
    app.unuse(upper);
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
    expect(app.interaction.getPriority(upper.name)).toBe(0);
    expect(app.getPlugin(upper.name)).toBeUndefined();
    for (const name of Object.values(upper.layerNames)) expect(app.getLayer(name)).toBeUndefined();
    expect(upper.nodes.size).toBe(0);
    expect(upper.tooltipNodes).toHaveLength(0);
    expect(upper.guideNodes.size).toBe(0);
    expect(original?.parent).toBeNull();
    expect(lower.nodes.get('A')).toBe(other);
    pointer('pointermove', 55);
    expect(lower.hover?.key).toBe('A');
    expect(upper.hover).toBeNull();
    app.use(upper);
    expect(upper.nodes.get('A')?.parent).toBe(app.getLayer(upper.layerNames.marks));
    pointer('pointermove', 55);
    expect(upper.hover?.key).toBe('A');
    expect(lower.hover).toBeNull();
  });

  it('默认层由用户提前创建时，卸载清理自己的节点，保留用户节点及另一张图的锁', () => {
    const grid = app.addLayer(CHART_LAYERS.grid, 1);
    const userNode = Node.create('rect');
    grid.add(userNode);
    const left = createChart(undefined, 10, { background: '#fff' });
    const right = createChart('right', 130);
    app.use(left).use(right);
    const guide = [...left.guideNodes.values()][0];
    expect(right.startBrush(135, 50)).toBe(true);
    app.unuse(left);
    expect(app.getLayer(CHART_LAYERS.grid)).toBe(grid);
    expect(grid.independentTransform).toBe(false);
    expect(grid.ownPointerEvents).toBeNull();
    expect(guide.parent).toBeNull();
    expect(grid.children).toEqual([userNode]);
    expect(app.interaction.getOwner('pointer-exclusive')).toBe(right.name);
  });
});
