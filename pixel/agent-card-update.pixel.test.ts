import { afterEach, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import { addChart } from '../playground/agent/src/card';
import { chartColors, renderAgentChartSVG } from '../playground/agent/src/chart';
import { DEFAULT_PERCENT, orderChart, orders } from '../playground/agent/src/protocol';
import '../playground/agent/src/card.css';

import type { View } from '../playground/agent/src/protocol';

const host = document.createElement('div');
let card: ReturnType<typeof addChart>;
afterEach(() => {
  vi.restoreAllMocks();
  card?.dispose();
  host.remove();
});

function setup(view: View) {
  host.style.width = '710px';
  document.body.append(host);
  const emit = vi.fn();
  card = addChart(host, view, emit, false);
  const find = (selector: string) => card.element.querySelector<HTMLElement>(selector)!;
  return { emit, find };
}

const days = orders.map((row) => row.day);
const daily: View = { source: 'daily', chart: orderChart('daily', days, 'line'), selection: ['周日'] };
const linked = { type: 'linked', focus: 'main' } as const;

it('联动图原位换成分渠道柱图，保留两块画布并按新日期重置表格、汇总与选区', async () => {
  const { emit, find } = setup({ ...daily, detail: linked });
  const main = find('.main-panel [role=listbox]');
  const related = find('.related-panel [role=listbox]');
  const canvases = Array.from(card.element.querySelectorAll('canvas'));
  expect(canvases.length).toBeGreaterThan(0);
  card.showTable(true);
  card.showTable(true, 'related');
  const next: View = { source: 'channel', chart: orderChart('channel', ['周二', '周三'], 'bar'), selection: ['周三'], detail: linked };
  card.replace(next);
  expect(card.element).toBe(host.firstElementChild);
  expect(find('.main-panel [role=listbox]')).toBe(main);
  expect(find('.related-panel [role=listbox]')).toBe(related);
  expect(canvases.every((canvas) => card.element.contains(canvas))).toBe(true);
  expect(find('.main-panel h2').textContent).toBe('分渠道订单');
  expect(find('.main-panel .subtitle').textContent).toBe('示例订单 · 周二、周三 · 单位（单）');
  expect(find('.main-panel .legend').textContent).toBe('AppWeb');
  expect(find('.related-panel h2').textContent).toBe('每日订单');
  expect(find('.related-panel .subtitle').textContent).toBe('订单量 96 单');
  expect(find('.order-summary').textContent).toBe('已选 1 天 · 96 单');
  for (const panel of ['.main-panel', '.related-panel']) {
    expect(find(panel + ' .plot').hidden).toBe(false);
    expect(find(panel + ' .table-toggle').getAttribute('aria-pressed')).toBe('false');
    expect(find(panel + ' .data').hidden).toBe(true);
    expect(find(panel + ' tbody').children).toHaveLength(2);
    expect(find(panel + ' tr.selected td').textContent).toBe('周三');
    expect(find(panel + ' .chart-hint').textContent).toBe('已选 1 项');
  }
  expect(emit).not.toHaveBeenCalled();
  related.focus();
  await userEvent.keyboard('{Home}{Enter}');
  expect(emit).toHaveBeenCalledExactlyOnceWith({ type: 'select', panel: 'related', labels: ['周二'] });
  card.update({ ...next, selection: ['周二'] }, 'related');
  expect(find('.main-panel tr.selected td').textContent).toBe('周二');
  expect(find('.related-panel .subtitle').textContent).toBe('订单量 112 单');
  card.replace(daily);
  expect(related.isConnected).toBe(false);
  expect(find('.main-panel .subtitle').textContent).toContain('12 月 7 日至 13 日');
});

it('自定义柱图换成面积图，键盘读数、主题和 SVG 下载使用新系列及新选区', async () => {
  const { emit, find } = setup({ source: 'custom', chart: orderChart('channel', days, 'bar'), selection: ['周日'] });
  const root = find('[role=listbox]');
  root.focus();
  await userEvent.keyboard('{End}');
  card.setTheme(true);
  const next: View = { source: 'custom', chart: { title: '费用 <A>', unit: '元', mark: 'area', labels: ['去年', '本年'], series: [{ name: '推广', values: [-10, 26] }] }, selection: ['去年'] };
  card.replace(next);
  expect(document.activeElement).toBe(root);
  expect(root.getAttribute('aria-label')).toBe(next.chart.title);
  expect(find('.subtitle').textContent).toBe('单位（元）');
  expect(find('.legend span').style.getPropertyValue('--swatch')).toBe(chartColors(true)[0]);
  expect(find('[role=option]').textContent).toMatch(/去年.*推广.*-10元/);
  expect(find('[role=option]').getAttribute('aria-selected')).toBe('true');
  expect(find('[role=option]').getAttribute('aria-setsize')).toBe('2');
  card.setTheme(false);
  expect(find('table').getAttribute('aria-label')).toBe(next.chart.title);
  expect(find('tbody tr.selected').textContent).toBe('去年-10');
  expect(find('.legend').textContent).toBe('推广');
  expect(emit).not.toHaveBeenCalled();
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  find('.download').click();
  const link = download.mock.contexts[0] as HTMLAnchorElement;
  expect(link.download).toBe('费用 <A>.svg');
  const svg = await (await fetch(link.href)).text();
  expect(svg).toBe(renderAgentChartSVG(next.chart, next.selection, false, { width: root.clientWidth, height: root.clientHeight }));
  expect(emit).toHaveBeenCalledExactlyOnceWith({ type: 'export', panel: 'main' });
  await userEvent.keyboard('{ArrowRight}{Enter}');
  expect(emit).toHaveBeenLastCalledWith({ type: 'select', labels: ['本年'], panel: 'main' });
});

it('分流模式保留手动切换前的比例，换图则采用新比例或恢复默认比例', async () => {
  const { emit, find } = setup({ ...daily, detail: { type: 'dispatch', percent: 25 } });
  await expect.poll(() => find('[role=slider]')?.getAttribute('aria-valuenow')).toBe('25');
  card.replace({ ...daily, selection: ['周一'], detail: { type: 'dispatch', percent: 80 } });
  expect(find('[role=slider]').getAttribute('aria-valuetext')).toContain('共 78 单，一号仓 80%');
  card.update({ ...daily, selection: ['周一'] });
  find('[data-mode=dispatch]').click();
  expect(emit).toHaveBeenCalledExactlyOnceWith({ type: 'detail', detail: { type: 'dispatch', percent: 80 } });
  card.update({ ...daily, detail: { type: 'dispatch', percent: 80 } });
  card.replace(daily);
  expect(find('.dispatch-panel')).toBeNull();
  find('[data-mode=dispatch]').click();
  expect(emit).toHaveBeenLastCalledWith({ type: 'detail', detail: { type: 'dispatch', percent: DEFAULT_PERCENT } });
});
