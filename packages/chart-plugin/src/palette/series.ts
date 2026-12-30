import { getPalette } from './palettes';

/**
 * 默认系列色：色卡 `mono.radix-gray-dark` 的七档。
 *
 * 它是一列**明度台阶**，不是一列色相——多个系列靠深浅区分。这样做的代价写清楚：
 * 同一张图里七类以上就不该再用它（相邻两档的明度差只有 20% 左右，
 * 再往下压就分不出来了），那是换色卡的事，不是把它调细。
 *
 * 为什么只用这张卡的一段，而不是整张：
 * 卡的 1–3 档（`#111`–`#222`）是深色界面自己的底色，压在深色画布上对比只有 1.02–1.13，
 * 等于没画；浅色纸上反过来，末几档贴着白。所以按纸色各取一段：
 *
 * - 深色纸取亮的七档（对 `#171717` 对比 15.5 → 1.6）
 * - 浅色纸取暗的七档（对白底对比 18.9 → 2.1）
 *
 * 两边取的都是卡上的**原值**：没有插值，也没有往色卡外另调颜色。
 * 顺序按「离纸色由远到近」，所以 `[0]` 永远是这一段里最跳的那一档——
 * 第一个类别不会因为排在最前反而最淡。
 *
 * 这两个数字（相邻 ≥ 1.2、离纸色 ≥ 1.25）由 `tests/palette.test.ts` 钉着。
 */
export const SERIES_PALETTE = 'mono.radix-gray-dark';

/** 卡上的档位号，见 `palettes.ts` 里这张卡的 `labels` */
const PICKS: Record<'dark' | 'light', readonly string[]> = {
  dark: ['12', '11', '10', '9', '8', '7', '6'],
  light: ['1', '4', '6', '7', '8', '10', '11'],
};

function pick(label: string): string {
  const def = getPalette(SERIES_PALETTE);
  const at = def.labels?.indexOf(label) ?? -1;
  if (at < 0) throw new Error(`色卡 ${SERIES_PALETTE} 里没有第 ${label} 档`);
  return def.steps[at];
}

/**
 * 没指定颜色时的默认值：这张卡的第 10 档（`#7b7b7b`）。
 *
 * 挑中间档是因为 mark 拿不到画布底色——2D 上下文不认 CSS 变量，插件也不知道
 * 自己被放在白纸还是深色纸上。这一档对白底 4.2:1、对 `#171717` 也是 4.2:1，
 * 是十二阶里唯一一个两种纸面都不亏的档位。
 */
export const DEFAULT_MARK_COLOR = pick('10');

/**
 * 带描边的 mark（箱线、小提琴、误差棒）的默认描边：第 7 档（`#484848`）。
 *
 * 保持「描边比填充深」这条原有关系——白纸上 #484848 对白底 9.1:1，
 * 压在 #7b7b7b 的填充上仍看得出轮廓。
 */
export const DEFAULT_OUTLINE_COLOR = pick('7');

/**
 * 按纸的明暗取默认系列色。
 *
 * 默认值 `'dark'`：深色界面上这张卡的亮半段才是给人看的，
 * 而深色恰好也是浅色主题之外更常见的起点。
 */
export function defaultSeries(theme: 'dark' | 'light' = 'dark'): readonly string[] {
  const def = getPalette(SERIES_PALETTE);
  return PICKS[theme].map((label) => {
    const at = def.labels?.indexOf(label) ?? -1;
    if (at < 0) throw new Error(`色卡 ${SERIES_PALETTE} 里没有第 ${label} 档`);
    return def.steps[at];
  });
}
