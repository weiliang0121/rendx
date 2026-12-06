/**
 * 示例数据集中放一处。
 *
 * 折线 / 面积 / 点三页共用同一份 `lineRows`，是为了让「换 markType 只换几何」这件事看得出来：
 * 数据一样、通道一样，只有 mark 不同。
 */

// ── 柱状图 / 组合图：12 个月 ──

export interface MonthRow {
  /** 月份，类别轴的键 */
  m: string;
  /** 月度值，柱高与左轴 */
  v: number;
  /** 汇总比率，组合图里那条线，读右轴 */
  rate: number;
}

export const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
export const VALUES = [42, 68, 35, 88, 54, 72, 61, 95, 48, 77, 66, 83];

export const monthRows: MonthRow[] = MONTHS.map((m, i) => ({
  m,
  v: VALUES[i],
  rate: 12 + (i % 4) * 9 + i * 1.5,
}));

// ── 折线 / 面积 / 点图：24 个时间点，t = 8、9 连续缺值 ──

export interface SeriesRow {
  t: number;
  /** 缺值用 null，不用 0：0 是一条真实的水平线，null 才是断口 */
  v: number | null;
  s: string;
}

export const lineRows: SeriesRow[] = [];
for (let t = 0; t < 24; t += 1) {
  const wave = 50 + 30 * Math.sin((t / 23) * Math.PI * 2);
  lineRows.push({t, v: t === 8 || t === 9 ? null : Math.round(wave), s: 'alpha'});
}

// ── 横向条形图：部门人数 ──

export interface DeptRow {
  dept: string;
  n: number;
}

const DEPTS = ['研发', '设计', '市场', '运营', '客服', '财务'];
const COUNTS = [128, 36, 52, 44, 30, 18];

export const deptRows: DeptRow[] = DEPTS.map((dept, i) => ({dept, n: COUNTS[i]}));

// ── 箱线图：三个团队的评分，B 队有一个人为的高分 ──

export interface ScoreRow {
  team: string;
  score: number;
}

const SCORES: Record<string, number[]> = {
  A: [62, 68, 70, 72, 74, 76, 78, 80, 82, 84],
  B: [55, 60, 62, 64, 66, 68, 70, 72, 74, 108],
  C: [70, 72, 74, 76, 78, 80],
};

export const scoreRows: ScoreRow[] = Object.entries(SCORES).flatMap(([team, values]) => values.map(score => ({team, score})));
