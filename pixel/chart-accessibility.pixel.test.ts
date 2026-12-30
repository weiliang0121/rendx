import { afterEach, describe, expect, it } from 'vitest';
import { cdp, server, userEvent } from 'vitest/browser';

import { chartFromSpec, parseChartRequest } from '@weiliang0121/rendx-chart-plugin';
import { cleanup, mountApp, snapshot } from './helpers';

afterEach(cleanup);

function create(id: string, x: number) {
  const { spec } = parseChartRequest({
    id,
    accessibility: { label: id, description: '按月统计', keyboard: true },
    plot: { x, y: 20, width: 180, height: 140 },
    data: [
      { month: '一月', sales: 1200 },
      { month: '二月', sales: 2400 },
    ],
    channels: { x: 'month', y: 'sales' },
    guides: [{ type: 'axis', axis: 'y', tick: { format: { type: 'number', thousands: true, suffix: '件' } } }],
    tooltip: { width: 100, lineHeight: 16 },
    brush: {},
  });
  return chartFromSpec(spec);
}

// Vitest 的测试文档运行在 iframe 中，在浏览器的可访问性树里检查实际暴露的名称和值。
async function listbox(name: string) {
  const session = cdp();
  const { frameTree } = await session.send('Page.getFrameTree');
  const frame = frameTree.childFrames?.find((child) => child.frame.url === location.href)?.frame;
  const { nodes } = await session.send('Accessibility.getFullAXTree', { frameId: frame?.id });
  const list = nodes.find((node) => node.role?.value === 'listbox' && node.name?.value === name);
  const option = nodes.find((node) => node.parentId === list?.nodeId && node.role?.value === 'option');
  return { list, option };
}

describe.each(['canvas', 'svg'] as const)('%s 图表键盘浏览', (renderer) => {
  it('Tab 在图表之间移动，方向键更新辅助技术可读的行，焦点不影响导出与指针命中', async () => {
    const app = mountApp({ width: 480, height: 200, renderer, lazyLayers: true });
    const first = create('订单', 50);
    const second = create('发货', 290);
    app.use(first).use(second).render();
    const before = await snapshot(app);
    const controls = app.container!.querySelectorAll<HTMLElement>('[role="listbox"]');
    expect(controls).toHaveLength(2);
    const [left, right] = controls;
    left.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(left.lastElementChild!.getAttribute('aria-posinset')).toBe('2');
    expect(left.textContent).toContain('二月 · bar 2,400件');
    expect(right.lastElementChild!.getAttribute('aria-posinset')).toBe('1');
    expect(left.getAttribute('aria-label')).toBe('订单');
    expect(left.getAttribute('aria-description')).toBe('按月统计');
    expect(left.lastElementChild!.getAttribute('role')).toBe('option');
    expect(left.lastElementChild!.getAttribute('aria-label')).toBe('二月 · bar 2,400件');
    expect(left.lastElementChild!.getAttribute('aria-selected')).toBe('true');
    // Playwright 只能在 Chromium 中通过 CDP 读取原生可访问性树。
    if (server.browser === 'chromium') {
      const { list, option } = await listbox('订单');
      expect(list?.description?.value).toBe('按月统计');
      expect(option?.name?.value).toBe('二月 · bar 2,400件');
      expect(option?.properties?.find((item) => item.name === 'selected')?.value.value).toBe(true);
    }
    expect(left.getAttribute('aria-activedescendant')).toBe(left.lastElementChild!.id);
    const dot = left.firstElementChild!.getBoundingClientRect();
    const base = app.container!.getBoundingClientRect();
    const px = dot.left + dot.width / 2 - base.left;
    expect(first.hitTest(px, 65)?.datum.month).toBe('二月');
    expect(document.elementFromPoint(dot.left, base.top + 65)).toBe(app.observer.renderer.el);
    expect((await snapshot(app)).at(185, 24)).toEqual(before.at(185, 24));
    await userEvent.tab();
    expect(document.activeElement).toBe(right);
    expect(left.childElementCount).toBe(1);
    await userEvent.keyboard('{End}{Escape}');
    expect(right.childElementCount).toBe(1);
    expect(right.lastElementChild!.getAttribute('aria-posinset')).toBe('2');
    app.unuse(first);
    expect(left.isConnected).toBe(false);
    expect(document.activeElement).toBe(right);
  });

  it('次触点不触发提示或刷选，取消后还原已确认的选择', () => {
    const app = mountApp({ width: 260, height: 200, renderer, touchAction: 'none' });
    const chart = create('销售', 50);
    app.use(chart).render();
    const el = app.observer.renderer.el;
    const rect = el.getBoundingClientRect();
    const fire = (type: string, x: number, isPrimary = true) => el.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: isPrimary ? 1 : 2, isPrimary, clientX: rect.left + x, clientY: rect.top + 90, bubbles: true }));
    fire('pointermove', 80);
    const hover = chart.hover;
    expect(hover).not.toBeNull();
    fire('pointermove', 210, false);
    fire('pointerleave', 240, false);
    expect(chart.hover).toBe(hover);
    fire('pointerdown', 80, false);
    expect(app.interaction.isLocked('pointer-exclusive')).toBe(false);
    fire('pointerdown', 70);
    fire('pointermove', 130);
    fire('pointerup', 130);
    const selection = chart.brushSelection;
    expect(selection).not.toBeNull();
    fire('pointerdown', 90);
    fire('pointermove', 210);
    fire('pointercancel', 210, false);
    expect(app.interaction.isLocked('pointer-exclusive')).toBe(true);
    fire('pointercancel', 210);
    expect(app.interaction.isLocked('pointer-exclusive')).toBe(false);
    expect(chart.brushSelection).toBe(selection);
    expect(chart.brushNode?.display).toBe(true);
  });
});
