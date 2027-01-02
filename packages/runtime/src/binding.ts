/** 字段 ID 对应行对象的自有属性。时间标签由宿主预先格式化并排好序。 */
export interface DatasetField {
  readonly id: string;
  readonly name: string;
  readonly type: 'category' | 'time' | 'number';
  /** 仅数值字段可指定单位。省略或空字符串表示无单位。 */
  readonly unit?: string;
}

export interface DatasetSchema {
  readonly datasetId: string;
  readonly version: string;
  readonly fields: readonly DatasetField[];
}

/** 只引用同一份快照中的字段 ID，系列顺序即展示顺序。 */
export interface SeriesBinding {
  readonly datasetId: string;
  readonly version: string;
  readonly label: string;
  readonly series: readonly string[];
}

export interface BoundSeries {
  labels: string[];
  series: { name: string; values: number[] }[];
  unit: string;
}

export interface SeriesDataset {
  readonly schema: DatasetSchema;
  bind(input: unknown): BoundSeries;
}

function record(value: unknown): object {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Expected a data object.');
  return value;
}

// 只读取指定的自有数据字段，避免触发访问器或把继承值当作一列数据。
function own(value: object, key: string | number): unknown {
  const item = Object.getOwnPropertyDescriptor(value, key);
  if (item && !('value' in item)) throw new TypeError('Expected a data property.');
  return item?.value;
}

function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Expected a nonempty string.');
  return value;
}

function list<T>(value: unknown, read: (item: unknown) => T): T[] {
  if (!Array.isArray(value) || !value.length) throw new TypeError('Expected a nonempty list.');
  const result: T[] = [];
  for (let i = 0; i < value.length; i++) result.push(read(own(value, i)));
  return result;
}

/** 校验并复制可公开的字段说明。额外的宿主属性不会出现在返回值里。 */
export function readDatasetSchema(input: unknown): DatasetSchema {
  const source = record(input);
  const datasetId = text(own(source, 'datasetId'));
  const version = text(own(source, 'version'));
  const ids = new Set<string>();
  let numbers = 0;
  const fields = list(own(source, 'fields'), (item): DatasetField => {
    const field = record(item);
    const id = text(own(field, 'id'));
    const name = text(own(field, 'name'));
    const type = own(field, 'type');
    const unit = own(field, 'unit');
    if (ids.has(id)) throw new TypeError('Duplicate field ID.');
    ids.add(id);
    if (type === 'number') numbers++;
    else if (type !== 'category' && type !== 'time') throw new TypeError('Invalid field type.');
    if (unit === undefined) return Object.freeze({ id, name, type });
    if (type !== 'number') throw new TypeError('Only numbers can have units.');
    return Object.freeze({ id, name, type, unit: unit === '' ? '' : text(unit) });
  });
  if (!numbers || numbers === fields.length) throw new TypeError('Expected label and number fields.');
  return Object.freeze({ datasetId, version, fields: Object.freeze(fields) });
}

/**
 * 从宿主已选定的行生成只读列快照。数据或字段定义变化时由宿主更换版本。
 * 每次绑定保留全部行的原始顺序，返回可独立修改的标签和数值副本。
 */
export function createSeriesDataset(schema: DatasetSchema, rows: readonly object[]): SeriesDataset {
  const snapshot = readDatasetSchema(schema);
  const source = list(rows, record);
  const labels = new Map<string, string[]>();
  const numbers = new Map<string, { name: string; unit: string; values: number[] }>();
  for (const { id, type, name, unit = '' } of snapshot.fields) {
    if (type !== 'number') {
      labels.set(
        id,
        source.map((row) => text(own(row, id))),
      );
      continue;
    }
    const values = source.map((row) => {
      const value = own(row, id);
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('Expected a finite number.');
      return value;
    });
    numbers.set(id, { name, unit, values });
  }

  function bind(input: unknown): BoundSeries {
    const plan = record(input);
    if (Reflect.ownKeys(plan).length !== 4) throw new TypeError('Expected only datasetId, version, label and series.');
    if (own(plan, 'datasetId') !== snapshot.datasetId || own(plan, 'version') !== snapshot.version) throw new RangeError('Dataset or version mismatch.');
    const axis = labels.get(text(own(plan, 'label')));
    if (!axis) throw new RangeError('Unknown label field.');
    if (new Set(axis).size !== axis.length) throw new RangeError('Expected unique labels.');
    const names = new Set<string>();
    let unit: string | undefined;
    const series = list(own(plan, 'series'), (key) => {
      const column = numbers.get(text(key));
      if (!column) throw new RangeError('Unknown number field.');
      if (names.has(column.name)) throw new RangeError('Expected unique series names.');
      names.add(column.name);
      if (unit !== undefined && unit !== column.unit) throw new RangeError('Incompatible units.');
      unit = column.unit;
      return { name: column.name, values: column.values.slice() };
    });
    return { labels: axis.slice(), series, unit: unit ?? '' };
  }

  return Object.freeze({ schema: snapshot, bind });
}
