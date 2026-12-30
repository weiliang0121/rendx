import { toNumber } from '../channel';
import { FacetLayout } from '../internal/facets';
import { ChartRows } from '../internal/rows';

import { compileChartSpec } from './index';
import { markLayers } from './marks';
import { chartSpecSchema, propertyName } from './schema';

import type { ChartPluginOptions } from '../options';
import type { Schema } from './schema';
import type { ChartLayerSpec, ChartSpec } from './types';

export { chartSpecSchema };

export type ParseResult<T> = { success: true; data: T } | { success: false; error: { path: string; message: string } };

export type ChartSpecParseResult = ParseResult<ChartSpec>;

class InputError extends TypeError {
  constructor(
    readonly path: string,
    reason: string,
  ) {
    super(`${path} ${reason}`);
  }
}

export function fail(path: string, reason: string): never {
  throw new InputError(path || '$', reason);
}

const has = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
const at = (path: string, key: string) => (path ? `${path}.${key}` : key);
const allowedKey = new RegExp(propertyName.pattern);
const resolve = (schema: Schema) => (schema.$ref ? chartSpecSchema.$defs[schema.$ref.slice('#/$defs/'.length)] : schema);

// 分支只按 JSON 类型和对象的 type 区分。确定分支后直接报告该分支内的具体错误。
function select(rule: Schema, value: unknown, kind: string, path: string): Schema {
  const schema = resolve(rule);
  if (!schema.anyOf) return schema;
  const options = schema.anyOf.map(resolve);
  const matches = options.filter((option) => option.type === kind || (kind === 'number' && option.type === 'integer'));
  if (!matches.length) fail(path, `must be one of ${[...new Set(options.map((s) => s.type))].join(', ')}`);
  if (matches.length === 1) return matches[0];
  const tag = Object.getOwnPropertyDescriptor(value, 'type')?.value;
  const match = matches.find((option) => option.properties?.type.enum?.includes(tag));
  if (!match) fail(at(path, 'type'), `must be one of ${matches.map((s) => s.properties?.type.enum?.[0]).join(', ')}`);
  return match;
}

function checkString(value: string, schema: Schema, path: string) {
  if (schema.enum && !schema.enum.includes(value)) fail(path, `must be one of ${schema.enum.join(', ')}`);
  if (schema.pattern && !new RegExp(schema.pattern).test(value)) fail(path, 'has an invalid string value');
}

/** 同步校验与复制，避免读取 getter、调用 toJSON 或把原对象上的回调留给后续渲染。 */
function read(value: unknown, rule: Schema | undefined, path: string, ancestors: Set<object>): unknown {
  const kind = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  const schema = rule && select(rule, value, kind, path);
  if (schema?.type === 'integer') {
    if (!Number.isSafeInteger(value)) fail(path, 'must be a safe integer');
  } else if (schema && schema.type !== kind) fail(path, `must be of type ${schema.type}`);

  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    if (schema) checkString(value, schema, path);
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(path, 'must be finite');
    if (schema?.minimum !== undefined && value < schema.minimum) fail(path, `must be at least ${schema.minimum}`);
    if (schema?.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) fail(path, `must be greater than ${schema.exclusiveMinimum}`);
    if (schema?.maximum !== undefined && value > schema.maximum) fail(path, `must not exceed ${schema.maximum}`);
    return value;
  }

  if (typeof value !== 'object') fail(path, 'must be a JSON value');
  if (ancestors.has(value)) fail(path, 'must not contain a cycle');
  ancestors.add(value);
  const proto = Object.getPrototypeOf(value);
  const array = Array.isArray(value);
  if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) fail(path, 'must be a plain JSON array or object');
  if (array) {
    if (schema?.minItems !== undefined && value.length < schema.minItems) fail(path, `must contain at least ${schema.minItems} items`);
    if (schema?.maxItems !== undefined && value.length > schema.maxItems) fail(path, `must contain at most ${schema.maxItems} items`);
  } else {
    for (const key of schema?.required ?? []) if (!has(value, key)) fail(at(path, key), 'is required');
  }

  const copy: unknown[] | Record<string, unknown> = array ? [] : {};
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') fail(path, 'must not contain symbol keys');
    if (array && key === 'length') continue;
    const field = array ? `${path}[${key}]` : at(path, key);
    if (!allowedKey.test(key)) fail(field, 'is a reserved property name');
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable || !('value' in descriptor)) fail(field, 'must be an enumerable data property');
    if (Array.isArray(copy)) {
      if (String(copy.length) !== key) fail(field, 'must be a consecutive array index');
      copy.push(read(descriptor.value, schema?.items, field, ancestors));
    } else {
      if (schema?.propertyNames && schema.propertyNames !== propertyName) checkString(key, resolve(schema.propertyNames), field);
      const next = schema?.properties?.[key] ?? schema?.additionalProperties;
      if (next === false) fail(field, 'is not a supported property');
      copy[key] = read(descriptor.value, next, field, ancestors);
    }
  }
  if (array && copy.length !== value.length) fail(path, 'must not be a sparse array');
  ancestors.delete(value);
  return copy;
}

