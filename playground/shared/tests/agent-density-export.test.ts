import { expect, it } from 'vitest';

import { BRIEF_SAMPLES } from '../../agent/src/brief-samples';
import { densityScene } from '../../agent/src/density';
import { resolvePresentation } from '../../agent/src/presentation';
import { presentationSvg } from '../../agent/src/presentation-figure';

import type { ChartDrawing } from '../../agent/src/chart';

const [{ dataset, initial }] = BRIEF_SAMPLES;

function parse(svg: string) {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(doc.querySelector('parsererror, script, foreignObject')).toBeNull();
  const root = doc.documentElement;
  const height = Number(root.getAttribute('height'));
  expect(root.getAttribute('viewBox')).toBe('0 0 ' + root.getAttribute('width') + ' ' + height);
  expect(root.querySelector('rect')!.getAttribute('height')).toBe(String(height));
  const plots = Array.from(root.children).filter((el) => el.localName === 'svg');
  return { root, height, plots };
}

function attr(el: Element, name: string) {
  return Number(el.getAttribute(name));
}

// 宽幅导出时通常有空间内置标签，强制留出负坐标区以验证外层排版。
function external(drawing: ChartDrawing, extraTop: number): ChartDrawing {
  return {
    ...drawing,
    annotate(...args) {
      const { markup } = drawing.annotate!(...args);
      return { markup: markup + '<text x="10" y="-10">外置</text>', extraTop };
    },
  };
}

it('窄屏收起的逐期方向不会因 SVG 变宽恢复，未传场景时仍按原方案导出', () => {
  const answer = resolvePresentation(dataset, { ...initial, format: 'chart' });
  const scene = densityScene(answer, 'adaptive', 180);
  const { root } = parse(presentationSvg(answer, '周报', false, [], scene));
  expect(root.querySelector('[data-chart-step]')).toBeNull();
  expect(root.querySelectorAll('[data-annotation-label]')).toHaveLength(2);
  const original = parse(presentationSvg(answer, '周报', false, []));
  expect(original.root.querySelectorAll('[data-chart-step]')).toHaveLength(11);
  expect(original.height).toBe(510);
});

it('转折局部图复用原值和实际选区交集，主图和局部图分别为外置标签留高', () => {
  const answer = resolvePresentation(dataset, { ...initial, format: 'chart', reading: 'turn' });
  const scene = densityScene(answer, 'adaptive', 320);
  const zoom = scene.zoom!;
  scene.drawing = external(scene.drawing, 56);
  zoom.drawing = external(zoom.drawing, 72);
  const { root, height, plots } = parse(presentationSvg(answer, '周报', true, ['W01', 'W02', 'W03', '过期'], scene));
  const [main, local] = plots;
  expect(plots).toHaveLength(2);
  expect(main.querySelectorAll('[data-annotation-label]')).toHaveLength(1);
  expect(main.querySelector('desc')!.textContent).toContain('已选 W01、W02、W03');
  expect(local.querySelector('desc')!.textContent).toContain('已选 W02、W03');
  expect(local.textContent).not.toContain('W01');
  expect(root.textContent).not.toContain('过期');
  expect(local.querySelector('[data-annotation-label="point"]')!.textContent).toContain('269 单');
  expect(local.querySelector('[data-annotation-label="context"]')!.textContent).toContain('188 单');
  expect(root.querySelector('desc')!.textContent).toContain(zoom.title);
  const title = Array.from(root.querySelectorAll('text')).find((el) => el.textContent === zoom.title)!;
  expect(main.getAttribute('viewBox')).toContain('0 -56 ');
  expect(local.getAttribute('viewBox')).toContain('0 -72 ');
  expect(attr(title, 'y')).toBeGreaterThan(attr(main, 'y') + attr(main, 'height'));
  expect(attr(local, 'y')).toBeGreaterThan(attr(title, 'y'));
  expect(height).toBe(attr(local, 'y') + attr(local, 'height') + 24);
});

it('双图随主图外置高度下移，末期增减柱与主图重点仍共用列中心', () => {
  const answer = resolvePresentation(dataset, { ...initial, format: 'pair' });
  const scene = densityScene(answer, 'expanded', 320);
  scene.drawing = external(scene.drawing, 64);
  const { plots, height } = parse(presentationSvg(answer, '周报', false, ['W12'], scene));
  const [main, bars] = plots;
  expect(plots).toHaveLength(2);
  expect(height).toBe(690 + 64);
  expect(attr(bars, 'y')).toBe(483 + 64);
  expect(main.querySelectorAll('[data-chart-step]')).toHaveLength(11);
  const point = main.querySelector('[data-annotation-anchor="point"]')!;
  const bar = bars.querySelector('[data-brief-index="10"] rect[rx]')!;
  expect(attr(main, 'x') + attr(point, 'cx')).toBeCloseTo(attr(bars, 'x') + attr(bar, 'x') + attr(bar, 'width') / 2);
});

it('读数忽略旧场景和选区', () => {
  const answer = resolvePresentation(dataset, { ...initial, format: 'number', mark: 'none' });
  const scene = densityScene(resolvePresentation(dataset, { ...initial, format: 'chart', reading: 'turn' }), 'expanded', 320);
  const svg = presentationSvg(answer, '周报', false, ['W01'], scene);
  expect(svg).toBe(presentationSvg(answer, '周报', false, []));
  expect(parse(svg).plots).toHaveLength(0);
});
