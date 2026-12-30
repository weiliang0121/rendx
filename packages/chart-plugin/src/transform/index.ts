import { fail } from '../internal/input-error';

import { aggregateRows } from './aggregate';
import { binRows, deriveRows } from './calculate';
import { foldRows, pivotRows } from './reshape';
import { filterRows, limitRows, sortRows } from './select';
import { stackRows, waterfallRows } from './stack';
import { windowRows } from './window';

import type { Rows } from './shared';
import type { ChartTransform } from './types';

export { stackFields } from './stack';
export type { ChartTransform } from './types';

function apply(data: Rows, transform: ChartTransform, path: string): Rows {
  switch (transform.type) {
    case 'filter':
      return filterRows(data, transform, path);
    case 'sort':
      return sortRows(data, transform, path);
    case 'limit':
      return limitRows(data, transform, path);
    case 'aggregate':
      return aggregateRows(data, transform, path);
    case 'stack':
      return stackRows(data, transform, path);
    case 'waterfall':
      return waterfallRows(data, transform, path);
    case 'bin':
      return binRows(data, transform, path);
    case 'derive':
      return deriveRows(data, transform, path);
    case 'fold':
      return foldRows(data, transform, path);
    case 'pivot':
      return pivotRows(data, transform, path);
    case 'window':
      return windowRows(data, transform, path);
    default:
      fail(path + '.type', 'is not a supported transform');
  }
}

/**
 * 按序执行可信的变换声明，不修改输入。筛选、排序和截取复用原行，新增列按行浅复制。
 * 工具或外部 JSON 输入应使用 parseChartRequest 同时校验声明和数据。
 */
export function applyChartTransforms(data: Rows, transforms: readonly ChartTransform[]): Rows {
  return transforms.reduce<Rows>((rows, transform, index) => apply(rows, transform, `transform[${index}]`), data);
}