// 只有不消费原始轴值的图形才允许借用一个显式域的占位字段。
function usesScaleOnly(layer: ChartLayerSpec, name: string) {
  if (layer.type === 'arc') return name === 'y' && layer.options?.radius !== 'value';
  return (layer.type === 'violin' || layer.type === 'box' || layer.type === 'errorbar') && name === (layer.options?.valueAxis ?? 'y');
}

function validateFields(spec: ChartSpec, options: ChartPluginOptions) {
  const layers = markLayers(spec);
  const check = (channels: ChartSpec['channels'], compiled: ChartPluginOptions['channels'], index?: number) => {
    for (const [name, channel] of Object.entries(channels)) {
      const path = `${index === undefined ? '' : 'children[' + index + '].'}channels.${name}`;
      const field = typeof channel === 'string' ? channel : channel.field;
      const scale = typeof channel === 'string' ? undefined : channel.scale;
      const kind = typeof scale === 'string' ? scale : scale?.type;
      const domain = typeof scale === 'object' && 'domain' in scale ? scale.domain : undefined;
      const continuous = compiled?.[name]?.type === 'continuous';
      const baseline = compiled?.[name]?.baseline;
      let sign = kind === 'log' && domain ? Math.sign(Number(domain[0])) : 0;
      if (kind === 'log' && baseline !== undefined) {
        if (sign && sign !== Math.sign(baseline)) fail(path + '.baseline', 'must have the same sign as the log domain');
        sign = Math.sign(baseline);
      }
      let found = false;
      for (const [i, row] of spec.data.entries()) {
        if (!has(row, field)) continue;
        found = true;
        if (!continuous && name !== 'x' && name !== 'y') break;
        const value = row[field];
        if (value === null || value === '') continue;
        if (typeof value === 'object') fail(`data[${i}].${field}`, 'must be a scalar');
        if (!continuous) continue;
        const n = typeof value === 'boolean' ? undefined : toNumber(value);
        if (n === undefined) fail(`data[${i}].${field}`, 'must be numeric for a continuous scale');
        if (kind === 'time' && !Number.isFinite(new Date(n).getTime())) fail(`data[${i}].${field}`, 'must be a valid timestamp');
        if (kind === 'log') {
          if (n === 0 || (sign && Math.sign(n) !== sign)) fail(`data[${i}].${field}`, 'must be non-zero and of one sign for a log scale');
          sign = Math.sign(n);
        }
      }
      if (found || !spec.data.length) continue;
      const owners = index === undefined ? layers.filter((layer) => !layer.channels?.[name]) : [layers[index]];
      if (domain && owners.length && owners.every((layer) => usesScaleOnly(layer, name))) continue;
      fail(typeof channel === 'string' ? path : path + '.field', `references an unknown field "${field}"`);
    }
  };
  check(spec.channels, options.channels);
  layers.forEach((layer, i) => {
    const prefix = spec.children ? `children[${i}].` : '';
    if (layer.channels) check(layer.channels, options.children?.[i].channels, i);
    const declared = (name: string) => has(spec.channels, name) || !!(layer.channels && has(layer.channels, name));
    const series = layer.series ?? spec.series;
    if (series && (layer.type === 'line' || layer.type === 'area') && !declared(series)) fail(layer.series ? prefix + 'series' : 'series', 'references an unknown channel');
    const path = (spec.children ? prefix : 'mark.') + 'options.';
    if (layer.type === 'point' && layer.options?.sizeChannel && !declared(layer.options.sizeChannel)) fail(path + 'sizeChannel', 'references an unknown channel');
    if (layer.type === 'area' || layer.type === 'bar') {
      const baseline = layer.options?.baselineChannel;
      if (baseline && !declared(baseline) && !declared(baseline + '0')) fail(path + 'baselineChannel', 'references an unknown channel');
    }
    if (layer.type === 'box' || layer.type === 'errorbar' || layer.type === 'violin') {
      const required = layer.type === 'box' ? ['min', 'max', 'q1', 'q3'] : layer.type === 'errorbar' ? ['lo', 'hi'] : ['points'];
      if (layer.type === 'violin' && layer.options?.normalize !== 'own' && layer.options?.maxDensity === undefined) required.push('maxDensity');
      const aliases: Record<string, string | undefined> = layer.options?.channels ?? {};
      for (const key of required) {
        const name = aliases[key] ?? key;
        if (!declared(name)) fail(prefix + 'channels.' + name, `is required by ${layer.type}`);
      }
    }
  });
}

