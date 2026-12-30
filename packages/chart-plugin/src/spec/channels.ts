import { bandAxis, needsBaseline } from './marks';
import { autoX, compileScale } from './scale';

import type { ChannelSpec } from '../types';
import type { ChartScaleSpec } from './scale';
import type { ChartChannelSpec, ChartCoordSpec, ChartLayerSpec } from './types';

type Polar = Extract<ChartCoordSpec, object>;

function compileChannel<T>(name: string, value: ChartChannelSpec, path: string, marks: readonly ChartLayerSpec[], polar?: Polar): ChannelSpec<T> {
  const { field, scale, baseline } = typeof value === 'string' ? { field: value } : (value ?? {});
  if (typeof field !== 'string' || !field.length) throw new TypeError(`${path}.field must be a non-empty string`);
  if (baseline !== undefined && !Number.isFinite(baseline)) throw new RangeError(`${path}.baseline must be finite`);
  if (name !== 'x' && name !== 'y' && scale === undefined) return { field, baseline, scale: undefined, domain: undefined, type: undefined };

  const band = marks.some((mark) => bandAxis(mark) === name);
  const fromBase = marks.some((mark) => needsBaseline(mark, name));
  let selected: ChartScaleSpec | undefined = scale;
  if (selected === undefined) {
    if (band) selected = { type: 'band', paddingInner: 0.2 };
    else if (name === 'x' && !fromBase && baseline === undefined) return { field, scale: autoX(polar), type: undefined, baseline: undefined, domain: undefined };
    else selected = 'linear';
  }
  const kind = typeof selected === 'string' ? selected : selected?.type;
  if (band && kind !== 'band') throw new TypeError(`${path}.scale must be band for the category axis`);
  const result = compileScale(selected, name, `${path}.scale`, polar);
  if (result.type === 'ordinal' && (fromBase || baseline !== undefined)) throw new TypeError(`${path}.scale must be continuous for a baseline`);
  if (kind === 'log' && (baseline === 0 || (fromBase && baseline === undefined))) throw new RangeError(`${path}.baseline must be non-zero for log`);
  // 显式清除未声明的域和基线，防止子层的独立标度意外继承图级固定域。
  return { field, ...result, domain: result.domain, baseline: baseline ?? (fromBase ? 0 : undefined) };
}

export function compileChannels<T>(channels: Readonly<Record<string, ChartChannelSpec>>, layers: readonly ChartLayerSpec[], polar?: Polar, layerIndex?: number): Record<string, ChannelSpec<T>> {
  const path = layerIndex === undefined ? 'channels' : `children[${layerIndex}].channels`;
  if (!channels || typeof channels !== 'object' || Array.isArray(channels)) throw new TypeError(`${path} must be an object`);
  const entries = Object.entries(channels).map(([name, value]) => {
    const owners = layerIndex === undefined ? layers.filter((layer) => layer.channels?.[name] === undefined) : [layers[layerIndex]];
    return [name, compileChannel<T>(name, value, `${path}.${name}`, owners, polar)];
  });
  return Object.fromEntries(entries);
}
