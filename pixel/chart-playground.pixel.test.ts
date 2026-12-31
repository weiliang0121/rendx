import { afterEach, expect, it, vi } from 'vitest';

import { ChartPlugin } from '@weiliang0121/rendx-chart-plugin';
import { findChartExample } from '../playground/chart/src/registry';
import { runExample } from '../playground/shared/src/example/runtime';

import '../playground/shared/src/example.css';

import type { ExampleRun } from '../playground/shared/src/example/runtime';

let example: ExampleRun | undefined;
let host: HTMLElement;

function mount(code: string, onSize?: (width: number, height: number) => void) {
  host = document.body.appendChild(document.createElement('div'));
  host.style.cssText = 'width: 580px; height: 400px';
  return runExample(code, host, onSize);
}

afterEach(() => {
  example?.dispose();
  example = undefined;
  host.remove();
});

it('图表示例目录可从报表图形锚点进入三个示例', async () => {
  const frame = document.createElement('iframe');
  frame.src = '/playground/chart/index.html#报表图形';
  const loaded = new Promise<void>((resolve) => {
    frame.onload = () => resolve();
  });
  host = document.body.appendChild(frame);
  await loaded;
  await expect.poll(() => frame.contentDocument?.querySelector('.summary a[href="#报表图形"]')).toBeTruthy();
  await expect.poll(() => frame.contentDocument?.querySelector(':target')?.id).toBe('报表图形');
  const cards = frame.contentDocument!.querySelectorAll<HTMLAnchorElement>('#报表图形 .card');
  expect([...cards].map((link) => link.getAttribute('href'))).toEqual(['./example.html?id=grouped-bar', './example.html?id=heatmap', './example.html?id=waterfall']);
});

const cases = [
  { id: 'channel-sales', counts: [16, 16] },
  { id: 'store-ranking', counts: [5, 5, 5] },
  { id: 'moving-average', counts: [30, 30, 30] },
  { id: 'histogram', counts: [14, 28, 6] },
  { id: 'period-comparison', counts: [12, 12] },
  { id: 'grouped-bar', counts: [14, 14], choices: ['竖向', '横向'] },
  { id: 'heatmap', counts: [42, 42], choices: ['访问量', '成交数'] },
  { id: 'waterfall', counts: [6, 6], choices: ['预算', '实际'] },
];

it.each(cases)('Playground $id 的参数、结果表与窄屏画布使用同一请求', async ({ id, counts, choices }) => {
  example = await mount(findChartExample(id)!.code);
  const modes = [...host.querySelectorAll<HTMLButtonElement>('.chart-modes button')];
  const table = host.querySelector<HTMLButtonElement>('[data-table]')!;
  const narrow = host.querySelector<HTMLInputElement>('input')!;
  const width = () => host.querySelector('canvas')?.clientWidth;
  expect(modes).toHaveLength(counts.length);
  if (choices) expect(modes.map((button) => button.textContent)).toEqual(choices);
  expect(width()).toBe(580);
  const images = new Set<string>();
  for (const [i, button] of modes.entries()) {
    button.click();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('[role="alert"]:not([hidden])')).toBeNull();
    expect(host.querySelectorAll('.chart-plot > div')).toHaveLength(1);
    // 所有图层合在一起检查，避免绑定到具体的图层编号。
    images.add([...host.querySelectorAll('canvas')].map((canvas) => canvas.toDataURL()).join(''));
    table.click();
    const rows = [...host.querySelectorAll('tbody tr')].map((row) => [...row.querySelectorAll('td')].map((cell) => cell.title || cell.textContent!));
    expect(rows).toHaveLength(counts[i]);
    if (id === 'channel-sales') expect(rows[1].at(-1)).toBe(i === 0 ? '223000' : '1');
    if (id === 'store-ranking') expect(rows[0][0]).toBe(['武林店', '东站店', '南山店'][i]);
    if (id === 'moving-average') {
      const days = [3, 7, 14][i];
      expect(Number(rows[13][2])).toBeCloseTo(rows.slice(14 - days, 14).reduce((sum, row) => sum + Number(row[1]), 0) / days);
    }
    if (id === 'histogram') expect(rows.reduce((sum, row) => sum + Number(row[1]), 0)).toBe(342);
    if (id === 'period-comparison') expect(Number(rows[7].at(-1))).toBeCloseTo(1 / 3);
    if (id === 'grouped-bar') {
      expect(rows.filter(([store]) => store === '南山店')).toEqual([
        ['南山店', '堂食', '680'],
        ['南山店', '自提', '490'],
      ]);
    }
    if (id === 'heatmap') {
      expect(rows).toContainEqual(['周三', '00–04', '0', '0']);
      expect(rows).toContainEqual(['周四', '16–20', '—', '—']);
      expect(Math.max(...rows.map((row) => Number(row[2 + i])).filter(Number.isFinite))).toBe([672, 66][i]);
    }
    if (id === 'waterfall') {
      const gross = ['34', '32'][i];
      expect(rows[2].slice(3, 5)).toEqual(['0', gross]);
      expect(rows[3][3]).toBe(gross);
      expect(rows[5].slice(3, 5)).toEqual(['0', ['14', '9'][i]]);
    }
    table.click();
  }
  expect(images.size).toBe(counts.length);
  narrow.click();
  expect(width()).toBe(320);
  narrow.click();
  expect(width()).toBe(580);
  host.style.width = '250px';
  await expect.poll(width).toBe(250);
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
  example.dispose();
  expect(host.childElementCount).toBe(0);
});

