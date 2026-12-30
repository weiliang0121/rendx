import { timeTickInterval, timeTicks } from '../time';
import { continuousScale } from './continuous';

import type { Scale } from '../types';

export type TimeValue = Date | number;

export interface TimeScaleOptions {
  domain: readonly [TimeValue, TimeValue];
  range: readonly [number, number];
  clamp?: boolean;
}

/**
 * 时间标度。
 *
 * 内部就是线性标度，只是把 `Date` 转成时间戳、把刻度换成日历间隔（秒/分/时/日/周/月/年）。
 * 日历运算全部按 UTC：同一份数据在任何时区跑出同样的刻度，才能进 CI 做断言；
 * 需要本地时区的显示，在格式化那一层按需转换，不要在标度里做。
 */
export function timeScale({ domain, range, clamp = false }: TimeScaleOptions): Scale {
  return buildTimeScale([toTime(domain[0]), toTime(domain[1])], range, clamp);
}

/**
 * 内部重建：`nice()` 要返回一个同样“对外是 Date”的标度，不能是内层的数字标度。
 */
function buildTimeScale(domain: readonly [number, number], range: readonly [number, number], clamp: boolean): Scale {
  const base = continuousScale({
    domain,
    range,
    clamp,
    // timeTicks 算出的中间值都是时间戳，对外再转成 Date
    ticks: (next, count) => timeTicks(next[0], next[1], count).map((value) => value.getTime()),
  });

  const scale: Scale = {
    kind: 'time',
    domain: [new Date(domain[0]), new Date(domain[1])],
    range,
    map: (value) => base.map(value),
    invert: (pixel) => new Date(Number(base.invert(pixel))),
    ticks: (count = 10) => (base.ticks?.(count) ?? []).map((value) => new Date(Number(value))),
    nice: (count = 10) => {
      const interval = timeTickInterval(domain[0], domain[1], count);
      if (!interval) return scale;
      const [from, to] = domain[0] <= domain[1] ? [interval.floor(domain[0]).getTime(), interval.ceil(domain[1]).getTime()] : [interval.ceil(domain[0]).getTime(), interval.floor(domain[1]).getTime()];
      return buildTimeScale([from, to], range, clamp);
    },
  };

  return scale;
}

function toTime(value: TimeValue): number {
  return value instanceof Date ? value.getTime() : Number(value);
}
