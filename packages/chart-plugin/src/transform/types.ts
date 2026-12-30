import type { FoldTransform, PivotTransform } from './reshape';
import type { Scalar } from './shared';
import type { WindowTransform } from './window';

export const COMPARISONS = ['lt', 'lte', 'gt', 'gte'] as const;
export const MEASURES = ['sum', 'mean', 'min', 'max', 'distinct', 'count'] as const;
export const ARITHMETIC = ['add', 'subtract', 'multiply', 'divide'] as const;

export type FilterTransform = { readonly type: 'filter'; readonly field: string } & ({ readonly op: 'eq' | 'ne'; readonly value: Scalar } | { readonly op: (typeof COMPARISONS)[number]; readonly value: Exclude<Scalar, null> } | { readonly op: 'in' | 'notIn'; readonly value: readonly Scalar[] } | { readonly op: 'isNull' | 'notNull'; readonly value?: never });

export interface SortTransform {
  readonly type: 'sort';
  readonly field: string;
  /** 默认升序，两种方向均将空值放在最后。 */
  readonly order?: 'asc' | 'desc';
}

export interface LimitTransform {
  readonly type: 'limit';
  readonly count: number;
  readonly offset?: number;
}

type MeasureOp = (typeof MEASURES)[number];

export type AggregateMeasure = { readonly as?: string } & ({ readonly op: Exclude<MeasureOp, 'count'>; readonly field: string } | { readonly op: 'count'; readonly field?: string });

/** 单项可写 sum: 'sales' 或 count: true，多项统计共享分组和一次扫描。 */
export type AggregateTransform = { readonly type: 'aggregate'; readonly groupBy?: readonly string[] } & ({ readonly measures: readonly AggregateMeasure[] } | ({ readonly as?: string } & ({ readonly sum: string } | { readonly mean: string } | { readonly min: string } | { readonly max: string } | { readonly distinct: string } | { readonly count: true | string })));

interface IntervalFields {
  readonly field: string;
  readonly groupBy?: readonly string[];
  /** [基线, 终点]，默认 [field + '0', field]。 */
  readonly as?: readonly [string, string];
}

export interface StackTransform extends IntervalFields {
  readonly type: 'stack';
  /** 正负两侧分别按组归一化到 1 和 -1。 */
  readonly normalize?: boolean;
}

/** 按组内行序累计增减额，缺值行的两个端点均为空。 */
export interface WaterfallTransform extends IntervalFields {
  readonly type: 'waterfall';
  /** 布尔列。为 true 的行从零画到当前余额，不参与累计。 */
  readonly total?: string;
}

export interface BinTransform {
  readonly type: 'bin';
  readonly field: string;
  readonly step: number;
  /** 一个分箱边界，默认 0。 */
  readonly anchor?: number;
  /** 左闭右开的两个边界，默认 [field + '0', field + '1']。 */
  readonly as?: readonly [string, string];
}

export interface DeriveTransform {
  readonly type: 'derive';
  readonly op: (typeof ARITHMETIC)[number];
  /** 字符串只引用列名，数字为常量。 */
  readonly left: string | number;
  readonly right: string | number;
  readonly as: string;
}

/** 按声明顺序作用于上一阶段的行。所有字段名都是顶层属性名。 */
export type ChartTransform = FilterTransform | SortTransform | LimitTransform | AggregateTransform | StackTransform | WaterfallTransform | BinTransform | DeriveTransform | FoldTransform | PivotTransform | WindowTransform;
