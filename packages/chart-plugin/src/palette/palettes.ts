/**
 * 预设色卡。
 *
 * 这里只放**数据**，不放算法：每一个色值都是从公开设计系统里逐条抄下来的，
 * 出处写在同一项的 `source` 上。改色 = 换来源，不是「调一调」——
 * 调过的值既不属于任何系统，也没人为那组对比度做过验证。
 *
 * 两类：
 * - `categorical`：分类色，用在「这几行是不同类别」上，顺序有意义（第 1 档就是第一个类别）。
 * - `linear`：单色阶，从浅到深（或从深到浅）的一串，用在「值越大越深」上。
 *
 * 派生只提供 `sampleRamp`：按**索引**等距取 n 档。不按亮度重新分配——
 * 那要先量感知亮度，属于「不测量」这条边界的另一侧。
 */

/** 来源分组：`d3` 是 d3 / ColorBrewer 的定性色，`mono` 是设计系统的黑白灰阶 */
export type PaletteGroup = 'd3' | 'mono';

/** 色卡类型：分类色按类别取，单色阶按值的深浅取 */
export type PaletteKind = 'categorical' | 'linear';

export interface PaletteDef {
  /** 稳定 id：`d3.tableau10`、`mono.radix-gray` */
  readonly id: string;
  /** 显示名，英文原名保留，方便按名字去查原系统 */
  readonly name: string;
  readonly group: PaletteGroup;
  readonly kind: PaletteKind;
  /** 色值，`#rrggbb` 小写。顺序有意义 */
  readonly steps: readonly string[];
  /** 每一档的名字，与 steps 等长；只有单色阶给（1..12 / 50..950 / 10..100） */
  readonly labels?: readonly string[];
  /** 出处：色值的唯一依据 */
  readonly source: string;
  /** 一句话说明它适合什么、坑在哪 */
  readonly note: string;
}

const D3 = 'https://d3js.org/d3-scale-chromatic/categorical';
const RADIX = 'https://www.radix-ui.com/colors';
const TAILWIND = 'https://v3.tailwindcss.com/docs/customizing-colors';
const CARBON = 'https://carbondesignsystem.com/elements/color/overview';

// 默认系列直接引用单张卡。保留按标签取色的校验，单独导入时可移除其余卡片。
export const SERIES_PALETTE = 'mono.radix-gray-dark';
export const RADIX_GRAY_DARK: PaletteDef = {
  id: SERIES_PALETTE,
  name: 'Radix Gray (dark)',
  group: 'mono',
  kind: 'linear',
  steps: ['#111111', '#191919', '#222222', '#2a2a2a', '#313131', '#3a3a3a', '#484848', '#606060', '#6e6e6e', '#7b7b7b', '#b4b4b4', '#eeeeee'],
  labels: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'],
  source: RADIX,
  note: '同一套的深色版。注意方向是反的：深色下 1 最暗（页面底），12 最亮（正文）。',
};

/** 独立列出 id，让只枚举名称的应用也能移除色值与说明。顺序由 palette.test.ts 对照色卡表检查。 */
export const paletteIds: readonly string[] = ['d3.category10', 'd3.observable10', 'd3.tableau10', 'd3.set1', 'd3.set2', 'd3.set3', 'd3.paired', 'd3.accent', 'd3.dark2', 'd3.pastel1', 'd3.pastel2', 'd3.greys', 'mono.radix-gray', SERIES_PALETTE, 'mono.tw-neutral', 'mono.tw-zinc', 'mono.tw-gray', 'mono.tw-stone', 'mono.carbon-gray', 'mono.ref-dark-5'];

/**
 * 全部色卡按页面顺序排列。
 *
 * - d3 定性色保留 d3-scale-chromatic 源码的顺序。Set、Pastel、Accent、Paired、Dark2
 *   及 schemeGreys 来自 Cynthia Brewer 的 ColorBrewer。
 * - 黑白灰阶保留各设计系统的原值，便于对照原系统选择底色、边框和文字。
 * - Reference Dark 5 取自 Contribution History 截图。柱色对应 Tailwind Neutral 的
 *   300、500、600、700、800 档，页面底色 #171717 对应 900 档。
 */
