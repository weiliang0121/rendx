import { Node } from '@weiliang0121/rendx-engine';

import { toNumber } from '../channel/channel';
import { DEFAULT_MARK_COLOR, DEFAULT_OUTLINE_COLOR } from '../palette/series';

import { project } from './base';

import type { MarkContext, MarkDefinition, MarkRow, Scale } from '../types';
import type { PathShape } from '@weiliang0121/rendx-engine';

/** 小提琴的密度轮廓在通道表里的名字 */
export interface ViolinChannelNames {
  /** 密度采样点数组：`{value, density}[]`（由 `kernelDensity` / `groupViolin` 产出） */
  readonly points: string;
  /** 归一化用的最大密度，多组共用同一个值 */
  readonly maxDensity: string;
}

export const DEFAULT_VIOLIN_CHANNELS: ViolinChannelNames = { points: 'points', maxDensity: 'maxDensity' };

export interface ViolinMarkOptions {
  /** 值轴，默认 `'y'`（竖琴）。横躺的小提琴用 `'x'` */
  readonly valueAxis?: 'x' | 'y';
  /**
   * 最宽处占带宽的比例，默认 0.9。
   *
   * 与柱宽、箱宽同一条口径：间隙归标度（`paddingInner`），mark 只决定在那一格里画多满。
   */
  readonly width?: number;
  /**
   * 归一化用的最大密度；不写就读行上的 `maxDensity`。
   *
   * 别让每根小提琴各自占满自己的带：那样“最宽的”只说明这组样本多，
   * 不说明分布更集中。`groupViolin` 产出的每一行都带着同一个共用的值。
   */
  readonly maxDensity?: number;
  /**
   * 宽度按谁归一，默认 `'shared'`。
   *
   * - `'shared'`：各组共用 `maxDensity`，宽度可比——峰更高意味着分布更集中；
   * - `'own'`：每组按自己的 `peakDensity` 归一，每根都占满自己的带，只比较**形状**。
   *
   * 两种读法互斥：`'own'` 下“更宽”不再有任何含义，所以它是显式选择，不是默认。
   */
  readonly normalize?: 'shared' | 'own';
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly channels?: Partial<ViolinChannelNames>;
}

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * 小提琴图 mark。
 *
 * **一个数据行一个节点，一条闭合 `path` 画完整个轮廓**：右侧按密度外扩，左侧镜像，
 * 两端在核密度衰减到近零处闭合。密度不是画出来的量——它由 `stat/violin` 那一步算好，
 * mark 只把 `(value, density)` 变成 `(类别轴坐标, 值轴坐标)`。
 *
 * 三条与既有边界一致的取舍：
 *
 * - 轮廓是**形状**，不是围起来的面积：整条 path 只有一种 fill + 一种 stroke，
 *   中位线 / 四分位想区分就叠一个子层（`box` 直接能吃同一批数据，五数概括是共用的）。
 * - 宽度对齐的是**归一化密度**，不是像素常量：同一条图里的几根小提琴宽度可比，
 *   换一张图（换了 `maxDensity`）就不再可比。
 * - 采样点是给定的（`steps`），轮廓的折点数不随画布宽度变——那要先量宽度，而宽度是给定量。
 */
export function createViolinMark<T = Record<string, unknown>>(options: ViolinMarkOptions = {}): MarkDefinition<T> {
  const { valueAxis = 'y', width = 0.9, fill = DEFAULT_MARK_COLOR, stroke = DEFAULT_OUTLINE_COLOR, strokeWidth = 1 } = options;
  const names: ViolinChannelNames = { ...DEFAULT_VIOLIN_CHANNELS, ...options.channels };
  const categoryAxis = valueAxis === 'y' ? 'x' : 'y';

  return {
    type: 'violin',
    create() {
      return Node.create('path', { fill, stroke, strokeWidth });
    },
    update(node: Node, row: MarkRow<T>, ctx: MarkContext) {
      const categoryScale = ctx.scales[categoryAxis];
      // 值轴标度：`scales.<valueAxis>`；只给密度通道配了标度时退回到图级那份
      const valueScale: Scale | undefined = ctx.scales[valueAxis];

      const band = categoryScale?.bandwidth?.() ?? 0;
      const halfMax = (band * width) / 2;
      const centerAt = project(categoryScale, row.values[categoryAxis]);

      const raw = row.values[names.points];
      const shared = options.maxDensity ?? toNumber(row.values[names.maxDensity]);

      if (centerAt === undefined || !Array.isArray(raw) || raw.length === 0 || shared === undefined || !(shared > 0)) {
        node.setVisible(false);
        return;
      }

      // 先算出两侧的折点：任何一点缺值就跳过它（而不是把整根隐掉——轮廓上少一个采样点仍然可读）
      const spine: { at: number; density: number }[] = [];
      let ownPeak = 0;
      for (const point of raw) {
        if (!point || typeof point !== 'object') continue;
        const value = toNumber((point as { value?: unknown }).value);
        const density = toNumber((point as { density?: unknown }).density);
        const at = project(valueScale, value);
        if (at === undefined || density === undefined) continue;
        if (density > ownPeak) ownPeak = density;
        spine.push({ at, density });
      }

      // `own` 直接用自己的采样点算峰高：多声明一个通道就多一个能写错的地方
      const maxDensity = options.normalize === 'own' ? ownPeak : shared;

      if (spine.length < 2 || !(maxDensity > 0)) {
        node.setVisible(false);
        return;
      }
      if (!node.visible) node.setVisible(true);

      const px = (cat: number, val: number) => {
        const [x, y] = ctx.coord.map(valueAxis === 'y' ? cat : val, valueAxis === 'y' ? val : cat);
        return [round(x), round(y)] as const;
      };

      const segments: string[] = [];
      // 右侧自上而下（数组顺序就是值从小到大），再沿左侧回到起点：一条闭合路径，不用 fill-rule 技巧
      const coords: (readonly [number, number])[] = [];
      for (let i = 0; i < spine.length; i += 1) {
        coords.push(px(centerAt + (spine[i].density / maxDensity) * halfMax, spine[i].at));
      }
      for (let i = spine.length - 1; i >= 0; i -= 1) {
        coords.push(px(centerAt - (spine[i].density / maxDensity) * halfMax, spine[i].at));
      }

      // 密度恰好为 0 的两端，左右两侧落在同一点上：连续重复点直接并掉，
      // 路径里少两段零长度线段（真实数据里端点密度大多不为零，那时不会触发）
      const outline: (readonly [number, number])[] = [];
      for (const point of coords) {
        const last = outline[outline.length - 1];
        if (last && last[0] === point[0] && last[1] === point[1]) continue;
        outline.push(point);
      }
      if (outline.length > 1) {
        const first = outline[0];
        const last = outline[outline.length - 1];
        if (first[0] === last[0] && first[1] === last[1]) outline.pop();
      }
      if (outline.length < 3) {
        node.setVisible(false);
        return;
      }

      for (let i = 0; i < outline.length; i += 1) {
        const [x, y] = outline[i];
        segments.push(`${i === 0 ? 'M' : 'L'}${x},${y}`);
      }
      segments.push('Z');

      (node.shape as PathShape).from(segments.join(''));
    },
  };
}

/** 默认小提琴 mark */
export const violinMark: MarkDefinition = createViolinMark();
