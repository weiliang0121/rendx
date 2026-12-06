import {getPalette} from 'rendx-chart-plugin';

/**
 * 图表示例的配色。**值不在 TypeScript 里，在 CSS 里**（`shared/src/base.css` 的 `--chart-*`），
 * 这里只负责读一次并整理成对象。
 *
 * 为什么绕这一道：画布是 2D 上下文，不认 CSS 变量——`ctx.fillStyle = 'var(--chart-ink)'` 会画成黑色，
 * 而不会跟随主题。所以示例必须在**每次重建**时把颜色读成字面值；主题一换，示例页就用当前内容
 * 重跑一遍（见 `example/page.ts`），读完的又是新的一套值。
 *
 * 系列色不跟着主题变，这一点是有意的：颜色代表的是数据（这条线是哪个系列），
 * 不该因为界面换了个底色就把「华东」从蓝变成橙。深浅两档共用 d3 的 Tableau 10，
 * 它本来就是为「同一套色在白底和深底上都还能分辨」挑的；值来自色卡目录，不在这里再抄一份。
 */

export interface ChartTheme {
  /** 这一帧是深色还是浅色 */
  readonly dark: boolean;
  /** 画布底 */
  readonly paper: string;
  /** 绘图区浅底 */
  readonly plot: string;
  /** 绘图区边线 */
  readonly ring: string;
  /** 标题 */
  readonly ink: string;
  /** 标签 */
  readonly muted: string;
  /** 次要标签：单位、刻度以外的注 */
  readonly faint: string;
  /** 网格线 */
  readonly grid: string;
  /** 轴线 */
  readonly axis: string;
  /** 悬停与选中底 */
  readonly hilite: string;
  /** 系列色，10 个；用完从头取（`C.series[i % C.series.length]`） */
  readonly series: readonly string[];
  /**
   * 指南（轴 / 网格 / 图例）的颜色，已经是插件的选项形状：
   * `{type: 'axis', axis: 'x', ...C.guide.axis}`。
   *
   * 插件的 guide 默认色是按白底挑的，深色画布上会糊掉；而 guide 的颜色是一个个具名选项
   * （`line.color`、`label.fill`、`stroke`…），没法用一个 CSS 变量顶替，只好凑成组让示例展开。
   */
  readonly guide: {
    readonly axis: {readonly line: {readonly color: string}; readonly label: {readonly fill: string}; readonly title: {readonly fill: string}};
    readonly grid: {readonly stroke: string};
    readonly legend: {readonly label: {readonly fill: string}; readonly title: {readonly fill: string}};
  };
}

/** 读不到 CSS（单测里没有样式表、或变量名写错）时的兜底：浅色那一套 */
const FALLBACK: Omit<ChartTheme, 'dark' | 'series' | 'guide'> = {
  paper: '#fff',
  plot: '#f7f9fc',
  ring: '#e3e8ef',
  ink: '#0f172a',
  muted: '#56606d',
  faint: '#98a2b3',
  grid: '#e9edf3',
  axis: '#b6bec9',
  hilite: '#eef1f6',
};

const SERIES: readonly string[] = getPalette('d3.tableau10').steps;

function read(name: string, fallback: string): string {
  if (typeof getComputedStyle !== 'function') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value === '' ? fallback : value;
}

/**
 * 当前主题的图表配色。每次调用都重新读 CSS——不要在模块顶层存一份，
 * 那份会在切主题之后变成旧值。
 */
export function chartTheme(): ChartTheme {
  const dark = document.documentElement.classList.contains('dark');
  return {
    dark,
    paper: read('--chart-paper', FALLBACK.paper),
    plot: read('--chart-plot', FALLBACK.plot),
    ring: read('--chart-ring', FALLBACK.ring),
    ink: read('--chart-ink', FALLBACK.ink),
    muted: read('--chart-muted', FALLBACK.muted),
    faint: read('--chart-faint', FALLBACK.faint),
    grid: read('--chart-grid', FALLBACK.grid),
    axis: read('--chart-axis', FALLBACK.axis),
    hilite: read('--chart-hilite', FALLBACK.hilite),
    series: SERIES,
    guide: {
      axis: {line: {color: read('--chart-axis', FALLBACK.axis)}, label: {fill: read('--chart-muted', FALLBACK.muted)}, title: {fill: read('--chart-ink', FALLBACK.ink)}},
      grid: {stroke: read('--chart-grid', FALLBACK.grid)},
      legend: {label: {fill: read('--chart-muted', FALLBACK.muted)}, title: {fill: read('--chart-ink', FALLBACK.ink)}},
    },
  };
}
