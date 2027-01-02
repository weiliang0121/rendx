import { expect, it } from 'vitest';

import { presentationSvg } from '../playground/agent/src/presentation-figure';
import { mountReadingFigure } from '../playground/agent/src/reading-figure';
import { READING_TASKS, taskPresentation } from '../playground/agent/src/reading-tasks';
import '../playground/agent/src/reading-figure.css';

function createHost(width: number) {
  const host = document.createElement('div');
  host.style.cssText = 'width:' + width + 'px;font:14px system-ui,sans-serif;visibility:hidden';
  document.body.append(host);
  return host;
}

function key(host: HTMLElement, key: string) {
  host.querySelector('[role=listbox]')!.dispatchEvent(new KeyboardEvent('keydown', { key }));
}

it('对照图尺寸一致。标注不带解读，普通图不显示重点，两者都能查看原值', ({ onTestFinished }) => {
  const host = createHost(740);
  onTestFinished(() => host.remove());
  const task = READING_TASKS.find((t) => t.plan.reading === 'turn')!;
  const input = taskPresentation(task, 'annotated');
  const sizes: number[] = [];
  for (const mode of ['plain', 'annotated'] as const) {
    const dispose = mountReadingFigure(host, input, mode, false);
    sizes.push(host.clientHeight);
    expect(host.querySelectorAll('[data-chart-focus]')).toHaveLength(mode === 'plain' ? 0 : 2);
    expect(host.querySelectorAll('[data-chart-span]')).toHaveLength(mode === 'plain' ? 0 : 1);
    expect(host.querySelector('figcaption, .reading-bars, .reading-metrics')).toBeNull();
    expect(host.innerHTML).not.toContain(input.headline);
    expect(host.innerHTML).not.toContain(input.detail);
    expect(host.querySelector('.reading-legend')!.textContent).toContain('温室气温');
    expect(host.querySelector('.reading-legend')!.textContent).toContain('℃');
    host.style.visibility = 'visible';
    key(host, 'ArrowRight');
    key(host, 'Enter');
    expect(host.querySelector('[role=status]')!.textContent).toBe('10 时　温室气温 14℃');
    key(host, 'Escape');
    expect(host.querySelector('[role=status]')!.textContent).not.toContain('14℃');
    const chart = host.querySelector<HTMLElement>('[role=listbox]')!;
    dispose();
    expect(chart.onkeydown).toBeNull();
    expect(host.childElementCount).toBe(0);
  }
  expect(sizes[0]).toBe(sizes[1]);
  expect(sizes[0]).toBeGreaterThan(200);
});

it.for([274, 840])('自适应答题图在 %i px 宽度下保留解读和单位，数字回答不挂载图表', (width, { onTestFinished }) => {
  const host = createHost(width);
  onTestFinished(() => host.remove());
  for (const task of READING_TASKS) {
    const input = taskPresentation(task, 'adaptive');
    const dispose = mountReadingFigure(host, input, 'adaptive', true);
    expect(host.querySelector('figcaption')!.textContent).toContain(input.headline);
    expect(host.querySelector('figcaption')!.textContent).toContain(input.detail);
    expect(host.scrollWidth).toBeLessThanOrEqual(width + 1);
    expect(host.clientHeight, task.id).toBeLessThanOrEqual(input.format === 'pair' ? 500 : 335);
    if (input.format === 'number') {
      expect(host.querySelector('.reading-amount')!.textContent).toBe(input.amount.value + ' ' + input.amount.unit);
      expect(host.querySelector('canvas,svg,[role=listbox]')).toBeNull();
    } else {
      expect(host.querySelector('[role=listbox]')).not.toBeNull();
      if (task.plan.reading === 'higher') expect(host.querySelectorAll('[data-chart-higher]')).toHaveLength(3);
      else expect(host.querySelector('[data-chart-focus]')).not.toBeNull();
      expect(host.querySelectorAll('.reading-metric')).toHaveLength(input.format === 'pair' ? 3 : 0);
      expect(host.querySelectorAll('[data-brief-index]')).toHaveLength(input.format === 'pair' ? input.brief.companion.labels.length : 0);
    }
    dispose();
  }
});

it('辅助图与主图读取同一列，改宽后仍对齐，卸载后没有旧的点击监听', async ({ onTestFinished }) => {
  const host = createHost(810);
  const task = READING_TASKS.find((t) => t.plan.reading === 'swing')!;
  const input = taskPresentation(task, 'adaptive');
  const dispose = mountReadingFigure(host, input, 'adaptive', false);
  onTestFinished(() => {
    dispose();
    host.remove();
  });
  host.style.visibility = 'visible';
  const bars = host.querySelector<HTMLElement>('.reading-bars')!;
  const center = (selector: string) => {
    const box = host.querySelector(selector)!.getBoundingClientRect();
    return box.x + box.width / 2;
  };
  const column = '[data-brief-index="4"] rect[rx]';
  const gap = () => Math.abs(center('[data-chart-focus=point] circle') - center(column));
  expect(gap()).toBeLessThan(1);
  bars.querySelector(column)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(host.querySelector('[role=status]')!.textContent).toContain('118 − 162 = −44 件');
  host.style.width = '310px';
  await expect.poll(() => bars.querySelector('svg')!.getAttribute('width')).toBe('310');
  expect(gap()).toBeLessThan(1);
  key(host, 'Home');
  key(host, 'Enter');
  expect(host.querySelector('[role=status]')!.textContent).toContain('首期没有上期');
  dispose();
  expect(bars.onclick).toBeNull();
  expect(host.childElementCount).toBe(0);
});

it('每个方向落在对应的本期列，普通图不显统计，单图导出保持相同位置与计数', ({ onTestFinished }) => {
  const host = createHost(740);
  onTestFinished(() => host.remove());
  for (const id of ['energy', 'postcards']) {
    const task = READING_TASKS.find((t) => t.id === id)!;
    const result = taskPresentation(task, 'annotated');
    for (const mode of ['plain', 'annotated'] as const) {
      const dispose = mountReadingFigure(host, result, mode, false);
      const selector = id === 'energy' ? '[data-chart-step][data-direction="down"]' : '[data-chart-higher]';
      const attr = id === 'energy' ? 'data-chart-step' : 'data-chart-higher';
      const expected = id === 'energy' ? ['1', '3', '6'] : ['1', '5', '6'];
      const indices = (target: ParentNode) => Array.from(target.querySelectorAll(selector), (el) => el.getAttribute(attr));
      if (mode === 'plain') {
        expect(host.querySelector('.reading-stats,[data-chart-step],[data-chart-higher]')).toBeNull();
      } else {
        expect(indices(host)).toEqual(expected);
        expect(host.querySelector('.reading-stats')?.textContent).toContain(id === 'energy' ? '下降 3 次' : '周二 +1 张');
        const xml = new DOMParser().parseFromString(presentationSvg(result, '统计', true, []), 'image/svg+xml');
        expect(indices(xml)).toEqual(expected);
        expect(xml.querySelector('desc')?.textContent).toContain(id === 'energy' ? '下降 3 次' : '周二、周六、周日');
        if (id === 'energy') {
          expect(host.querySelector('[data-chart-step="0"]')).toBeNull();
          expect(host.querySelector('[data-chart-focus=point] [data-chart-dimension]')?.textContent).toBe('7 月');
        } else {
          expect(host.querySelector('[data-chart-focus]')).toBeNull();
          expect(host.querySelector('[data-chart-higher="4"]')).toBeNull();
        }
      }
      dispose();
    }
  }
});
