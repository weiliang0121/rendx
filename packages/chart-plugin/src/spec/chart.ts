import { chartPlugin } from '../plugin';
import { compileChartSpec } from './index';

import type { ChartPlugin } from '../plugin';
import type { ChartSpec } from './types';

/** 用声明创建和 chartPlugin() 同一个可更新的图表插件。 */
export function chartFromSpec<T>(spec: ChartSpec<T>): ChartPlugin<T> {
  return chartPlugin(compileChartSpec(spec));
}
