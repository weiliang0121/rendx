import { budget, choice, count, flag, numeric, object, positive, tagged } from '../spec/schema';

import { ARITHMETIC, COMPARISONS, MEASURES } from './types';

import type { Schema } from '../spec/schema';

export function createTransformSchema(): Schema {
  const name = { $ref: '#/$defs/name' };
  const scalar = { anyOf: [{ type: 'string' }, numeric, flag, { type: 'null' }] };
  const operand = { anyOf: [name, numeric] };
  const groupBy = { type: 'array', items: name };
  const pair = { ...groupBy, minItems: 2, maxItems: 2 };
  const measures = {
    type: 'array',
    description: 'Only count may omit field. Assign unique names with as.',
    minItems: 1,
    items: object({ op: choice(...MEASURES), field: name, as: name }, 'op'),
  };
  const aggregate = {
    groupBy,
    measures,
    sum: name,
    mean: name,
    min: name,
    max: name,
    distinct: name,
    count: { anyOf: [flag, name] },
    as: name,
  };

  // 同一 type 下的跨字段条件（例如 filter.op 与 value 的搭配）由变换函数校验。
  return {
    type: 'array',
    description: 'Ordered steps before channels, keys and facets.',
    items: {
      anyOf: [
        { ...tagged('filter', { field: name, op: choice('eq', 'ne', ...COMPARISONS, 'in', 'notIn', 'isNull', 'notNull'), value: { anyOf: [...scalar.anyOf, { type: 'array', items: scalar }] } }, 'field', 'op'), description: 'No value for isNull/notNull, array for in/notIn, scalar otherwise.' },
        { ...tagged('sort', { field: name, order: choice('asc', 'desc') }, 'field'), description: 'Stable. Default asc. Nulls last.' },
        tagged('limit', { count: budget, offset: budget }, 'count'),
        { ...tagged('aggregate', aggregate), description: 'Use measures or one shortcut. count:true for rows, count:field for non-null values.' },
        { ...tagged('stack', { field: name, groupBy, as: pair, normalize: flag }, 'field'), description: 'Stack by sign in row order. Default as: [field + "0", field].' },
        { ...tagged('waterfall', { field: name, groupBy, as: pair, total: name }, 'field'), description: 'Accumulate signed changes in group order. True in the total column shows the balance from zero without changing it. Default as: [field + "0", field].' },
        { ...tagged('bin', { field: name, as: pair, anchor: numeric, step: positive }, 'field', 'step'), description: 'Bins [start,end) from anchor (default 0). Default as: [field + "0", field + "1"].' },
        { ...tagged('derive', { op: choice(...ARITHMETIC), left: operand, right: operand, as: name }, 'op', 'left', 'right', 'as'), description: 'Field names or numbers. Missing values and division by zero yield null.' },
        { ...tagged('fold', { fields: { ...groupBy, minItems: 1 }, as: pair }, 'fields', 'as'), description: 'One row per field. as: [name, value].' },
        { ...tagged('pivot', { groupBy, field: name, value: name }, 'groupBy', 'field', 'value'), description: 'Column per string. Missing cells are null.' },
        { ...tagged('window', { op: choice('cumulativeSum', 'movingAverage', 'changeRate'), groupBy, field: name, as: name, window: count, lag: count }, 'op', 'field', 'as'), description: 'In group order. movingAverage needs window. lag defaults to 1 for changeRate only.' },
      ],
    },
  };
}
