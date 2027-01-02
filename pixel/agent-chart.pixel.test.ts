import { afterEach, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import { chartColors, mountAgentChart, renderAgentChartSVG } from '../playground/agent/src/chart';
import { orderChart, orders } from '../playground/agent/src/protocol';

const labels = orders.map((row) => row.day);
const host = document.createElement('div');
let plot: ReturnType<typeof mountAgentChart>;
afterEach(() => {
  vi.restoreAllMocks();
  plot?.dispose();
  host.remove();
});

it('对话图按列读数、拖选和取消，换图、切换主题与恢复选区不会触发追问', async () => {
  host.style.cssText = 'width:710px;height:226px';
  document.body.append(host);
  const selected = vi.fn();
  plot = mountAgentChart(host, orderChart('channel', labels, 'bar'), false, selected);
  const root = host.querySelector<HTMLElement>('[role=listbox]')!;
  const tip = root.querySelector<HTMLElement>('[role=option]')!;
  const rect = root.getBoundingClientRect();
  const el = document.elementFromPoint(rect.left + 100, rect.top + 100)!;
  const send = (type: string, x: number, pointerId = 1) => {
    el.dispatchEvent(new PointerEvent('pointer' + type, { clientX: rect.left + x, clientY: rect.top + 100, bubbles: true, pointerId, pointerType: 'touch', isPrimary: pointerId === 1 }));
  };
  send('move', 370);
  expect(tip.style.opacity).toBe('1');
  expect(tip.textContent).toMatch(/周四.*App.*70单.*Web.*65单/s);
  for (const label of [['周四'], []]) {
    send('down', 370);
    send('up', 370);
    expect(selected).toHaveBeenLastCalledWith(label);
  }
  send('down', 240);
  send('up', 240, 2);
  send('move', 505);
  send('cancel', 505);
  expect(selected).toHaveBeenCalledTimes(2);
  send('down', 240);
  send('move', 505);
  send('up', 505);
  expect(selected).toHaveBeenLastCalledWith(labels.slice(2, 5));
  plot.select(['周二']);
  plot.update(orderChart('channel', labels, 'line'), true);
  const snapshot = plot.svg();
  expect(snapshot).toContain('已选 周二');
  expect(snapshot).toContain('fill-opacity="0.1"');
  host.hidden = true;
  const line = orderChart('channel', labels, 'line');
  plot.update(line, false);
  expect(plot.svg()).toBe(renderAgentChartSVG(line, ['周二'], false, { width: 710, height: 226 }));
  host.hidden = false;
  plot.update(line, true);
  send('down', 240);
  send('move', 505);
  host.style.width = '230px';
  await expect.poll(() => root.clientWidth).toBe(230);
  send('up', 505);
  expect(plot.svg()).toBe(renderAgentChartSVG(line, ['周二'], true, { width: 230, height: 226 }));
  expect(selected).toHaveBeenCalledTimes(3);
  root.focus();
  await userEvent.keyboard('{Home}{ArrowRight}');
  expect(tip.getAttribute('aria-selected')).toBe('true');
  expect(tip.textContent).toMatch(/周二.*68单.*44单/s);
  await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}');
  expect(selected).toHaveBeenLastCalledWith(['周二', '周三']);
  await userEvent.keyboard('{Escape}');
  expect(selected).toHaveBeenLastCalledWith([]);
  expect(plot.svg()).not.toContain('已选');
  await userEvent.keyboard('{End}{Enter}');
  expect(selected).toHaveBeenLastCalledWith(['周日']);
  for (const color of chartColors(true).slice(0, 2)) expect(plot.svg()).toContain(color);
  plot.dispose();
  root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  expect(selected).toHaveBeenCalledTimes(6);
  expect(host.childElementCount).toBe(0);
});

