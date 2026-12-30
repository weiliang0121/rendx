import { domainKeys, domainRange } from '../channel';
import { polarRadiusRange } from '../coord';
import { bandScale, identityScale, linearScale, logScale, pointScale, powScale, sqrtScale, timeScale } from '../scale';

import type { PolarCoordOptions, PolarRadiusOptions } from '../coord';
import type { BandScaleOptions, LinearScaleOptions, LogScaleOptions, PointScaleOptions, PowScaleOptions, TimeScaleOptions } from '../scale';
import type { ChannelDomain, PlotRect, Scale, ScaleFactory } from '../types';

type Continuous<K, Options = LinearScaleOptions> = { readonly type: K; readonly nice?: boolean | number } & Readonly<Partial<Options>>;
type ScaleOptions = ({ readonly type: 'band' } & Readonly<Partial<BandScaleOptions>>) | ({ readonly type: 'point' } & Readonly<Partial<PointScaleOptions>>) | Continuous<'linear'> | Continuous<'sqrt'> | Continuous<'time', TimeScaleOptions> | Continuous<'log', LogScaleOptions> | Continuous<'pow', PowScaleOptions> | { readonly type: 'identity' };

/** 字符串等价于仅指定 type。连续标度的 nice 可传 true 或目标刻度数。 */
export type ChartScaleSpec = ScaleOptions['type'] | ScaleOptions;

type Polar = Omit<PolarCoordOptions & PolarRadiusOptions, 'plot'>;
type Interval = readonly [number, number];
type MappedScale = Exclude<ScaleOptions, { type: 'identity' }>;

const CONTINUOUS = ['domain', 'range', 'clamp', 'nice'];
const NUMERIC = { linear: linearScale, log: logScale, pow: powScale, sqrt: sqrtScale };
const OPTIONS: Record<ScaleOptions['type'], readonly string[]> = {
  band: ['domain', 'range', 'paddingInner', 'paddingOuter', 'align', 'round'],
  point: ['domain', 'range', 'padding', 'align', 'round'],
  linear: CONTINUOUS,
  sqrt: CONTINUOUS,
  time: CONTINUOUS,
  log: [...CONTINUOUS, 'base'],
  pow: [...CONTINUOUS, 'exponent'],
  identity: [],
};

function validateOptions(options: ScaleOptions, path: string) {
  if (!options || typeof options.type !== 'string' || !Object.prototype.hasOwnProperty.call(OPTIONS, options.type)) {
    throw new TypeError(`${path}.type is not a built-in scale`);
  }
  for (const [key, value] of Object.entries(options)) {
    if (key === 'type') continue;
    const name = `${path}.${key}`;
    if (!OPTIONS[options.type].includes(key)) throw new TypeError(`${name} is not supported by ${options.type}`);
    if (value === undefined || key === 'domain' || key === 'range') continue;
    if (key === 'round' || key === 'clamp') {
      if (typeof value !== 'boolean') throw new TypeError(`${name} must be a boolean`);
    } else if (key === 'nice') {
      if (typeof value !== 'boolean' && !(Number.isSafeInteger(value) && value > 0)) throw new RangeError(`${name} must be a boolean or positive integer`);
    } else {
      if (!Number.isFinite(value)) throw new TypeError(`${name} must be finite`);
      if (key === 'base' && value <= 1) throw new RangeError(`${name} must be greater than 1`);
      if (key === 'exponent' && value <= 0) throw new RangeError(`${name} must be positive`);
      if ((key === 'align' || key === 'paddingInner') && value > 1) throw new RangeError(`${name} must not exceed 1`);
      if (value < 0) throw new RangeError(`${name} must be non-negative`);
    }
  }
}

function validateLogDomain([a, b]: Interval, path: string) {
  if (a === 0 || b === 0 || Math.sign(a) !== Math.sign(b)) throw new RangeError(`${path}.domain must be strictly positive or strictly negative`);
}

