import { NUMBER_TICK_FIELDS } from '../guide/format';
import { TIME_TICK_PATTERNS } from '../guide/time';
import { CHART_ID_PATTERN } from '../internal/id';

import type { ChartScaleSpec } from './scale';
import type { ChartMarkSpec, ChartSpec } from './types';

type Fields = Record<string, Schema>;

/** 只描述本文件用到的结构。运行时读取同一份约束，跨字段规则仍由声明编译器处理。 */
export interface Schema {
  type?: string;
  description?: string;
  $ref?: string;
  properties?: Fields;
  required?: string[];
  propertyNames?: Schema;
  additionalProperties?: false | Schema;
  items?: Schema;
  minItems?: number;
  maxItems?: number;
  enum?: string[];
  anyOf?: Schema[];
  pattern?: string;
  minimum?: number;
  exclusiveMinimum?: number;
  maximum?: number;
}

export const object = (properties: Fields, ...required: string[]) => ({ type: 'object' as const, properties, required, additionalProperties: false as const });
const array = (items: Schema, minItems = 0): Schema => ({ type: 'array', items, minItems });
export const choice = (...values: string[]): Schema => ({ type: 'string', enum: values });
const anyOf = (...branches: Schema[]): Schema => ({ anyOf: branches });
export const tagged = (type: string, fields: Fields, ...required: string[]) => object({ type: choice(type), ...fields }, 'type', ...required);
export const flag: Schema = { type: 'boolean' };
export const numeric: Schema = { type: 'number' };
export const positive: Schema = { type: 'number', exclusiveMinimum: 0 };
export const count: Schema = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
export const budget: Schema = { ...count, minimum: 0 };
const reserved = ['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'toLocaleString', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__'];
export const propertyName = { type: 'string', pattern: `^(?!(?:${reserved.join('|')})$)` };

// 解析器也使用这些规则，不允许调用方修改公开 Schema 时改变后续校验。
export function freeze<T extends object>(schema: T): Readonly<T> {
  for (const value of Object.values(schema)) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) freeze(value);
  }
  return Object.freeze(schema);
}

