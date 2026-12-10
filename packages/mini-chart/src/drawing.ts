import { Path } from '@weiliang0121/rendx-path';
import { createBoxY } from '@weiliang0121/rendx-shape';

import type { SvgRenderer } from '@weiliang0121/rendx-svg';

import type { AreaSpec, BarSpec, BoxSpec, LineSpec, MiniChartSize, MiniChartSpec, ProgressSpec, QrSpec, SegmentsSpec } from './types';

type Paint = (renderer: SvgRenderer, size: MiniChartSize) => void;

const TRACK = '#e5e7eb';
const SEGMENT_FILLS = ['#477f73', '#577ba4', '#9b7651', '#7b6a9b'];

function nonnegative(value: number, name: string) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name} must be finite and nonnegative.`);
  return value;
}

function bar(renderer: SvgRenderer, x: number, width: number, height: number, radius: number, fill: string) {
  if (width <= 0) return;
  const r = Math.min(radius, width / 2, height / 2);
  renderer.setAttributes({ fill, rx: r, ry: r });
  renderer.rect(x, 0, width, height);
}

function progress({ value, max = 1, fill = 'currentColor', track = TRACK, radius }: ProgressSpec): Paint {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) throw new RangeError('Progress requires a finite value and a positive finite max.');
  if (radius !== undefined) nonnegative(radius, 'radius');
  const fraction = Math.max(0, Math.min(1, value / max));

  return (renderer, { width, height }) => {
    const corner = radius ?? height / 2;
    bar(renderer, 0, width, height, corner, track);
    bar(renderer, 0, width * fraction, height, corner, fill);
  };
}

function segments({ segments, gap = 2, radius = 2, track = TRACK }: SegmentsSpec): Paint {
  nonnegative(gap, 'gap');
  nonnegative(radius, 'radius');
  const entries = segments.map(({ value, fill }, i) => ({ value: nonnegative(value, 'segment value'), fill: fill ?? SEGMENT_FILLS[i % SEGMENT_FILLS.length] })).filter((entry) => entry.value > 0);
  const peak = entries.reduce((max, entry) => Math.max(max, entry.value), 0);
  const weights = entries.map((entry) => entry.value / peak);
  const total = weights.reduce((sum, weight) => sum + weight, 0);

  return (renderer, { width, height }) => {
    bar(renderer, 0, width, height, radius, track);
    const count = entries.length;
    if (count === 0) return;
    const spacing = count === 1 ? 0 : Math.min(gap, width / (2 * count));
    const available = width - (count - 1) * spacing;
    let offset = 0;
    for (let i = 0; i < count; i++) {
      const start = (offset / total) * available + i * spacing;
      offset += weights[i];
      const end = i === count - 1 ? width : (offset / total) * available + i * spacing;
      bar(renderer, start, end - start, height, radius, entries[i].fill);
    }
  };
}

function lerpFraction(value: number, low: number, high: number) {
  if (low === high) return 0.5;
  const span = high - low;
  return Number.isFinite(span) ? (value - low) / span : (value / 2 - low / 2) / (high / 2 - low / 2);
}

function prepareSamples({ values, domain }: LineSpec | AreaSpec | BarSpec, baseline?: number) {
  if (baseline !== undefined && !Number.isFinite(baseline)) throw new RangeError('Series baseline must be finite.');
  if (domain && (!Number.isFinite(domain[0]) || !Number.isFinite(domain[1]) || domain[0] >= domain[1])) {
    throw new RangeError('Series domain must contain two finite, increasing values.');
  }

  // Keep sample indices through gaps and snapshot the input for subsequent resizes.
  const samples: { index: number; value: number }[] = [];
  let low = baseline ?? Infinity;
  let high = baseline ?? -Infinity;
  for (let index = 0; index < values.length; index++) {
    const value = values[index];
    if (value == null || !Number.isFinite(value)) continue;
    samples.push({ index, value });
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  [low, high] = domain ?? [low, high];
  const fraction = (value: number) => lerpFraction(Math.max(low, Math.min(high, value)), low, high);

  return { samples, count: values.length, fraction };
}

function trend(spec: LineSpec | AreaSpec): Paint {
  const { stroke = 'currentColor', strokeWidth = 1.5 } = spec;
  const area = spec.type === 'area' ? spec : undefined;
  const baseline = area ? (area.baseline ?? 0) : undefined;
  const opacity = area?.fillOpacity ?? 0.22;
  nonnegative(strokeWidth, 'strokeWidth');
  if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) throw new RangeError('Area fillOpacity must be between 0 and 1.');
  const { samples, count, fraction } = prepareSamples(spec, baseline);

  return (renderer, { width, height }) => {
    if (samples.length === 0) return;
    const line = Math.min(strokeWidth, width, height);
    const inset = line / 2;
    const projectY = (value: number) => inset + (height - line) * (1 - fraction(value));
    const base = baseline === undefined ? 0 : projectY(baseline);
    const outline = new Path();
    const fill = new Path();
    let lastIndex = -2;
    let startX = 0;
    let lastX = 0;
    const closeArea = () => {
      if (area && lastX > startX) fill.L(lastX, base).H(startX).Z();
    };

    for (const { index, value } of samples) {
      const x = count === 1 ? width / 2 : inset + (width - line) * (index / (count - 1));
      const y = projectY(value);
      if (index === lastIndex + 1) {
        if (line > 0) outline.L(x, y);
        if (area) fill.L(x, y);
      } else {
        closeArea();
        // A zero-length segment with round caps paints isolated samples as dots.
        if (line > 0) outline.M(x, y).l(0, 0);
        if (area) fill.M(x, y);
        startX = x;
      }
      lastIndex = index;
      lastX = x;
    }
    closeArea();

    if (area) {
      renderer.setAttributes({ fill: area.fill ?? stroke, fillOpacity: opacity });
      renderer.path(fill.toString());
    }
    if (line > 0) {
      renderer.setAttributes({ fill: 'none', stroke, strokeWidth: line, strokeLinecap: 'round', strokeLinejoin: 'round' });
      renderer.path(outline.toString());
    }
  };
}

function columns(spec: BarSpec): Paint {
  const { baseline = 0, gap = 2, fill = 'currentColor', negativeFill = fill } = spec;
  nonnegative(gap, 'gap');
  const { samples, count, fraction } = prepareSamples(spec, baseline);
  const base = fraction(baseline);

  return (renderer, { width, height }) => {
    if (samples.length === 0) return;
    const slot = width / count;
    const space = count === 1 ? 0 : Math.min(gap, slot / 2);
    const barWidth = slot - space;
    const above = new Path();
    const below = negativeFill === fill ? above : new Path();
    const baseY = (1 - base) * height;

    for (const { index, value } of samples) {
      const valueY = (1 - fraction(value)) * height;
      if (valueY === baseY) continue;
      const x = index * slot + space / 2;
      const path = value < baseline ? below : above;
      path.M(x, baseY).h(barWidth).V(valueY).H(x).Z();
    }

    if (above.toString()) {
      renderer.setAttributes({ fill });
      renderer.path(above.toString());
    }
    if (below !== above && below.toString()) {
      renderer.setAttributes({ fill: negativeFill });
      renderer.path(below.toString());
    }
  };
}

function box({ summary, domain, fill = '#cbd5e1', stroke = 'currentColor', strokeWidth = 1 }: BoxSpec): Paint {
  const { min, q1, q2, q3, max } = summary;
  const five = [min, q1, q2, q3, max];
  if (!five.every((value, i) => Number.isFinite(value) && (i === 0 || value >= five[i - 1]))) {
    throw new RangeError('Box requires finite ordered values: min, q1, q2, q3, max.');
  }
  nonnegative(strokeWidth, 'strokeWidth');

  let low = min;
  let high = max;
  const outliers = [...(summary.outliers ?? [])];
  for (const value of outliers) {
    if (!Number.isFinite(value)) throw new RangeError('Box outliers must be finite.');
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  if (domain) {
    [low, high] = domain;
    if (!Number.isFinite(low) || !Number.isFinite(high) || low > min || high < max) {
      throw new RangeError('Box domain must contain the five summary values.');
    }
  }
  const path = new Path();

  return (renderer, { width, height }) => {
    const line = Math.min(strokeWidth, width, height);
    const marker = Math.min(1.3, width / 8, height / 8);
    const inset = Math.min(width / 2, line / 2 + (outliers.length ? marker : 0) + 1);
    const project = (value: number) => inset + (width - 2 * inset) * lerpFraction(value, low, high);
    const left = project(q1);
    const right = project(q3);
    const boxHeight = Math.min(height * 0.56, height - line);
    createBoxY(path, {
      cy: height / 2,
      minX: project(min),
      maxX: project(max),
      q1X: left,
      q2X: project(q2),
      q3X: right,
      x: left,
      y: (height - boxHeight) / 2,
      width: right - left,
      height: boxHeight,
    });
    for (const value of outliers) {
      if (value < low || value > high) continue;
      path
        .M(project(value) - marker, height / 2 - marker)
        .h(marker * 2)
        .v(marker * 2)
        .h(-marker * 2)
        .Z();
    }
    renderer.setAttributes({ fill, stroke, strokeWidth: line, strokeLinejoin: 'round' });
    renderer.path(path.toString());
  };
}

function qr({ modules, quietZone = 4, fill = '#000', background = '#fff' }: QrSpec): Paint {
  if (!Number.isSafeInteger(quietZone) || quietZone < 0) throw new RangeError('QR quietZone must be a nonnegative integer.');
  const count = modules.length;
  if (count === 0) throw new RangeError('QR modules must be a nonempty square matrix.');

  // Build horizontal runs in module coordinates once. A resize only changes the SVG transform.
  const path = new Path();
  for (let y = 0; y < count; y++) {
    const row = modules[y];
    if (row?.length !== count) throw new RangeError('QR modules must be a nonempty square matrix.');
    let start = -1;
    for (let x = 0; x < count; x++) {
      const value = row[x];
      if (value === true || value === 1) {
        if (start === -1) start = x;
      } else if (value === false || value === 0) {
        if (start !== -1) {
          path
            .M(start, y)
            .h(x - start)
            .v(1)
            .h(start - x)
            .Z();
          start = -1;
        }
      } else {
        throw new RangeError('QR module values must be booleans or 0 and 1.');
      }
    }
    if (start !== -1)
      path
        .M(start, y)
        .h(count - start)
        .v(1)
        .h(start - count)
        .Z();
  }
  const data = path.toString();

  return (renderer, { width, height }) => {
    const side = Math.min(width, height);
    const scale = side / (count + 2 * quietZone);
    const x = (width - side) / 2 + quietZone * scale;
    const y = (height - side) / 2 + quietZone * scale;
    renderer.setAttributes({ fill: background });
    renderer.rect(0, 0, width, height);
    if (!data) return;
    renderer.setAttributes({ fill, transform: `translate(${x} ${y}) scale(${scale})`, shapeRendering: 'crispEdges' });
    renderer.path(data);
  };
}

export function prepare(spec: MiniChartSpec): Paint {
  switch (spec.type) {
    case 'progress':
      return progress(spec);
    case 'segments':
      return segments(spec);
    case 'box':
      return box(spec);
    case 'qr':
      return qr(spec);
    case 'line':
    case 'area':
      return trend(spec);
    case 'bar':
      return columns(spec);
    default:
      throw new TypeError('Unknown mini-chart type.');
  }
}
