import {areaMark} from './area';
import {barMark} from './bar';
import {lineMark} from './line';
import {pointMark} from './point';

import type {AnyMarkDefinition} from '../types';

export {createAreaMark, areaMark} from './area';
export type {AreaMarkOptions} from './area';
export {createBarMark, barMark} from './bar';
export type {BarMarkOptions} from './bar';
export {createLineMark, lineMark} from './line';
export type {LineMarkOptions} from './line';
export {createPointMark, pointMark} from './point';
export type {PointMarkOptions} from './point';
export {areaSegments, baselineOf, pointSegments, project, toScreen} from './base';

/**
 * 内置 mark 表。
 *
 * 逐行的三个（bar / point）走 join 的逐行语义，两个系列 mark（line / area）一个系列一个节点。
 * 插件默认只注册 `barMark`，其余按需 `register()`——一张图同屏混用多种 mark 属于后续阶段。
 */
export const builtinMarks: readonly AnyMarkDefinition[] = [barMark, pointMark, lineMark, areaMark];