it('重新排版不重复准备请求，卸载后可重新运行示例', async () => {
  example = await mount(`
    import { prepareChartRequest } from '@weiliang0121/rendx-chart-plugin';
    return chartDemo({ title: '次数', choices: ['甲', '乙'] }, (choice) => {
      container.dataset.prepared = Number(container.dataset.prepared || 0) + 1;
      return prepareChartRequest({ data: [{ name: choice, value: 1 }], channels: { x: 'name', y: 'value' } });
    });
  `);
  host.style.width = '420px';
  await expect.poll(() => host.querySelector('canvas')?.clientWidth).toBe(420);
  expect(host.dataset.prepared).toBe('1');
  host.querySelectorAll<HTMLButtonElement>('.chart-modes button')[1].click();
  expect(host.dataset.prepared).toBe('2');
  example.dispose();
  example = await runExample(findChartExample('channel-sales')!.code, host);
  expect(host.querySelectorAll('.chart-demo')).toHaveLength(1);
  expect(host.querySelector('[aria-pressed="true"]')?.textContent).toBe('金额');
});

it('更新已有图表复用画布，错误补丁保留画面和导出结果，之后仍可继续更新', async () => {
  const onSize = vi.fn();
  example = await mount(findChartExample('chart-session')!.code, onSize);
  const click = (selector: string) => host.querySelector<HTMLButtonElement>(selector)!.click();
  const total = () => host.querySelector('strong')!.textContent;
  const patch = host.querySelector('output')!;
  const canvases = () => [...host.querySelectorAll('canvas')];
  const initial = canvases();
  const pixels = () =>
    canvases()
      .map((canvas) => canvas.toDataURL())
      .join('');
  const before = pixels();
  expect(total()).toContain('480 单');
  click('[data-edit]');
  expect(total()).toContain('520 单');
  expect(patch.textContent).toContain('{"upsert":[{"星期":"周三","订单":94}]}');
  expect(pixels()).not.toBe(before);
  click('[data-weekend]');
  expect(total()).toContain('660 单');
  const bars = pixels();
  click('[data-mark="line"]');
  expect(host.querySelector('[aria-pressed="true"]')?.textContent).toBe('折线图');
  const line = pixels();
  expect(line).not.toBe(bars);
  click('[data-invalid]');
  expect(patch.textContent).toContain('已拒绝 · channels.y');
  expect(pixels()).toBe(line);
  expect(total()).toContain('660 单');

  // 截获示例实际下载的 SVG，核对最近一次成功提交的图形和新增日期。
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  try {
    click('[data-download]');
    const link = download.mock.contexts[0] as HTMLAnchorElement;
    const svg = new DOMParser().parseFromString(decodeURIComponent(link.href.split(',')[1]), 'image/svg+xml');
    expect(svg.querySelector('path[stroke]')).toBeTruthy();
    expect(svg.documentElement.textContent).toContain('周六');
  } finally {
    download.mockRestore();
  }

  host.style.width = '250px';
  await expect.poll(() => canvases()[0].clientWidth).toBe(250);
  expect(onSize).toHaveBeenLastCalledWith(250, canvases()[0].clientHeight);
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
  expect(host.scrollHeight).toBeLessThanOrEqual(host.clientHeight);
  click('[data-weekend]');
  expect(patch.textContent).toContain('{"remove":["周六"]}');
  click('[data-edit]');
  expect(total()).toContain('560 单');
  expect(patch.textContent).toContain('134');
  expect(host.querySelector('[aria-pressed="true"]')?.textContent).toBe('折线图');
  expect(canvases()).toHaveLength(initial.length);
  initial.forEach((canvas, i) => expect(canvases()[i]).toBe(canvas));
  example.dispose();
  expect(host.childElementCount).toBe(0);
});

