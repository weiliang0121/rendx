// @vitest-environment node
import { expect, it } from 'vitest';
import { ChartSvgLayer, svgDocument } from '../src/static/svg';

it('静态 SVG 隔离图形默认填充与裁剪定义，按填充和描边分别合成透明度', () => {
  const size = { width: 80, height: 60 };
  const layer = new ChartSvgLayer(size);
  const style = Object.freeze({ fill: 'red', stroke: 'blue', opacity: 0.5, fillOpacity: 0.25 });
  layer.clipPath({ id: 'box', path: 'M0 0 H60 V60 H0 Z' });
  layer.setAttributes(style);
  layer.rect(0, 0, 60, 60);
  layer.restore();
  layer.setAttributes({ stroke: 'blue' });
  layer.circle(40, 30, 20);
  const svg = svgDocument([layer], size);
  expect(svg).toContain('</defs><g fill="none">');
  expect(svg).toContain('fill-opacity="0.125"');
  expect(svg).toContain('stroke-opacity="0.5"');
  expect(svg).not.toContain(' opacity=');
  expect(svg).toContain('<circle cx="40" cy="30" r="20" stroke="blue"/>');
});