export function validateReferences(spec: ChartSpec) {
  if (spec.mark !== undefined && spec.children !== undefined) fail('children', 'cannot be used together with mark');
  const options = compileChartSpec(spec);
  const { key, children } = options;
  if (key) {
    const seen = new Set<string | number>();
    spec.data.forEach((row, i) => {
      const id = key(row, i);
      if (seen.has(id)) fail(`data[${i}].${spec.key}`, 'must be unique');
      seen.add(id);
    });
  }
  const { by, panel } = spec.tooltip?.hit ?? {};
  if (by !== undefined && !children?.some((child) => child.id === by)) fail('tooltip.hit.by', 'references an unknown layer');
  if (panel !== undefined && !spec.facet) fail('tooltip.hit.panel', 'requires a facet');
  validateFields(spec, options);
  if (spec.facet && spec.data.length) {
    const layout = new FacetLayout(new ChartRows(options), options);
    const plots = layout.plotMap();
    if (!plots) fail('facet.field', 'does not match any non-null values');
    // 面板按完整数据集生成，窗口外的面板仍可引用。空数据允许宿主稍后加载。
    if (panel !== undefined && !has(plots, panel)) fail('tooltip.hit.panel', 'references an unknown panel');
    // 所有格子大小相同，验证一格即可覆盖分面后可用的极坐标半径。
    const plot = Object.values(plots)[0];
    if (plot.width <= 0 || plot.height <= 0) fail('facet', 'must leave positive plot dimensions');
    layout.coordFor(plot);
  }
  return options;
}

/** 数据集和内联行使用相同的复制与校验规则。 */
export function readRows(value: unknown): ChartSpec['data'] {
  return read(value, chartSpecSchema.properties.data, 'data', new Set()) as ChartSpec['data'];
}

/** 复用 JSON 读取、结构验证和编译错误的路径转换。 */
export function parseInput<T>(input: unknown, schema: Schema, resolve: (value: unknown) => T): T {
  if (typeof input === 'string') {
    try {
      input = JSON.parse(input);
    } catch {
      fail('$', 'must be valid JSON');
    }
  }
  try {
    return resolve(read(input, schema, '', new Set()));
  } catch (error) {
    if (error instanceof InputError) throw error;
    const message = error instanceof Error ? error.message : 'Invalid chart specification';
    const match = /^(.+?) ((?:must|requires|references|is|contains|and) .+)$/.exec(message);
    fail(match?.[1] ?? '$', match?.[2] ?? message);
  }
}

export function tryParse<T>(parse: () => T): ParseResult<T> {
  try {
    return { success: true, data: parse() };
  } catch (error) {
    return { success: false, error: { path: error instanceof InputError ? error.path : '$', message: error instanceof Error ? error.message : 'Invalid chart specification' } };
  }
}

/** 解析 JSON 文本或纯数据对象。返回可复用的独立声明，错误路径沿用 compileChartSpec 的字段名。 */
export function parseChartSpec(input: unknown): ChartSpec {
  return parseInput(input, chartSpecSchema, (value) => {
    const spec = value as ChartSpec;
    validateReferences(spec);
    return spec;
  });
}

/** 工具调用时可把 error.path 和 error.message 直接反馈给声明生成方。 */
export function safeParseChartSpec(input: unknown): ChartSpecParseResult {
  return tryParse(() => parseChartSpec(input));
}
