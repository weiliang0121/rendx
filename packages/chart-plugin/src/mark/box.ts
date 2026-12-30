import { Node } from '@weiliang0121/rendx-engine';

import { toNumber } from '../channel/channel';
import { DEFAULT_MARK_COLOR, DEFAULT_OUTLINE_COLOR } from '../palette/series';
import { linearScale } from '../scale/linear';

import { project } from './base';

import type { BoxDatum } from '../stat/box';
import type { MarkContext, MarkDefinition, MarkRow, Scale } from '../types';
import type { PathShape } from '@weiliang0121/rendx-engine';

/** 五个统计量 + 异常值在通道表里的名字。改名只影响配置，不改变字段 */
export interface BoxChannelNames {
  readonly min: string;
  readonly q1: string;
  readonly q2: string;
  readonly q3: string;
  readonly max: string;
  readonly outliers: string;
}

export const DEFAULT_BOX_CHANNELS: BoxChannelNames = {
  min: 'min',
  q1: 'q1',
  q2: 'q2',
  q3: 'q3',
  max: 'max',
  outliers: 'outliers',
};

export interface BoxMarkOptions {
  /** 值轴，默认 `'y'`（竖箱）。横向箱线图用 `'x'` */
  readonly valueAxis?: 'x' | 'y';
  /**
   * 箱宽相对带宽的比例，默认 0.6。
   *
   * 与柱状图同理：间隙归**标度**（`bandScale({paddingInner})`），mark 只决定
   * 在那一格里画多满。两处都缩会让间隙翻倍。
   */
  readonly width?: number;
  /** 须帽宽度相对箱宽的比例，默认 0.5 */
  readonly cap?: number;
  /** 异常点方块半径（像素），默认 2.5；设 0 不画异常点 */
  readonly outlierRadius?: number;
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly channels?: Partial<BoxChannelNames>;
}

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * 箱线图 mark。
 *
 * **一个数据行一个节点，一条 `path` 画完整个箱**：箱体（闭合矩形，走 `fill`）、
 * 中位线、上下须、上下须帽（线段，走 `stroke`）、异常点（小方块，走 `fill`）。
 *
 * 为什么不拆成「箱 + 须 + 异常点」三个子层：子层共用同一份数据与行身份，
 * 而异常点的条数随每组数据变，凑不出一致的 key。原仓库是 `BoxMark`（箱）
 * 加 `dot`（异常点）两个 mark，两条数据流；在这里一个节点更贴合既有边界，
 * 代价是**整箱只有一种 fill + 一种 stroke**——中位线没法单独着色或加粗。
 * 要那样做就把中位线另立一个子层（例如 `children: [{type:'box'}, {type:'line'}]`）。
 *
 * 须端取 `min` / `max` 通道，语义上应是 `groupBox` 算出的「栅栏内最远实际值」，
 * 不是观测极值——极值已经落在 `outliers` 里了。
 */