export const palettes: readonly PaletteDef[] = [
  {
    id: 'd3.category10',
    name: 'Category 10',
    group: 'd3',
    kind: 'categorical',
    steps: ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf'],
    source: D3,
    note: 'd3 的默认分类色（d3.scaleOrdinal 不给参数就是它）。辨识度最高，但红绿相邻，对色弱不友好。',
  },
  {
    id: 'd3.observable10',
    name: 'Observable 10',
    group: 'd3',
    kind: 'categorical',
    steps: ['#4269d0', '#efb118', '#ff725c', '#6cc5b0', '#3ca951', '#ff8ab7', '#a463f2', '#97bbf5', '#9c6b4e', '#9498a0'],
    source: D3,
    note: 'Observable Plot 的默认十色。彩度收过一档、明度更接近，十色摆在一起不像 category10 那样跳。',
  },
  {
    id: 'd3.tableau10',
    name: 'Tableau 10',
    group: 'd3',
    kind: 'categorical',
    steps: ['#4e79a7', '#f28e2c', '#e15759', '#76b7b2', '#59a14f', '#edc949', '#af7aa1', '#ff9da7', '#9c755f', '#bab0ab'],
    source: D3,
    note: 'Tableau 10 官方色板。做仪表盘最稳的一组：十色都压过彩度，长时间看眼睛不累。',
  },
  {
    id: 'd3.set1',
    name: 'Set 1',
    group: 'd3',
    kind: 'categorical',
    steps: ['#e41a1c', '#377eb8', '#4daf4a', '#984ea3', '#ff7f00', '#ffff33', '#a65628', '#f781bf', '#999999'],
    source: D3,
    note: 'ColorBrewer 定性色，饱和度高。类别少（3–5）时最好用，再多就分不清；第 6 档纯黄在白底上几乎看不见。',
  },
  {
    id: 'd3.set2',
    name: 'Set 2',
    group: 'd3',
    kind: 'categorical',
    steps: ['#66c2a5', '#fc8d62', '#8da0cb', '#e78ac3', '#a6d854', '#ffd92f', '#e5c494', '#b3b3b3'],
    source: D3,
    note: '柔和的八色，适合面积大的填充（面积越大越该降饱和）。细线和小点用它太淡。',
  },
  {
    id: 'd3.set3',
    name: 'Set 3',
    group: 'd3',
    kind: 'categorical',
    steps: ['#8dd3c7', '#ffffb3', '#bebada', '#fb8072', '#80b1d3', '#fdb462', '#b3de69', '#fccde5', '#d9d9d9', '#bc80bd', '#ccebc5', '#ffed6f'],
    source: D3,
    note: '十二色里掺了浅黄、浅绿、浅粉：只在白底大色块上用，配深色描边；当小色标会糊成一片。',
  },
  {
    id: 'd3.paired',
    name: 'Paired',
    group: 'd3',
    kind: 'categorical',
    steps: ['#a6cee3', '#1f78b4', '#b2df8a', '#33a02c', '#fb9a99', '#e31a1c', '#fdbf6f', '#ff7f00', '#cab2d6', '#6a3d9a', '#ffff99', '#b15928'],
    source: D3,
    note: '成对色：相邻两档是同一色相的浅 / 深。适合「去年 / 今年」这种两期对照，单看颜色也知道谁跟谁是一对。',
  },
  {
    id: 'd3.accent',
    name: 'Accent',
    group: 'd3',
    kind: 'categorical',
    steps: ['#7fc97f', '#beaed4', '#fdc086', '#ffff99', '#386cb0', '#f0027f', '#bf5b17', '#666666'],
    source: D3,
    note: '八色，彩度跨度大（第 4 档纯黄最弱）。只适合白底；深色主题上要整体提亮。',
  },
  {
    id: 'd3.dark2',
    name: 'Dark 2',
    group: 'd3',
    kind: 'categorical',
    steps: ['#1b9e77', '#d95f02', '#7570b3', '#e7298a', '#66a61e', '#e6ab02', '#a6761d', '#666666'],
    source: D3,
    note: '深色定性色。白底上偏重、适合画细线和小点；深色背景上反而沉下去，不推荐。',
  },
  {
    id: 'd3.pastel1',
    name: 'Pastel 1',
    group: 'd3',
    kind: 'categorical',
    steps: ['#fbb4ae', '#b3cde3', '#ccebc5', '#decbe4', '#fed9a6', '#ffffcc', '#e5d8bd', '#fddaec', '#f2f2f2'],
    source: D3,
    note: '最浅的一组：当背景色块、区间底纹用。最后两档在纯白上几乎看不见，必须配描边。',
  },
  {
    id: 'd3.pastel2',
    name: 'Pastel 2',
    group: 'd3',
    kind: 'categorical',
    steps: ['#b3e2cd', '#fdcdac', '#cbd5e8', '#f4cae4', '#e6f5c9', '#fff2ae', '#f1e2cc', '#cccccc'],
    source: D3,
    note: 'Pastel 1 的冷暖平衡版：八色都在同一个明度带里，堆叠面积图铺底比 Pastel 1 稳。',
  },
  {
    id: 'd3.greys',
    name: 'Greys',
    group: 'd3',
    kind: 'linear',
    steps: ['#ffffff', '#f0f0f0', '#d9d9d9', '#bdbdbd', '#969696', '#737373', '#525252', '#252525', '#000000'],
    source: D3,
    note: 'ColorBrewer 的单色相九档（d3.schemeGreys 的 9 档）。热力、密度、贡献格子用它；两端是纯白与纯黑，当分类色会有一档消失。',
  },
  {
    id: 'mono.radix-gray',
    name: 'Radix Gray (light)',
    group: 'mono',
    kind: 'linear',
    steps: ['#fcfcfc', '#f9f9f9', '#f0f0f0', '#e8e8e8', '#e0e0e0', '#d9d9d9', '#cecece', '#bbbbbb', '#8d8d8d', '#838383', '#646464', '#202020'],
    labels: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'],
    source: RADIX,
    note: 'Radix 的十二阶中性灰（浅色）。分工固定：1–2 页面底、3–5 组件底、6–8 边框、9–10 实心块、11–12 文字。',
  },
  RADIX_GRAY_DARK,
  {
    id: 'mono.tw-neutral',
    name: 'Tailwind Neutral',
    group: 'mono',
    kind: 'linear',
    steps: ['#fafafa', '#f5f5f5', '#e5e5e5', '#d4d4d4', '#a3a3a3', '#737373', '#525252', '#404040', '#262626', '#171717', '#0a0a0a'],
    labels: ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'],
    source: TAILWIND,
    note: '纯中性，不带色相偏移。50 当页面底、500 次要文字、700–900 正文与深底——深色仪表盘截图里那五根柱子正是这套。',
  },
  {
    id: 'mono.tw-zinc',
    name: 'Tailwind Zinc',
    group: 'mono',
    kind: 'linear',
    steps: ['#fafafa', '#f4f4f5', '#e4e4e7', '#d4d4d8', '#a1a1aa', '#71717a', '#52525b', '#3f3f46', '#27272a', '#18181b', '#09090b'],
    labels: ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'],
    source: TAILWIND,
    note: '中性里掺了一点极淡的紫（阴影偏冷）。配蓝、紫、靛这类主色时比 Neutral 和谐。',
  },
  {
    id: 'mono.tw-gray',
    name: 'Tailwind Gray',
    group: 'mono',
    kind: 'linear',
    steps: ['#f9fafb', '#f3f4f6', '#e5e7eb', '#d1d5db', '#9ca3af', '#6b7280', '#4b5563', '#374151', '#1f2937', '#111827', '#030712'],
    labels: ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'],
    source: TAILWIND,
    note: '带一点点蓝的灰，文档站与后台界面最常见的一组；900 已经明显偏蓝黑。',
  },
  {
    id: 'mono.tw-stone',
    name: 'Tailwind Stone',
    group: 'mono',
    kind: 'linear',
    steps: ['#fafaf9', '#f5f5f4', '#e7e5e4', '#d6d3d1', '#a8a29e', '#78716c', '#57534e', '#44403c', '#292524', '#1c1917', '#0c0a09'],
    labels: ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'],
    source: TAILWIND,
    note: '暖灰（掺了一点橙），950 是暖黑而不是蓝黑。配橙、红、泥土色的主色最合适。',
  },
  {
    id: 'mono.carbon-gray',
    name: 'IBM Carbon Gray',
    group: 'mono',
    kind: 'linear',
    steps: ['#f4f4f4', '#e0e0e0', '#c6c6c6', '#a8a8a8', '#8d8d8d', '#6f6f6f', '#525252', '#393939', '#262626', '#161616'],
    labels: ['10', '20', '30', '40', '50', '60', '70', '80', '90', '100'],
    source: CARBON,
    note: 'IBM Carbon 的十阶灰：10 是浅色主题的页面底，100 是深色主题的页面底。台阶比 Tailwind 粗，界面里层级更少。',
  },
  {
    id: 'mono.ref-dark-5',
    name: 'Reference Dark 5',
    group: 'mono',
    kind: 'linear',
    steps: ['#d4d4d4', '#737373', '#525252', '#404040', '#262626'],
    labels: ['300', '500', '600', '700', '800'],
    source: '用户提供的截图（逐点取色）',
    note: '从一张深色仪表盘截图上量的五档柱子颜色，卡片底 #171717。五档就够表达高低，再多就分不出了。',
  },
];

