import { cartesian, polar, polarRadiusRange } from '../coord';

import type { PlotRect } from '../types';
import type { ChartCoordSpec, ChartLayerSpec, ChartSpec } from './types';

function positive(value: number, path: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${path} must be positive and finite`);
}

function nonNegative(value: number, path: string) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${path} must be non-negative and finite`);
}

function polarOptions(coord: ChartCoordSpec | undefined, layers: readonly ChartLayerSpec[]): Extract<ChartCoordSpec, object> | undefined {
  const hasArc = layers.some((layer) => layer.type === 'arc');
  if (coord === undefined) coord = hasArc ? 'polar' : 'cartesian';
  if (coord === 'cartesian') {
    if (hasArc) throw new TypeError('coord must be polar for arc');
    return;
  }
  const options = coord === 'polar' ? { type: 'polar' as const } : coord;
  if (options?.type !== 'polar') throw new TypeError('coord must be cartesian or polar');
  const start = options.startAngle ?? 0;
  const end = options.endAngle ?? 2 * Math.PI;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start === end) throw new RangeError('coord.startAngle and coord.endAngle must be distinct finite angles');
  nonNegative(options.innerRadius ?? 0, 'coord.innerRadius');
  if (options.outerRadius !== undefined) positive(options.outerRadius, 'coord.outerRadius');
  return options;
}

export function compileLayout<T>({ plot, coord, facet }: ChartSpec<T>, layers: readonly ChartLayerSpec[]) {
  const { x = 0, y = 0, width, height } = plot ?? {};
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError('plot.x and plot.y must be finite');
  positive(width, 'plot.width');
  positive(height, 'plot.height');
  if (facet !== undefined) {
    if (!facet || typeof facet.field !== 'string' || !facet.field) throw new TypeError('facet.field must be a non-empty string');
    if (!Number.isSafeInteger(facet.columns) || facet.columns < 1) throw new RangeError('facet.columns must be a positive integer');
    if (facet.gap) {
      nonNegative(facet.gap.x, 'facet.gap.x');
      nonNegative(facet.gap.y, 'facet.gap.y');
    }
    nonNegative(facet.titleHeight ?? 0, 'facet.titleHeight');
  }
  const radial = polarOptions(coord, layers);
  const coordinate = (rect: PlotRect) => {
    if (!radial) return cartesian(rect);
    const [inner, outer] = polarRadiusRange({ ...radial, plot: rect });
    if (outer <= inner) throw new RangeError('coord.outerRadius must exceed coord.innerRadius in each plot');
    return polar({ ...radial, plot: rect });
  };
  return { radial, coord: coordinate({ x, y, width, height }), facet: facet && radial ? { ...facet, coord: coordinate } : facet };
}