export function createBoxMark<T = Record<string, unknown>>(options: BoxMarkOptions = {}): MarkDefinition<T> {
  const { valueAxis = 'y', width = 0.6, cap = 0.5, outlierRadius = 2.5, fill = DEFAULT_MARK_COLOR, stroke = DEFAULT_OUTLINE_COLOR, strokeWidth = 1 } = options;
  const names: BoxChannelNames = { ...DEFAULT_BOX_CHANNELS, ...options.channels };
  const categoryAxis = valueAxis === 'y' ? 'x' : 'y';

  return {
    type: 'box',
    create() {
      return Node.create('path', { fill, stroke, strokeWidth });
    },
    update(node: Node, row: MarkRow<T>, ctx: MarkContext) {
      const categoryScale = ctx.scales[categoryAxis];
      // 值轴标度：正常是 `scales.<valueAxis>`；若调用方只给统计量通道配了标度，
      // 退回到任意一个（它们必须是同一个实例，见 `boxValueChannels`）
      const valueScale: Scale | undefined = ctx.scales[valueAxis] ?? ctx.scales[names.q1] ?? ctx.scales[names.q3] ?? ctx.scales[names.q2];

      const band = categoryScale?.bandwidth?.() ?? 0;
      const thickness = Math.max(1, band * width);
      const center = project(categoryScale, row.values[categoryAxis]);

      const q1Value = toNumber(row.values[names.q1]);
      const q3Value = toNumber(row.values[names.q3]);
      const minValue = toNumber(row.values[names.min]);
      const maxValue = toNumber(row.values[names.max]);
      const medianValue = toNumber(row.values[names.q2]);

      // 箱体的四角缺一个就画不出箱：整箱隐掉，节点留着（下次数据回来还是它）
      if (center === undefined || q1Value === undefined || q3Value === undefined || minValue === undefined || maxValue === undefined) {
        node.setVisible(false);
        return;
      }

      const q1 = project(valueScale, q1Value);
      const q3 = project(valueScale, q3Value);
      const lowPx = project(valueScale, minValue);
      const highPx = project(valueScale, maxValue);
      if (q1 === undefined || q3 === undefined || lowPx === undefined || highPx === undefined) {
        node.setVisible(false);
        return;
      }
      if (!node.visible) node.setVisible(true);

      const half = thickness / 2;
      const capHalf = Math.max(0.5, half * cap);
      // 值轴上的两个端点：哪个在屏幕“上方/左侧”由标度的 range 决定，这里不假设方向
      const edgeA = Math.min(q1, q3);
      const edgeB = Math.max(q1, q3);
      // 须端取三个值里最靠外的一个：range 反向、须端比箱体还靠里两种情况都归到这里，
      // 比完只剩“还要不要画这条须”——靠里时 tip 等于箱边，长度为 0
      const tipA = Math.min(lowPx, highPx, edgeA);
      const tipB = Math.max(lowPx, highPx, edgeB);

      // 类别轴坐标 = cat，值轴坐标 = val；交换发生在 coord 里，换坐标系不用改这段
      const px = (cat: number, val: number) => {
        const [x, y] = ctx.coord.map(valueAxis === 'y' ? cat : val, valueAxis === 'y' ? val : cat);
        return [round(x), round(y)] as const;
      };
      const segments: string[] = [];

      // 箱体：四角连线（不用 H/V，横向时它们的轴会反）
      const p0 = px(center - half, edgeA);
      const p1 = px(center + half, edgeA);
      const p2 = px(center + half, edgeB);
      const p3 = px(center - half, edgeB);
      segments.push(`M${p0[0]},${p0[1]}L${p1[0]},${p1[1]}L${p2[0]},${p2[1]}L${p3[0]},${p3[1]}Z`);

      // 中位线：与箱体同宽；落在箱外的中位数说明数据自相矛盾，不画
      if (medianValue !== undefined && medianValue >= Math.min(q1Value, q3Value) && medianValue <= Math.max(q1Value, q3Value)) {
        const median = project(valueScale, medianValue);
        if (median !== undefined) {
          const m0 = px(center - half, median);
          const m1 = px(center + half, median);
          segments.push(`M${m0[0]},${m0[1]}L${m1[0]},${m1[1]}`);
        }
      }

      // 须 + 帽：须从箱体边缘走到须端，帽横在须端
      if (tipA < edgeA) {
        const a = px(center, tipA);
        const b = px(center, edgeA);
        segments.push(`M${a[0]},${a[1]}L${b[0]},${b[1]}`);
      }
      if (tipB > edgeB) {
        const a = px(center, tipB);
        const b = px(center, edgeB);
        segments.push(`M${a[0]},${a[1]}L${b[0]},${b[1]}`);
      }
      const capA0 = px(center - capHalf, tipA);
      const capA1 = px(center + capHalf, tipA);
      segments.push(`M${capA0[0]},${capA0[1]}L${capA1[0]},${capA1[1]}`);
      const capB0 = px(center - capHalf, tipB);
      const capB1 = px(center + capHalf, tipB);
      segments.push(`M${capB0[0]},${capB0[1]}L${capB1[0]},${capB1[1]}`);

      // 异常点：小方块。用相对命令 h/v/z，与坐标系方向无关
      const rawOutliers = row.values[names.outliers];
      if (outlierRadius > 0 && Array.isArray(rawOutliers)) {
        const r = round(outlierRadius);
        for (const value of rawOutliers) {
          const at = project(valueScale, value);
          if (at === undefined) continue;
          const [x, y] = px(center, at);
          segments.push(`M${round(x - r)},${round(y - r)}h${round(r * 2)}v${round(r * 2)}h${-round(r * 2)}z`);
        }
      }

      (node.shape as PathShape).from(segments.join(''));
    },
  };
}

