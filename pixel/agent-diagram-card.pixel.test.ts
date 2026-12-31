import { afterEach, expect, it, vi } from 'vitest';

import { addDiagram } from '../playground/agent/src/diagram-card';
import '../playground/agent/src/style.css';

import type { DiagramView } from '../playground/agent/src/protocol';

const host = document.createElement('article');
let card: ReturnType<typeof addDiagram>;
const nodes = ['用户', '应用网关', '订单服务', '消息队列', '配送服务'].map((label, i) => ({ id: 'n' + i, label }));
const flow: DiagramView = {
  source: 'diagram',
  diagram: {
    title: '下单到配送',
    kind: 'flowchart',
    direction: 'LR',
    nodes,
    edges: nodes.slice(1).map(({ id }, i) => ({ from: nodes[i].id, to: id })),
  },
};
const sequence: DiagramView = {
  source: 'diagram',
  diagram: {
    title: '消息往返',
    kind: 'sequence',
    nodes: nodes.slice(0, 2),
    edges: [
      { from: 'n0', to: 'n1', label: '请求' },
      { from: 'n1', to: 'n0', label: '确认' },
    ],
  },
};

afterEach(() => {
  vi.restoreAllMocks();
  card?.dispose();
  host.remove();
});

function setup() {
  host.style.width = '320px';
  host.className = 'assistant';
  document.body.append(host);
  const emit = vi.fn();
  card = addDiagram(host, flow, emit, false);
  const find = (selector: string) => card.element.querySelector<HTMLElement>(selector)!;
  return { emit, find, download: card.element.querySelector<HTMLButtonElement>('.download')! };
}

it('加载期间换图、切换主题和打开数据，挂载最新时序图并在表格模式导出', async () => {
  const { emit, find, download } = setup();
  expect(download.disabled).toBe(true);
  card.replace(sequence);
  card.setTheme(true);
  find('.table-toggle').click();
  expect(emit).toHaveBeenCalledExactlyOnceWith({ type: 'table', open: true, panel: 'main' });
  card.showTable(true);
  expect(find('.plot').hidden).toBe(true);
  expect(find('tbody').children).toHaveLength(2);
  expect(find('tbody tr').textContent).toContain('请求');
  expect(find('tbody tr:last-child').textContent).toContain('确认');
  expect(find('tbody tr:last-child').textContent).toContain('应用网关');
  await expect.poll(() => download.disabled, { timeout: 5000 }).toBe(false);
  expect(find('.data').hidden).toBe(false);
  expect(card.element.querySelectorAll('.plot svg')).toHaveLength(1);
  expect(find('.plot rect').getAttribute('fill')).toBe('#171717');
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  download.click();
  const link = click.mock.contexts[0] as HTMLAnchorElement;
  expect(link.download).toBe('消息往返.svg');
  const svg = new DOMParser().parseFromString(await (await fetch(link.href)).text(), 'image/svg+xml').querySelector('svg')!;
  expect(svg.querySelector('title')?.textContent).toBe('消息往返');
  expect(svg.textContent).toContain('确认');
  expect(svg.textContent).not.toContain('配送服务');
  expect(svg.width.baseVal.value).toBe(svg.viewBox.baseVal.width);
  expect(svg.height.baseVal.value).toBe(svg.viewBox.baseVal.height);
  expect(emit).toHaveBeenLastCalledWith({ type: 'export', panel: 'main' });
  find('.table-toggle').click();
  expect(emit).toHaveBeenLastCalledWith({ type: 'table', open: false, panel: 'main' });
});

it('窄屏保留流程图文字大小，滚动仅限卡内，换成架构图后重置滚动和表格', async () => {
  const { find, emit } = setup();
  const plot = find('.plot');
  await expect.poll(() => plot.querySelector('svg'), { timeout: 5000 }).not.toBeNull();
  const svg = plot.querySelector('svg')!;
  expect(getComputedStyle(svg).stroke).toBe('none');
  expect(svg.getScreenCTM()!.a).toBeGreaterThan(0.85);
  expect(svg.getScreenCTM()!.a).toBeCloseTo(svg.getScreenCTM()!.d);
  expect(host.scrollWidth).toBe(host.clientWidth);
  expect(plot.scrollWidth).toBeGreaterThan(plot.clientWidth);
  plot.scrollLeft = 100;
  expect(plot.scrollLeft).toBeGreaterThan(0);
  const fit = find('.diagram-fit');
  expect(fit.hidden).toBe(false);
  const original = svg.getAttribute('width');
  fit.click();
  expect(plot.scrollWidth).toBe(plot.clientWidth);
  expect(svg.getAttribute('width')).toBe(original);
  fit.click();
  expect(plot.scrollWidth).toBeGreaterThan(plot.clientWidth);
  card.showTable(true);
  card.replace({ source: 'diagram', diagram: { ...flow.diagram, title: '系统组件', kind: 'architecture' } });
  expect(find('.subtitle').textContent).toContain('架构图');
  expect(find('.data').hidden).toBe(true);
  expect(plot.scrollLeft).toBe(0);
  expect(find('.plot title').textContent).toBe('系统组件');
  card.setTheme(true);
  expect(find('.plot rect').getAttribute('fill')).toBe('#171717');
  card.setTheme(false);
  expect(find('.plot rect').getAttribute('fill')).toBe('#ffffff');
  card.dispose();
  expect(host.childElementCount).toBe(0);
  expect(plot.querySelector('svg')).toBeNull();
  expect(emit).not.toHaveBeenCalled();
});

it('重绘失败时清除旧图、禁用导出并保留关系表，换图后可恢复', async () => {
  const { find, download } = setup();
  await expect.poll(() => download.disabled).toBe(false);
  vi.spyOn(find('.plot svg'), 'replaceWith').mockImplementationOnce(() => {
    throw new Error('无法替换 SVG');
  });
  card.replace(sequence);
  expect(download.disabled).toBe(true);
  expect(find('.plot').textContent).toContain('加载失败');
  expect(find('.plot svg')).toBeNull();
  expect(find('tbody').textContent).toContain('请求');
  card.replace(flow);
  expect(download.disabled).toBe(false);
  expect(find('.plot svg').textContent).toContain('配送服务');
});

it('异步加载时销毁，模块到达后不再挂载或发送事件', async () => {
  const { find, download, emit } = setup();
  const plot = find('.plot');
  card.dispose();
  await import('../playground/agent/src/views/diagram');
  expect(plot.querySelector('svg')).toBeNull();
  expect(download.disabled).toBe(true);
  find('.table-toggle').click();
  expect(emit).not.toHaveBeenCalled();
});
