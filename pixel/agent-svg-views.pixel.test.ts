import { afterEach, expect, it } from 'vitest';
import { mountView } from '@weiliang0121/rendx-runtime';

import { diagramAdapter } from '../playground/agent/src/views/diagram';
import { miniChartAdapter } from '../playground/agent/src/views/mini-chart';

const host = document.createElement('div');
const source = 'flowchart LR\nA[Entry] --> B[Renderer]';

afterEach(() => {
  host.remove();
  host.replaceChildren();
});

function parse(svg: string) {
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  expect(root.localName).toBe('svg');
  expect(root.namespaceURI).toBe('http://www.w3.org/2000/svg');
  return root;
}

it('流程图等比缩放，保留架构说明和自定义颜色，解析失败后仍能更新', () => {
  document.body.append(host);
  const options = { architecture: { nodes: { A: { detail: '应用入口' } } }, theme: { colors: { primary: '#128866' } } };
  const view = mountView(host, diagramAdapter, { data: { source, options }, size: { width: 480, height: 140 }, theme: 'light' });
  const svg = host.querySelector('svg')!;
  const bounds = svg.getAttribute('viewBox');
  expect(svg.textContent).toContain('应用入口');
  expect(svg.querySelector('rect')?.getAttribute('fill')).toBe('#ffffff');
  view.update({ size: { width: 240, height: 300 } });
  expect(host.querySelector('svg')).toBe(svg);
  expect(svg.getAttribute('viewBox')).toBe(bounds);
  expect(svg.getBoundingClientRect().width).toBe(240);
  expect(svg.getBoundingClientRect().height).toBe(300);
  const matrix = svg.getScreenCTM()!;
  expect(matrix.a).toBeCloseTo(matrix.d);

  const previous = view.exportSVG();
  expect(() => view.update({ data: { source: 'flowchart TD\nA[bad' }, size: { width: 70, height: 90 }, theme: 'dark' })).toThrow(SyntaxError);
  expect(view.exportSVG()).toBe(previous);
  expect(host.querySelector('svg')).toBe(svg);
  view.update({ theme: 'dark' });
  const dark = parse(view.exportSVG());
  expect(dark.getAttribute('width')).toBe('240');
  expect(dark.querySelector('rect')?.getAttribute('fill')).toBe('#151b22');
  expect(dark.querySelector('path[stroke="#128866"]')).not.toBeNull();
  expect(options.theme).not.toHaveProperty('preset');
  view.update({ data: { source: 'sequenceDiagram\nA->>B: 更新', options: { theme: 'light' } } });
  expect(host.textContent).toContain('更新');
  expect(host.querySelector('rect')?.getAttribute('fill')).toBe('#ffffff');
  view.dispose();
  expect(host.children).toHaveLength(0);
});

it('行内图换数据、换主题和尺寸时复用 SVG，导出保留名称与显式配色', () => {
  document.body.append(host);
  const data = { type: 'progress' as const, value: 0.5, label: '完成 <50%>' };
  const view = mountView(host, miniChartAdapter, { data, size: { width: 100, height: 12 }, theme: 'light' });
  const svg = host.querySelector('svg')!;
  const [track, fill] = svg.querySelectorAll('rect');
  const light = [track.getAttribute('fill'), fill.getAttribute('fill')];
  data.value = 0.75;
  view.update({ data, size: { width: 120, height: 10 } });
  expect(fill.getAttribute('width')).toBe('90');
  view.update({ theme: 'dark' });
  expect(track.getAttribute('fill')).not.toBe(light[0]);
  expect(fill.getAttribute('fill')).not.toBe(light[1]);
  const previous = view.exportSVG();
  expect(parse(previous).getAttribute('aria-label')).toBe(data.label);
  expect(() => view.update({ data: { type: 'line', values: [1], domain: [1, 0] }, size: { width: 99, height: 20 } })).toThrow(RangeError);
  expect(view.exportSVG()).toBe(previous);

  view.update({ data: { type: 'segments', segments: [{ value: 1, fill: '#abcdef' }, { value: 2 }] } });
  view.update({ theme: 'light' });
  expect(fill.getAttribute('fill')).toBe('#abcdef');
  expect(svg.getAttribute('aria-hidden')).toBe('true');
  view.update({ data: { type: 'area', values: [2, 1, 3], stroke: '#aabbcc' } });
  view.update({ size: { width: 160, height: 40 } });
  expect(host.querySelector('svg')).toBe(svg);
  const area = parse(view.exportSVG());
  expect(area.getAttribute('viewBox')).toBe('0 0 160 40');
  expect(area.querySelector('path[stroke="#aabbcc"]')).not.toBeNull();
  expect(area.querySelector('rect')).toBeNull();
  view.dispose();
  expect(host.children).toHaveLength(0);
});

it('共用宿主时只替换和清理各自的图', () => {
  const sibling = document.createElement('button');
  host.append(sibling);
  const size = { width: 240, height: 120 };
  const diagram = mountView(host, diagramAdapter, { data: { source }, size, theme: 'light' });
  const mini = mountView(host, miniChartAdapter, { data: { type: 'qr', modules: [[1]] }, size, theme: 'dark' });
  const qr = host.lastElementChild;
  diagram.update({ theme: 'dark' });
  diagram.dispose();
  expect(host.firstElementChild).toBe(sibling);
  expect(host.lastElementChild).toBe(qr);
  expect(parse(mini.exportSVG()).querySelector('path')?.getAttribute('fill')).toBe('#000');
  mini.dispose();
  expect(host.children).toHaveLength(1);
  expect(host.firstElementChild).toBe(sibling);
});
