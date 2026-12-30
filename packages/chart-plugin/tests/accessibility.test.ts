import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';
import { cartesian, chartFromSpec, parseChartRequest, safeParseChartSpec } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { ChartSpec } from '../src/main';

const rows = [
  { month: '四月', count: 1300, group: '西' },
  { month: '五月', count: 2700, group: '东' },
  { month: '六月', count: 4200, group: '西' },
];
const accessibility = { label: '订单量', description: '按月汇总', keyboard: true };
const spec = {
  plot: { x: 20, y: 10, width: 340, height: 200 },
  key: 'month',
  data: rows,
  channels: { x: 'month', y: 'count' },
  guides: [{ type: 'axis', axis: 'y', tick: { format: { type: 'number', thousands: true } } }],
  accessibility,
} satisfies ChartSpec;

let app: App;
function control() {
  return app.container!.querySelector<HTMLElement>('[role="listbox"]')!;
}

function move(element: HTMLElement, key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
  element.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => {
  installMockCanvas();
  vi.stubGlobal('Path2D', class Path2DStub {});
  app = new App({ width: 400, height: 240, lazyLayers: true });
});

afterEach(() => {
  app.dispose();
  vi.unstubAllGlobals();
});

describe('图表的键盘和辅助技术入口', () => {
  it('可先安装再挂载，按键按行浏览，修饰键和 Tab 交给宿主', () => {
    const chart = chartFromSpec(spec);
    app.use(chart).mount(document.body);
    const box = control();
    expect(box.tabIndex).toBe(0);
    expect(box.getAttribute('aria-label')).toBe('订单量');
    expect(box.getAttribute('aria-description')).toBe('按月汇总');
    expect(box.lastElementChild!.getAttribute('aria-setsize')).toBe('3');
    expect(box.lastElementChild!.getAttribute('aria-label')).toContain('四月 · bar 1,300');
    expect(box.childElementCount).toBe(1);
    box.focus();
    expect(box.textContent).toContain('四月');
    expect(move(box, 'Tab')).toBe(false);
    expect(move(box, 'ArrowRight', { ctrlKey: true })).toBe(false);
    expect(move(box, 'ArrowRight')).toBe(true);
    expect(box.textContent).toContain('五月');
    move(box, 'End');
    move(box, 'ArrowDown');
    expect(box.lastElementChild!.getAttribute('aria-posinset')).toBe('3');
    move(box, 'ArrowUp');
    expect(box.lastElementChild!.getAttribute('aria-posinset')).toBe('2');
    move(box, 'Home');
    move(box, 'ArrowLeft');
    expect(box.lastElementChild!.getAttribute('aria-posinset')).toBe('1');
    expect(move(box, 'Escape')).toBe(true);
    expect(box.childElementCount).toBe(1);
    expect(move(box, 'Escape')).toBe(false);
    move(box, 'End');
    expect(box.textContent).toContain('六月');
    box.blur();
    expect(box.textContent).toBe('');
    expect(chart.hover).toBeNull();
  });

  it('保留行键与焦点，更新位置、数据、格式和空状态，卸载移除监听', () => {
    const chart = chartFromSpec(spec);
    app.mount(document.body).use(chart);
    const box = control();
    box.focus();
    move(box, 'ArrowRight');
    chart
      .setData([{ ...rows[1], count: 2800 }, rows[0]])
      .setCoord(cartesian({ ...spec.plot, x: 30 }))
      .render();
    expect(box.style.left).toBe('30px');
    expect(box.lastElementChild!.getAttribute('aria-posinset')).toBe('1');
    expect(box.textContent).toContain('五月 · bar 2,800');
    chart.setGuides([{ type: 'axis', axis: 'y', tick: { format: { type: 'number', suffix: '件' } } }]).render();
    app.clear();
    expect(control()).toBe(box);
    expect(box.textContent).toContain('2800件');
    expect(document.activeElement).toBe(box);
    chart.setData([]).render();
    expect(box.getAttribute('role')).toBe('img');
    expect(box.hasAttribute('tabindex')).toBe(false);
    expect(box.hasAttribute('aria-activedescendant')).toBe(false);
    expect(box.childElementCount).toBe(0);
    chart.setData(rows).render();
    expect(control()).toBe(box);
    app.unuse(chart);
    expect(box.isConnected).toBe(false);
    expect(move(box, 'End')).toBe(false);
    app.use(chart);
    expect(control()).not.toBe(box);
    app.dispose();
    expect(app.container).toBeNull();
  });

  it('不启用时不增加元素，仅提供名称时提供图像语义，挂载前卸载不留订阅', () => {
    const first = chartFromSpec(spec);
    app.use(first);
    app.unuse(first);
    app.mount(document.body).use(chartFromSpec({ ...spec, accessibility: undefined }));
    expect(app.container!.querySelector('[aria-label]')).toBeNull();
    app.use(chartFromSpec({ ...spec, id: 'other', accessibility: { label: '只读' } }));
    const image = app.container!.querySelector('[role="img"]')!;
    expect(image.getAttribute('aria-label')).toBe('只读');
    expect(image.hasAttribute('tabindex')).toBe(false);
    expect(control()).toBeNull();
  });

  it('分面按面板顺序浏览，重复类别按行选择，值按纯文本处理', () => {
    const data = [...rows, { ...rows[0], count: 800 }];
    const chart = chartFromSpec({ ...spec, key: undefined, data, facet: { field: 'group', columns: 2 } });
    app.mount(document.body).use(chart);
    const box = control();
    box.focus();
    expect(box.textContent).toContain('西 · 四月');
    move(box, 'ArrowRight');
    expect(box.textContent).toContain('西 · 六月');
    move(box, 'ArrowRight');
    expect(box.textContent).toContain('西 · 四月 · bar 800');
    move(box, 'End');
    expect(box.textContent).toContain('东 · 五月');
    chart.setData([{ ...rows[1], month: '<b>七月</b>' }]).render();
    expect(box.querySelector('b')).toBeNull();
    expect(box.textContent).toContain('<b>七月</b>');
  });

  it('键盘跳过缺值和窗口外的邻点，扇区取角度中点', () => {
    const line = chartFromSpec({
      ...spec,
      key: undefined,
      mark: 'line',
      window: { pad: 1 },
      data: [1, 2, null, 3, 4].map((v, t) => ({ t, v })),
      channels: { x: { field: 't', scale: { type: 'linear', domain: [1, 3] } }, y: 'v' },
    });
    app.mount(document.body).use(line);
    expect(control().lastElementChild!.getAttribute('aria-setsize')).toBe('2');
    expect(control().lastElementChild!.getAttribute('aria-label')).toContain('line 2');
    app.unuse(line);
    app.use(
      chartFromSpec({
        plot: { width: 200, height: 200 },
        data: [
          { start: 0, end: 1 },
          { start: 1, end: 2 },
        ],
        channels: { x0: 'start', x: 'end' },
        mark: 'arc',
        accessibility,
      }),
    );
    const box = control();
    box.focus();
    expect(box.lastElementChild!.getAttribute('aria-setsize')).toBe('2');
    expect((box.firstElementChild as HTMLElement).style.top).toBe('50px');
    move(box, 'End');
    expect((box.firstElementChild as HTMLElement).style.top).toBe('150px');
  });

  it('绘图请求与普通声明共用输入约束', () => {
    expect(parseChartRequest({ ...spec, plot: 'auto' }).spec.accessibility).toEqual(accessibility);
    for (const [options, path] of [
      [{}, 'label'],
      [{ label: '   ' }, 'label'],
      [{ label: '摘要', keyboard: 1 }, 'keyboard'],
      [{ label: '摘要', description: [] }, 'description'],
    ] as const) {
      expect(safeParseChartSpec({ ...spec, accessibility: options })).toMatchObject({ success: false, error: { path: 'accessibility.' + path } });
    }
    expect(() => chartFromSpec({ ...spec, accessibility: { label: '' } })).toThrow('accessibility.label');
  });
});