it('非连续选区按段显示，换图和缩放后与导出一致，取消手势时恢复原选区', async () => {
  host.style.cssText = 'width:710px;height:226px';
  document.body.append(host);
  const selected = vi.fn();
  const days = ['周五', '周二', '周一'];
  const line = orderChart('daily', labels, 'line');
  plot = mountAgentChart(host, line, false, selected);
  const root = host.querySelector<HTMLElement>('[role=listbox]')!;
  const boxes = () => Array.from(root.querySelectorAll<SVGRectElement>('svg rect[fill-opacity="0.1"]'));
  function checkSegments() {
    const exported = new DOMParser().parseFromString(plot.svg(), 'image/svg+xml');
    const regions = Array.from(exported.querySelectorAll('rect[fill-opacity="0.1"]'));
    expect(boxes()).toHaveLength(2);
    expect(regions).toHaveLength(2);
    for (const [i, rect] of boxes().entries()) {
      for (const key of ['x', 'y', 'width', 'height', 'stroke']) expect(rect.getAttribute(key)).toBe(regions[i].getAttribute(key));
    }
  }
  plot.select(days);
  checkSegments();
  const bounds = root.getBoundingClientRect();
  const el = document.elementFromPoint(bounds.left + 100, bounds.top + 100)!;
  for (const type of ['pointerdown', 'pointermove', 'pointercancel']) {
    el.dispatchEvent(new PointerEvent(type, { clientX: bounds.left + (type === 'pointerdown' ? 100 : 400), clientY: bounds.top + 100, bubbles: true, pointerId: 1, isPrimary: true }));
    expect(getComputedStyle(boxes()[0]).visibility).toBe(type === 'pointercancel' ? 'visible' : 'hidden');
  }
  const bar = orderChart('channel', labels, 'bar');
  plot.update(bar, true);
  host.style.width = '320px';
  await expect.poll(() => root.clientWidth).toBe(320);
  checkSegments();
  expect(plot.svg()).toBe(renderAgentChartSVG(bar, days, true, { width: 320, height: 226 }));
  expect(selected).not.toHaveBeenCalled();
  root.focus();
  await userEvent.keyboard('{Home}{ArrowRight}{ArrowRight}');
  expect(root.querySelector('[role=option]')!.getAttribute('aria-selected')).toBe('false');
  await userEvent.keyboard('{Enter}');
  expect(selected).toHaveBeenCalledExactlyOnceWith(['周三']);
  expect(boxes()).toHaveLength(0);
  expect(plot.svg()).toContain('已选 周三');
  plot.select(days);
  await userEvent.keyboard('{Escape}');
  expect(boxes()).toHaveLength(0);
  expect(plot.svg()).not.toContain('已选');
});

it('尺寸监听启动失败时释放画布与观察器，原宿主可以重新挂载', () => {
  const disconnect = vi.spyOn(ResizeObserver.prototype, 'disconnect');
  vi.spyOn(ResizeObserver.prototype, 'observe').mockImplementationOnce(() => {
    throw new Error('observe failed');
  });
  const mount = () => mountAgentChart(host, orderChart('daily', labels, 'line'), false, vi.fn());
  expect(mount).toThrow('observe failed');
  expect(disconnect).toHaveBeenCalledOnce();
  expect(host.childElementCount).toBe(0);
  plot = mount();
  plot.dispose();
  plot.dispose();
  expect(disconnect).toHaveBeenCalledTimes(2);
  expect(host.childElementCount).toBe(0);
});

it('窄屏长标签只在轴上缩写，读数和追问保留原文，导出保留多系列面积与负值', async () => {
  host.style.cssText = 'width:230px;height:226px';
  document.body.append(host);
  const selected = vi.fn();
  const prefix = '相同前缀的渠道年度费用对照表';
  plot = mountAgentChart(host, { title: '费用 <A>', mark: 'area', unit: '元', labels: [prefix + '去年', prefix + '本年'], series: chartColors(false).map((_, i) => ({ name: '渠道' + i, values: [-10, i * 10000] })) }, false, selected);
  host.querySelector<HTMLElement>('[role=listbox]')!.focus();
  await userEvent.keyboard('{End}{Enter}');
  expect(selected).toHaveBeenCalledWith([prefix + '本年']);
  const svg = plot.svg();
  expect(svg).toContain('<title>费用 &lt;A&gt;</title>');
  for (const color of chartColors(false)) expect(svg).toContain(color + '26');
  expect(svg).not.toMatch(/NaN|Infinity/);
});