/** 默认箱线图 mark */
export const boxMark: MarkDefinition = /* @__PURE__ */ createBoxMark();

/**
 * `boxValueChannels` 的返回值。
 *
 * 只承诺「字段名 + 可选标度实例」这两件事，不承诺 `ChannelSpec` 的其余字段：
 * 这里产出的通道就是喂给插件的最小形态，写宽了会让人以为还能塞 `type` / `baseline`。
 */
export type BoxValueChannels = Record<string, { field: string; scale?: Scale }>;

export interface BoxValueChannelsOptions {
  /** 值轴的范围（像素），与其它 mark 的 range 一致：`[height, 0]` 表示值大的在上。给了 `scale` 就忽略它 */
  readonly range?: readonly [number, number];
  /** 值轴域；不给就从箱与异常值里取，保证异常点不会漏在 plot 外 */
  readonly domain?: readonly [number, number];
  /** 直接给标度实例（域由调用方固定）；给了就忽略 `domain` / `range` */
  readonly scale?: Scale;
  readonly valueAxis?: 'x' | 'y';
  readonly channels?: Partial<BoxChannelNames>;
}

/** 箱 + 异常值的值域：须端与异常点都要在域内，否则异常点会被画到 plot 外面 */
export function boxDomain(boxes: readonly BoxDatum[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const box of boxes) {
    lo = Math.min(lo, box.min);
    hi = Math.max(hi, box.max);
    for (const value of box.outliers) {
      lo = Math.min(lo, value);
      hi = Math.max(hi, value);
    }
  }
  return Number.isFinite(lo) && Number.isFinite(hi) ? [lo, hi] : [0, 1];
}

/**
 * 箱线图的通道表：五个统计量 + 异常值，**共用同一个值标度实例**。
 *
 * 为什么要这个帮手：插件的规则是「一个通道一个标度」，五个统计量若各建一份，
 * 域各不相同，箱体立刻错位。这里把一个实例挂到所有通道上——传实例在插件里的
 * 语义就是「域由调用方定死」，正好对上。
 *
 * 用法示例：
 *
 * ```ts
 * const {boxes} = groupBox(rows, {x: 'day', y: 'temp'});
 * chartPlugin({
 *   data: boxes,
 *   key: d => d.x,
 *   channels: {
 *     ...boxValueChannels(boxes, {range: [plot.height, 0]}),
 *     x: {field: 'x', type: 'ordinal', scale: domain =>
 *       bandScale({domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.4})},
 *   },
 * });
 * ```
 */
export function boxValueChannels(boxes: readonly BoxDatum[], options: BoxValueChannelsOptions): BoxValueChannels {
  const names: BoxChannelNames = { ...DEFAULT_BOX_CHANNELS, ...options.channels };
  const valueAxis = options.valueAxis ?? 'y';
  if (!options.scale && !options.range) throw new Error('boxValueChannels: 需要 range 或 scale');
  // 域默认取「须端 ∪ 异常点」：异常点若落在域外会被画到 plot 外面
  const instance = options.scale ?? linearScale({ domain: options.domain ?? boxDomain(boxes), range: options.range as readonly [number, number] });

  const channels: BoxValueChannels = {};
  channels[names.min] = { field: names.min };
  channels[names.q1] = { field: names.q1 };
  channels[names.q2] = { field: names.q2 };
  channels[names.q3] = { field: names.q3 };
  channels[names.max] = { field: names.max };
  channels[names.outliers] = { field: names.outliers };
  // 值轴通道：提供标度。box mark 不读它的原始值，只取 `scales[valueAxis]`
  channels[valueAxis] = { field: names.q2, scale: instance };
  return channels;
}
