import {areaMark} from './area';
import {barMark} from './bar';
import {boxMark} from './box';
import {lineMark} from './line';
import {pointMark} from './point';

import type {AnyMarkDefinition} from '../types';

export {createAreaMark, areaMark} from './area';
export type {AreaMarkOptions} from './area';
export {createBarMark, barMark} from './bar';
export type {BarMarkOptions} from './bar';
export {createBoxMark, boxMark, boxDomain, boxValueChannels, DEFAULT_BOX_CHANNELS} from './box';
export type {BoxChannelNames, BoxMarkOptions, BoxValueChannelsOptions} from './box';
export {createLineMark, lineMark} from './line';
export type {LineMarkOptions} from './line';
export {createPointMark, pointMark} from './point';
export type {PointMarkOptions} from './point';
export {areaSegments, baselineOf, pointSegments, project, toScreen} from './base';

/**
 * 内置 mark 表。
 *
 * 逐行的三个（bar / point / box）走 join 的逐行语义，两个系列 mark（line / area）一个系列一个节点。
 * 插件的内置表就包含这五个，`markType` 不必再传一次定义。
 */
export const builtinMarks: readonly AnyMarkDefinition[] = [barMark, pointMark, boxMark, lineMark, areaMark];
