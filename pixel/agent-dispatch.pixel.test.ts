import { afterEach, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';

import { mountDispatch } from '../playground/agent/src/dispatch';
import { splitOrders } from '../playground/agent/src/protocol';

const host = document.createElement('div');
let scene: ReturnType<typeof mountDispatch>;
afterEach(() => {
  scene.dispose();
  host.remove();
});

function setup() {
  host.style.cssText = 'width:720px;height:210px';
  document.body.append(host);
  const commit = vi.fn();
  scene = mountDispatch(host, splitOrders(135, 50), false, commit);
  const slider = host.querySelector<HTMLElement>('[role=slider]')!;
  const value = () => Number(slider.getAttribute('aria-valuenow'));
  function send(type: string, y: number, pointerId = 1) {
    const rect = slider.getBoundingClientRect();
    slider.dispatchEvent(new PointerEvent('pointer' + type, { bubbles: true, clientX: rect.left + rect.width / 2, clientY: rect.top + y, pointerId, pointerType: 'touch', isPrimary: pointerId === 1 }));
  }
  return { slider, commit, value, send };
}

it('分流拖动实时更新两条曲线与单数，松手只提交一次，取消恢复原比例', () => {
  const { slider, send, value, commit } = setup();
  const { left, width, top } = slider.getBoundingClientRect();
  expect(document.elementFromPoint(left + width / 2, top + 105)).toBe(slider);
  const routes = () => Array.from(host.querySelectorAll('path[stroke="#099b87"],path[stroke="#e59a30"]'), (path) => path.getAttribute('d'));
  const initial = routes();
  expect(initial).toHaveLength(2);
  send('down', 24, 2);
  expect(value()).toBe(50);
  send('down', 105);
  send('move', 186, 2);
  expect(value()).toBe(50);
  send('move', 65);
  expect(value()).toBe(75);
  routes().forEach((path, index) => expect(path).not.toBe(initial[index]));
  expect(slider.getAttribute('aria-valuetext')).toMatch(/一号仓 75%（101 单）.*二号仓 25%（34 单）/);
  expect(host.textContent).toContain('101 单');
  send('up', 186, 2);
  expect(commit).not.toHaveBeenCalled();
  send('cancel', 65);
  expect(value()).toBe(50);
  expect(routes()).toEqual(initial);
  send('down', 105);
  send('move', 145);
  send('up', 145);
  send('up', 145);
  expect(commit.mock.calls).toEqual([[25]]);
  send('down', 24);
  send('up', 24);
  expect(commit.mock.calls).toEqual([[25], [100]]);
  send('down', 105);
  scene.dispose();
  send('up', 105);
  expect(host.childElementCount).toBe(0);
  expect(commit).toHaveBeenCalledTimes(2);
});

it('拖动中改变画布尺寸会放弃预览，保留上次提交的比例', async () => {
  const { value, commit, send } = setup();
  send('down', 65);
  send('up', 65);
  expect(commit).toHaveBeenCalledExactlyOnceWith(75);
  send('down', 145);
  expect(value()).toBe(25);
  host.style.width = '380px';
  await expect.poll(() => host.querySelector('svg')!.clientWidth).toBe(380);
  send('up', 145);
  expect(value()).toBe(75);
  expect(scene.svg()).toContain('一号仓 75%（101 单）');
  expect(commit).toHaveBeenCalledOnce();
});

it('键盘调节比例，数据、主题和尺寸变化同步到原生 SVG 导出', async () => {
  const { slider, value, commit, send } = setup();
  slider.focus();
  await userEvent.keyboard('{Home}{ArrowDown}{ArrowUp}{ArrowRight}{End}{ArrowLeft}{ArrowDown}');
  expect(commit.mock.calls).toEqual([[0], [1], [2], [100], [99], [98]]);
  expect(scene.svg()).toContain('#099b87');
  send('down', 105);
  scene.update(splitOrders(764, 60), true);
  send('up', 105);
  expect(value()).toBe(60);
  host.style.width = '265px';
  await expect.poll(() => host.querySelector('svg')!.clientWidth).toBe(265);
  const xml = scene.svg();
  const svg = new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement;
  expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');
  expect(svg.getAttribute('viewBox')).toBe('0 0 265 210');
  expect(svg.querySelector('title')?.textContent).toBe('订单分流模拟');
  expect(svg.querySelector('desc')?.textContent).toMatch(/764 单.*一号仓 60%（458 单）.*二号仓 40%（306 单）/);
  expect(Array.from(svg.querySelectorAll('text'), (text) => text.textContent)).toEqual(['订单总量', '764 单', '一号仓', '458 单', '60%', '二号仓', '306 单', '40%']);
  for (const color of ['#171717', '#49d2bd', '#ffbc5c']) expect(xml).toContain(color);
  expect(xml).not.toMatch(/NaN|Infinity|<image/);
  expect(commit).toHaveBeenCalledTimes(6);
});