function explicitDomain(options: MappedScale, path: string): ChannelDomain | undefined {
  if (options.domain === undefined) return;
  if (!Array.isArray(options.domain)) throw new TypeError(`${path}.domain must be an array`);
  if (options.type === 'band' || options.type === 'point') {
    for (const key of options.domain) {
      if (typeof key !== 'string' && !Number.isFinite(key)) throw new TypeError(`${path}.domain must contain strings or finite numbers`);
    }
    if (new Set(options.domain).size !== options.domain.length) throw new RangeError(`${path}.domain must contain unique keys`);
    return { type: 'ordinal', keys: options.domain };
  }
  if (options.domain.length !== 2) throw new RangeError(`${path}.domain must contain two endpoints`);
  for (const value of options.domain) {
    if (options.type === 'time') {
      if (!(value instanceof Date || Number.isFinite(value)) || !Number.isFinite(new Date(value).getTime())) throw new TypeError(`${path}.domain contains an invalid date`);
    } else if (!Number.isFinite(value)) throw new TypeError(`${path}.domain must contain finite numbers`);
  }
  if (options.type === 'log') validateLogDomain(options.domain, path);
  const [a, b] = options.domain.map(Number);
  return { type: 'continuous', min: Math.min(a, b), max: Math.max(a, b), count: 0 };
}

function positionRange(channel: string, ordinal: boolean, plot: PlotRect, polar?: Polar): Interval {
  if (polar) {
    if (channel === 'x') return [polar.startAngle ?? 0, polar.endAngle ?? Math.PI * 2];
    return polarRadiusRange({ ...polar, plot });
  }
  if (channel === 'x') return [0, plot.width];
  return ordinal ? [0, plot.height] : [plot.height, 0];
}

// 每次聚合后再选择标度，换数据时允许从类别切换到数值。半步留白使整圈的首尾类别错开。
export function autoX(polar?: Polar): ScaleFactory {
  return (domain, plot) => {
    const range = positionRange('x', domain.type === 'ordinal', plot, polar);
    return domain.type === 'ordinal' ? pointScale({ domain: domain.keys, range, padding: 0.5 }) : linearScale({ domain: [domain.min, domain.max], range });
  };
}

/** 显式域覆盖数据域，隐式 range 始终按当前分面的 plot 求值。 */
export function compileScale(spec: ChartScaleSpec, channel: string, path: string, polar?: Polar): { type: 'ordinal' | 'continuous'; scale: Scale | ScaleFactory; domain?: ChannelDomain } {
  const options: ScaleOptions = typeof spec === 'string' ? { type: spec } : spec;
  validateOptions(options, path);
  if (options.type === 'identity') return { type: 'continuous', scale: identityScale() };
  const domain = explicitDomain(options, path);
  const { range } = options;
  if (range !== undefined) {
    if (!Array.isArray(range) || range.length !== 2 || !Number.isFinite(range[0]) || !Number.isFinite(range[1])) throw new TypeError(`${path}.range must contain two finite numbers`);
  } else if (channel !== 'x' && channel !== 'y') {
    throw new TypeError(`${path}.range is required for ${channel}`);
  }

  const ordinal = options.type === 'band' || options.type === 'point';
  const build = (range: Interval, data?: ChannelDomain): Scale => {
    if (options.type === 'band') return bandScale({ ...options, domain: options.domain ?? domainKeys(data), range });
    if (options.type === 'point') return pointScale({ ...options, domain: options.domain ?? domainKeys(data), range });
    if (options.type === 'log' && !options.domain) validateLogDomain(domainRange(data), path);
    const scale = options.type === 'time' ? timeScale({ ...options, domain: options.domain ?? domainRange(data), range }) : NUMERIC[options.type]({ ...options, domain: options.domain ?? domainRange(data), range });
    if (options.nice && scale.nice) return scale.nice(options.nice === true ? undefined : options.nice);
    return scale;
  };
  const type = ordinal ? 'ordinal' : 'continuous';
  if (domain && range) return { type, scale: build(range) };
  const scale: ScaleFactory = (data, plot) => build(range ?? positionRange(channel, ordinal, plot, polar), data);
  return domain ? { type, scale, domain } : { type, scale };
}