// 构造时只写入局部定义表。让打包工具可以在单独导入 mark 等能力时移除整套校验规则。
function createSpecSchema() {
  const definitions: Fields = {};
  function define(key: string, schema: Schema): Schema {
    definitions[key] = schema;
    return { $ref: `#/$defs/${key}` };
  }

  const text: Schema = { type: 'string' };
  const size: Schema = { type: 'number', minimum: 0 };
  const ratio: Schema = { ...size, maximum: 1 };
  // 与 guide 按 interval 展开刻度时的上限一致，避免意外生成巨大的刻度数组。
  const tickCount: Schema = { ...count, maximum: 10_000 };
  const pair: Schema = { ...array(numeric, 2), maxItems: 2 };
  const keys = array(anyOf(text, numeric));
  const axis = choice('x', 'y');
  const color = define('color', { type: 'string', pattern: '^(?:#[a-fA-F0-9]{3,4}|#[a-fA-F0-9]{6}(?:[a-fA-F0-9]{2})?|[a-zA-Z]+|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\\([a-zA-Z0-9.,%+ /-]+\\))$' });
  const palette = array(color, 1);
  const nonBlank: Schema = { type: 'string', pattern: '\\S' };
  const name = define('name', { type: 'string', pattern: propertyName.pattern + '\\s*\\S' });

  const ordinal = { domain: keys, range: pair, align: ratio, round: flag };
  const continuous = { domain: pair, range: pair, clamp: flag, nice: anyOf(flag, tickCount) };
  const scaleFields = {
    band: { ...ordinal, paddingInner: ratio, paddingOuter: size },
    point: { ...ordinal, padding: size },
    linear: continuous,
    sqrt: continuous,
    time: continuous,
    log: { ...continuous, base: { type: 'number', exclusiveMinimum: 1, maximum: tickCount.maximum } },
    pow: { ...continuous, exponent: positive },
    identity: {},
  } satisfies Record<Extract<ChartScaleSpec, string>, Fields>;

  const scale = anyOf(choice(...Object.keys(scaleFields)), ...Object.entries(scaleFields).map(([type, fields]) => tagged(type, fields)));
  const channel = anyOf(name, object({ field: name, scale, baseline: numeric }, 'field'));
  const channels = define('channels', {
    type: 'object',
    description: 'Map channel names to data fields or objects with field, scale and baseline. Each mark needs x and y after inheritance, except fixed-radius arcs which only need x.',
    propertyNames: name,
    additionalProperties: channel,
  });

  const stroke = { stroke: color, strokeWidth: size };
  const paint = { ...stroke, fill: color };
  const band = { valueAxis: axis, width: size };
  const curve = choice('linear', 'natural', 'basis', 'bump-x', 'bump-y', 'monotone-x', 'monotone-y', 'step', 'step-before', 'step-after', 'cardinal', 'catmull-rom');
  const markOptions = {
    bar: { ...band, ...paint, baselineChannel: name, grouped: flag },
    heatmap: { palette, gap: size },
    line: { ...paint, curve, closed: flag, sampling: choice('minmax') },
    area: { ...paint, curve, baselineChannel: name, sampling: choice('minmax') },
    point: { ...paint, r: size, sizeChannel: name },
    arc: { ...paint, radius: choice('range', 'value'), innerRadius: size, outerRadius: positive, padAngle: size, gap: size, palette, cornerRadius: size },
    box: { ...band, ...paint, cap: size, outlierRadius: size, channels: object({ min: name, q1: name, q2: name, q3: name, max: name, outliers: name }) },
    errorbar: { ...band, ...stroke, channels: object({ lo: name, hi: name, center: name }) },
    violin: { ...band, ...paint, maxDensity: positive, normalize: choice('shared', 'own'), channels: object({ points: name, maxDensity: name }) },
  } satisfies Record<ChartMarkSpec['type'], Fields>;

  const optionsByType = Object.entries(markOptions).map(([type, options]) => ({ type, options: define(type + 'Options', object(options)) }));
  const marks = (extra: Fields) => optionsByType.map(({ type, options }) => tagged(type, { ...extra, options }));
  const tickFormat = define('tickFormat', anyOf({ ...choice(...Object.keys(TIME_TICK_PATTERNS)), description: 'UTC tick label format for time scales.' }, { ...tagged('number', NUMBER_TICK_FIELDS), description: 'Numeric scale labels. Precision counts decimal places. Percent multiplies by 100 and adds %.' }));
  const tick = object({ count: tickCount, interval: positive, maxLabels: count, minGap: size, values: keys, format: tickFormat });
  const axisLine = object({ color, strokeWidth: size, hidden: flag });
  const font = { fontSize: positive, fill: color, fontFamily: nonBlank };
  const guideAxis = { id: name, axis, child: name, tick };
  const label = object({ ...font, rotate: numeric, anchor: choice('start', 'middle', 'end'), baseline: nonBlank, offset: numeric, hidden: flag });
  const title = object({ ...font, text, offset: numeric }, 'text');
  const legendItem = object({ label: text, color, shape: choice('rect', 'circle', 'line') }, 'label');
  const guide = anyOf(tagged('axis', { ...guideAxis, side: choice('bottom', 'top', 'left', 'right'), offset: numeric, size, tickLength: size, label, line: axisLine, tickLine: axisLine, title }), tagged('grid', { ...guideAxis, ...stroke, dash: array(size), hidden: flag }), tagged('legend', { ...font, id: name, x: numeric, y: numeric, items: array(legendItem), columns: count, itemWidth: positive, itemHeight: positive, swatchWidth: size, swatchHeight: size, swatchGap: size, title: object({ text, fontSize: positive, fill: color }, 'text') }, 'items', 'x', 'y'));
  const themeBase = choice('light', 'dark');
  const step = { duration: size, easing: name };

  const properties = {
    id: { type: 'string', pattern: CHART_ID_PATTERN.source },
    theme: anyOf(themeBase, object({ base: themeBase, background: color, foreground: color, muted: color, grid: color, axis: color, palette, colorDomain: keys, fontFamily: nonBlank })),
    data: { ...array({ type: 'object', propertyNames: propertyName }), description: 'JSON rows. Use null for missing values, Unix milliseconds for timestamps and scalar values for series and facet fields.' },
    key: { ...name, description: 'Field containing a unique string or number in each row. Defaults to the row index.' },
    plot: { ...object({ x: numeric, y: numeric, width: positive, height: positive }, 'width', 'height'), description: 'Plot rectangle in pixels, excluding axes.' },
    coord: anyOf(choice('cartesian', 'polar'), tagged('polar', { startAngle: numeric, endAngle: numeric, innerRadius: size, outerRadius: positive })),
    channels,
    mark: { ...anyOf(choice(...Object.keys(markOptions)), ...marks({})), description: 'Single mark, default bar. Use children instead for layered charts.' },
    children: array(anyOf(...marks({ id: name, channels, clip: flag, series: name })), 1),
    series: { ...name, description: 'Channel name for grouping lines or areas. Defaults to series.' },
    guides: array(guide),
    facet: object({ field: name, columns: count, gap: object({ x: size, y: size }, 'x', 'y'), titleHeight: size, titleStyle: object({ fill: color, fontFamily: nonBlank }), scales: choice('shared', 'free'), guides: choice('each', 'edge') }, 'field', 'columns'),
    tooltip: object({ ...font, width: positive, lineHeight: positive, padding: size, offset: pair, stroke: color, color, hit: object({ axis, radius: size, by: name, panel: text }), crosshair: object({ stroke: color }) }, 'width', 'lineHeight'),
    accessibility: object({ label: nonBlank, description: text, keyboard: flag }, 'label'),
    brush: object({ axes: choice('x', 'y', 'xy'), fill: color, stroke: color, threshold: size }),
    window: anyOf({ type: 'null' }, object({ overscan: budget, pad: budget })),
    performance: object({ maxParked: budget }),
    transition: object({ enter: object({ ...step, from: ratio, to: ratio }, 'duration'), exit: object({ ...step, from: ratio, to: ratio }, 'duration'), update: object(step, 'duration'), stagger: size, reflow: choice('freeze', 'follow'), exitOnReflow: choice('fade', 'remove') }),
    clip: flag,
    warnings: flag,
  } satisfies Record<keyof ChartSpec, Schema>;

  return freeze({
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Rendx ChartSpec',
    ...object(properties, 'data', 'plot', 'channels'),
    not: { properties: { mark: {}, children: {} }, required: ['mark', 'children'] },
    $defs: definitions,
  });
}

/** 工具可直接序列化的结构约束。字段引用、通道继承和标度兼容性请用 parseChartSpec 确认。 */
export const chartSpecSchema = /* @__PURE__ */ createSpecSchema();
