import {areaMark} from './area';
import {barMark} from './bar';
import {boxMark} from './box';
import {errorMark} from './error';
import {lineMark} from './line';
import {pointMark} from './point';
import {violinMark} from './violin';

import type {AnyMarkDefinition} from '../types';

export {createAreaMark, areaMark} from './area';
export type {AreaMarkOptions} from './area';
export {createBarMark, barMark} from './bar';
export type {BarMarkOptions} from './bar';
export {createBoxMark, boxMark, boxDomain, boxValueChannels, DEFAULT_BOX_CHANNELS} from './box';
export type {BoxChannelNames, BoxMarkOptions, BoxValueChannelsOptions} from './box';
export {createErrorMark, errorMark, DEFAULT_ERROR_CHANNELS} from './error';
export type {ErrorChannelNames, ErrorMarkOptions} from './error';
export {createLineMark, lineMark} from './line';
export type {LineMarkOptions} from './line';
export {createPointMark, pointMark} from './point';
export type {PointMarkOptions} from './point';
export {createViolinMark, violinMark, DEFAULT_VIOLIN_CHANNELS} from './violin';
export type {ViolinChannelNames, ViolinMarkOptions} from './violin';
export {areaSegments, baselineOf, pointSegments, project, toScreen} from './base';

/**
 * 内置 mark 表。
 *
 * 逐行的五个（bar / point / box / violin / errorbar）走 join 的逐行语义，
 * 两个系列 mark（line / area）一个系列一个节点。
 * 插件的内置表就包含这七个，`markType` 不必再传一次定义。
 */
export const builtinMarks: readonly AnyMarkDefinition[] = [barMark, pointMark, boxMark, violinMark, errorMark, lineMark, areaMark];