it('Agent 分包绘图可暂停、跳过错行并重播，后续消息继续更新同一画布', async () => {
  example = await mount(findChartExample('chart-stream')!.code);
  const pause = host.querySelector<HTMLButtonElement>('[data-pause]')!;
  const step = host.querySelector<HTMLButtonElement>('[data-step]')!;
  const replay = host.querySelector<HTMLButtonElement>('[data-replay]')!;
  const status = host.querySelector('output')!;
  const skipped = host.querySelector('[data-skipped]')!;
  const total = () => host.querySelector('strong')!.textContent;
  const pixels = async () => {
    await new Promise(requestAnimationFrame);
    return [...host.querySelectorAll('canvas')].map((canvas) => canvas.toDataURL()).join('');
  };

  pause.click();
  expect(status.textContent).toContain('已暂停');
  expect(total()).toContain('194 单');
  const first = await pixels();
  const canvases = [...host.querySelectorAll('canvas')];
  expect(canvases.length).toBeGreaterThan(0);
  step.click();
  expect(host.querySelector('code')!.textContent).toContain('"星期":"周三"');
  step.click();
  const fourDays = await pixels();
  expect(fourDays).not.toBe(first);
  step.click();
  expect(skipped.textContent).toContain('第 4 行 · patch.upsert[0].星期');
  expect(total()).toContain('350 单');
  expect(await pixels()).toBe(fourDays);
  step.click();
  expect(total()).toContain('480 单');
  expect(await pixels()).not.toBe(fourDays);
  step.click();
  expect(total()).toContain('520 单');
  step.click();
  step.click();
  step.click();
  expect(total()).toContain('780 单');
  expect(status.textContent).toContain('已完成');
  expect(step.disabled).toBe(true);
  expect(await pixels()).not.toBe(fourDays);
  canvases.forEach((canvas, i) => expect(host.querySelectorAll('canvas')[i]).toBe(canvas));

  replay.click();
  pause.click();
  expect(skipped.textContent).toBe('');
  expect(await pixels()).toBe(first);
  host.style.width = '250px';
  await expect.poll(() => host.querySelector('canvas')!.clientWidth).toBe(250);
  pause.click();
  await expect.poll(total, { timeout: 3000 }).toContain('248 单');
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
  expect(host.scrollHeight).toBeLessThanOrEqual(host.clientHeight);
  replay.click();
  expect(host.querySelectorAll('.chart-plot > div')).toHaveLength(1);
  expect(total()).toContain('194 单');
  example.dispose();
  expect(host.childElementCount).toBe(0);
});

it('图上追问拒绝错误明细和字段，按渠道拆分后保留日期条件', async () => {
  example = await mount(findChartExample('chart-follow-up')!.code);
  const click = (selector: string) => host.querySelector<HTMLButtonElement>(selector)!.click();
  const selection = () => host.querySelector('[data-selection]')!.textContent;
  const summary = () => host.querySelector('[data-summary]')!.textContent;
  const error = () => host.querySelector('output[data-error="true"]');
  const pixels = () => [...host.querySelectorAll('canvas')].map((canvas) => canvas.toDataURL()).join('');
  const start = host.querySelector<HTMLSelectElement>('[data-start]')!;
  const end = host.querySelector<HTMLSelectElement>('[data-end]')!;
  const canvas = host.querySelector('canvas')!;
  const initial = selection();
  const daily = pixels();
  expect([start.value, end.value]).toEqual(['2026-12-09', '2026-12-11']);
  expect(initial).toContain('342 单');

  for (const [button, reason] of [
    ['[data-invalid]', '应为 96 单'],
    ['[data-field]', 'patch.channels.y'],
  ]) {
    click(button);
    expect(error()?.textContent).toContain(reason);
    expect(selection()).toBe(initial);
    expect(pixels()).toBe(daily);
  }
  click('[data-split]');
  expect(error()).toBeNull();
  expect(summary()).toMatch(/App\s*210.*Web\s*132/);
  expect(selection()).toBe(initial);
  expect(pixels()).not.toBe(daily);
  click('[data-week]');
  expect(selection()).toBe(initial);
  start.value = '2026-12-07';
  start.dispatchEvent(new Event('change', { bubbles: true }));
  end.value = '2026-12-08';
  end.dispatchEvent(new Event('change', { bubbles: true }));
  expect(selection()).toContain('190 单');
  click('[data-split]');
  expect(summary()).toMatch(/App\s*108.*Web\s*82/);
  expect(host.querySelector('canvas')).toBe(canvas);
});

