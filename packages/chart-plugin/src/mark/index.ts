import { arcMark } from './arc';
import { areaMark } from './area';
import { barMark } from './bar';
import { boxMark } from './box';
import { errorMark } from './error';
import { heatmapMark } from './heatmap';
import { lineMark } from './line';
import { pointMark } from './point';
import { violinMark } from './violin';

import type { AnyMarkDefinition } from '../types';

export { createArcMark, arcMark } from './arc';
export type { ArcMarkOptions } from './arc';
export { createAreaMark, areaMark } from './area';
export type { AreaMarkOptions } from './area';
export { createBarMark, barMark } from './bar';
export type { BarMarkOptions } from './bar';
export { createBoxMark, boxMark, boxDomain, boxValueChannels, DEFAULT_BOX_CHANNELS } from './box';
export type { BoxChannelNames, BoxMarkOptions, BoxValueChannelsOptions } from './box';
export { createErrorMark, errorMark, DEFAULT_ERROR_CHANNELS } from './error';
export type { ErrorChannelNames, ErrorMarkOptions } from './error';
export { createHeatmapMark, heatmapMark } from './heatmap';
export type { HeatmapMarkOptions } from './heatmap';
export { createLineMark, lineMark } from './line';
export type { LineMarkOptions } from './line';
export { createPointMark, pointMark } from './point';
export type { PointMarkOptions } from './point';
export { createViolinMark, violinMark, DEFAULT_VIOLIN_CHANNELS } from './violin';
export type { ViolinChannelNames, ViolinMarkOptions } from './violin';
export { areaSegments, baselineOf, pointSegments, project, toScreen } from './base';

/**
 * 内置 mark 表。
 *
 * line / area 每个系列一个节点，其余 mark 每行一个节点。
 * 使用内置 `markType` 时无需再传定义。
 */
export const builtinMarks: readonly AnyMarkDefinition[] = [barMark, arcMark, pointMark, boxMark, violinMark, errorMark, heatmapMark, lineMark, areaMark];
