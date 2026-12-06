import {areaDemo} from './charts/area';
import {barDemo} from './charts/bar';
import {horizontalBarDemo} from './charts/bar-horizontal';
import {boxDemo} from './charts/box';
import {composeDemo} from './charts/compose';
import {lineDemo} from './charts/line';
import {pointDemo} from './charts/point';

import type {ChartDemo} from './types';

/** 顺序 = 侧栏与索引页的顺序。加一张图：写一个 charts/*.ts，再在这里加一行。 */
export const charts: readonly ChartDemo[] = [barDemo, lineDemo, areaDemo, pointDemo, horizontalBarDemo, composeDemo, boxDemo];

export function findChart(id: string | undefined): ChartDemo | undefined {
  return id === undefined ? undefined : charts.find(demo => demo.id === id);
}