it('图上拖动选择日期，缩放和窄屏重排只改变显示范围', async () => {
  const draw = vi.spyOn(CanvasRenderingContext2D.prototype, 'fillText');
  const brush = vi.spyOn(ChartPlugin.prototype, 'endBrush');
  const dates = () => new Map(draw.mock.calls.filter(([label]) => label.startsWith('周')).map(([label, x]) => [label, x]));
  try {
    example = await mount(findChartExample('chart-follow-up')!.code);
    const chart = brush.mock.instances[0];
    if (!(chart instanceof ChartPlugin)) throw new Error('示例没有创建刷选图表');
    const selectedKeys = () => chart.brushSelection?.keys;
    expect(selectedKeys()).toEqual(['2026-12-09', '2026-12-10', '2026-12-11']);
    const week = dates();
    expect([...week.keys()]).toEqual(['周一', '周二', '周三', '周四', '周五', '周六', '周日']);
    // 以横轴刻度定位，不依赖示例的边距或像素比。
    const surface = host.querySelector('canvas:last-of-type')!;
    const bounds = surface.getBoundingClientRect();
    const fire = (type: string, x: number) => surface.dispatchEvent(new PointerEvent(type, { clientX: bounds.left + x, clientY: bounds.top + bounds.height / 2, bubbles: true }));
    const selection = () => host.querySelector('[data-selection]')!.textContent;
    fire('pointerdown', week.get('周四')!);
    fire('pointerup', week.get('周四')!);
    expect(selection()).toContain('135 单');
    expect(selectedKeys()).toEqual(['2026-12-10']);
    fire('pointerdown', week.get('周二')! - 5);
    fire('pointermove', week.get('周三')! + 5);
    fire('pointerup', week.get('周三')! + 5);
    expect(selection()).toContain('208 单');
    host.querySelector<HTMLButtonElement>('[data-split]')!.click();
    const detail = ['2026-12-08|App', '2026-12-08|Web', '2026-12-09|App', '2026-12-09|Web'];
    expect(selectedKeys()).toEqual(detail);
    const zoom = host.querySelector<HTMLButtonElement>('[data-zoom]')!;
    draw.mockClear();
    zoom.click();
    expect(zoom.getAttribute('aria-pressed')).toBe('true');
    expect([...dates().keys()]).toEqual(['周二', '周三']);
    expect(selectedKeys()).toEqual(detail);
    host.style.width = '320px';
    await expect.poll(() => surface.clientWidth).toBe(320);
    expect(selection()).toContain('208 单');
    expect(selectedKeys()).toEqual(detail);
    expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
    zoom.click();
    expect(zoom.getAttribute('aria-pressed')).toBe('false');
    expect(selection()).toContain('208 单');
    expect(selectedKeys()).toEqual(detail);
  } finally {
    brush.mockRestore();
    draw.mockRestore();
  }
});

it('图上追问重播可以单步暂停，卸载时取消尚未到达的批次', async () => {
  example = await mount(findChartExample('chart-follow-up')!.code);
  const replay = host.querySelector<HTMLButtonElement>('[data-replay]')!;
  const next = host.querySelector<HTMLButtonElement>('[data-next]')!;
  const summary = () => host.querySelector('[data-summary]')!.textContent;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  try {
    replay.click();
    expect(summary()).toContain('2 / 7 天');
    vi.advanceTimersToNextTimer();
    expect(summary()).toContain('5 / 7 天');
    next.click();
    expect(summary()).toContain('764 单');
    expect(vi.getTimerCount()).toBe(0);
    expect(replay.textContent).toBe('继续');
    replay.click();
    expect(host.querySelector('[data-selection]')?.textContent).toContain('342 单');
    vi.advanceTimersToNextTimer();
    expect(host.querySelector('output')?.textContent).toContain('patch.channels.y');
    vi.advanceTimersToNextTimer();
    expect(host.querySelector('output')?.textContent).toContain('应为 96 单');
    vi.runAllTimers();
    expect(summary()).toMatch(/App\s*210.*Web\s*132/);
    replay.click();
    expect(vi.getTimerCount()).toBe(1);
    example.dispose();
    expect(vi.getTimerCount()).toBe(0);
    expect(host.childElementCount).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it('运行出错时清理已挂载的预览和监听，保留可用的编辑区', async () => {
  const code = `
    import { prepareChartRequest } from '@weiliang0121/rendx-chart-plugin';
    chartDemo({ title:'示例', choices: ['甲'] }, () => prepareChartRequest({ data: [{ x:'A', y:1 }], channels: {x:'x',y:'y'} }));
    throw new Error('示例错误');
  `;
  await expect(mount(code)).rejects.toThrow('示例错误');
  expect(host.childElementCount).toBe(0);
});