// 只使用默认色或枚举色卡时，无需创建查找表。
let byId: Map<string, PaletteDef> | undefined;

/**
 * 按 id 取一张色卡。
 *
 * 找不到就抛错并列出可用的 id：静默退回某个默认色板，会让「颜色不对」变成一个查不出源头的问题。
 */
export function getPalette(id: string): PaletteDef {
  byId ??= new Map(palettes.map((def) => [def.id, def]));
  const found = byId.get(id);
  if (!found) throw new Error(`未知色卡 "${id}"。可用：${paletteIds.join('、')}`);
  return found;
}

/**
 * 从单色阶里等距取 `count` 档。
 *
 * 按**索引**取（`round(i × (n − 1) / (count − 1))`），两端一定落在首尾两档上：
 * 这样 `sampleRamp('mono.tw-neutral', 5)` 拿到的就是原系统里真实存在的五个色值，
 * 不是插值出来的近似色。分类色不走这条路——顺序是它的语义，取样等于改语义。
 */
export function sampleRamp(id: string, count: number): readonly string[] {
  const def = getPalette(id);
  if (def.kind !== 'linear') {
    throw new Error(`"${id}" 是分类色，不能取样；直接用 steps`);
  }
  if (!Number.isInteger(count) || count <= 0) return [];
  const last = def.steps.length - 1;
  if (count === 1) return [def.steps[0]];
  const picked: string[] = [];
  for (let i = 0; i < count; i += 1) picked.push(def.steps[Math.round((i * last) / (count - 1))]);
  return picked;
}
