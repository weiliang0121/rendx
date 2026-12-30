import { beforeEach, describe, expect, it } from 'vitest';

import { boxStats, errorStats, groupBox, groupError, groupViolin, kernelDensity, quantileSorted } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

beforeEach(() => {
  installMockCanvas();
});

// ── 箱线图的边缘分支 ──

describe('chart-plugin / box 统计的边缘分支', () => {
  it('空数组的分位数是 NaN：没有观测就没有位置可言', () => {
    // 返回 0 会冒充「最小观测就是 0」，NaN 一路传下去调用方还能判出来
    expect(Number.isNaN(quantileSorted([], 0.5))).toBe(true);
    expect(Number.isNaN(quantileSorted([], 0))).toBe(true);
    expect(Number.isNaN(quantileSorted([], 1))).toBe(true);
  });

  it('分组字段与观测字段都可以是函数，并且拿到行下标', () => {
    const rows = [
      { team: 'A', raw: 1 },
      { team: 'B', raw: 2 },
      { team: 'A', raw: 3 },
    ];
    // 字段名在数据里根本不存在：只有函数形式能取到 team / raw
    const { boxes } = groupBox(rows, { x: (row) => row.team, y: (row, index) => row.raw + index });

    expect(boxes.map((box) => box.x)).toEqual(['A', 'B']);
    // A 的观测是 1 + 0 与 3 + 2 → [1, 5]
    expect(boxes[0].count).toBe(2);
    expect(boxes[0].min).toBe(1);
    expect(boxes[0].max).toBe(5);
    expect(boxes[0].q2).toBe(3);
    // B 只有一个观测 2 + 1 = 3：那个 +1 证明下标真的传进去了
    expect(boxes[1].count).toBe(1);
    expect(boxes[1].min).toBe(3);
    expect(boxes[1].max).toBe(3);
  });

  it('类别为空的行整行跳过：它们没有类别可归', () => {
    interface Row {
      g?: string | null;
      v: number;
    }
    const rows: Row[] = [{ g: null, v: 10 }, { v: 20 }, { g: '', v: 30 }, { g: 'A', v: 40 }];
    const { boxes } = groupBox(rows, { x: 'g', y: 'v' });

    // 三个缺类别的行不建箱：否则会出现一个名叫 "null" 或 "" 的箱
    expect(boxes.map((box) => box.x)).toEqual(['A']);
    expect(boxes[0].count).toBe(1);
    expect(boxes[0].q2).toBe(40);
  });

  it('观测不是数字时该行不进值列表；一整组没有有效数值时该组不出箱', () => {
    const rows = [
      { g: 'A', v: 1 },
      { g: 'A', v: 'oops' },
      { g: 'A', v: 5 },
      { g: 'B', v: 'N/A' },
      { g: 'C', v: 2 },
    ];
    const { boxes } = groupBox(rows, { x: 'g', y: 'v' });

    // 'oops' 不进 A 的观测列表：A 只有两个观测，count 不是 3
    expect(boxes.map((box) => box.x)).toEqual(['A', 'C']);
    expect(boxes[0].count).toBe(2);
    expect(boxes[0].min).toBe(1);
    expect(boxes[0].max).toBe(5);
    // B 建过桶（数据里出现过这个类别），但一个有效观测都没有 → 不出箱：
    // 一个零宽的空箱会被读成「这组测到了一个确定值」
    expect(boxes.some((box) => box.x === 'B')).toBe(false);
    expect(boxes).toHaveLength(2);
  });

  it('五数的 min / max 一定是真实观测，不是栅栏算出来的数', () => {
    // 长尾、双峰、全部相同、小数、以及一个打散顺序的 50 个观测
    const cases: number[][] = [[1, 2, 3, 4, 5, 6, 7, 8, 9, 100], [-5, -1, 0, 0.5, 3, 3.5, 20], [2, 2, 2, 2, 2], [0.1, 0.2, 0.4, 10], Array.from({ length: 50 }, (_, i) => ((i * 37) % 50) - 25)];
    for (const values of cases) {
      const stats = boxStats(values);
      expect(stats).toBeDefined();
      if (!stats) continue;
      // 栅栏（q1 − 1.5·IQR 之类）不是观测：画到栅栏上等于编造一个数据点
      expect(values).toContain(stats.min);
      expect(values).toContain(stats.max);
      expect(stats.min).toBeLessThanOrEqual(stats.max);
      // 中位数是插值，但它的两个夹逼观测都在栅栏内，所以一定落在须里。
      // 注意不能断言 max ≥ q3：[0.1, 0.2, 0.4, 10] 的 q3 插到 2.8，而 10 是异常值 →
      // 上须停在 0.4，比 q3 小是插值的性质，不是少画了数据
      expect(stats.min).toBeLessThanOrEqual(stats.q2);
      expect(stats.max).toBeGreaterThanOrEqual(stats.q2);
      // 须之外的值恰好就是异常值，一个不多一个不少
      expect(stats.outliers).toEqual(values.filter((value) => value < stats.min || value > stats.max));
    }
  });
});

// ── 误差棒的边缘分支 ──

describe('chart-plugin / error 统计的边缘分支', () => {
  it('minmax 口径按实际极值走，与输入顺序无关', () => {
    // 首元素 5 被当成 lo 的起点：后面的 1 必须真的把它压下去
    const summary = errorStats([5, 1, 9, 7], { type: 'minmax' });
    expect(summary).toBeDefined();
    if (!summary) return;
    expect(summary.lo).toBe(1);
    expect(summary.hi).toBe(9);
    // 中心仍是均值，不是极值
    expect(summary.center).toBeCloseTo(5.5, 10);
    expect(summary.count).toBe(4);
  });

  it('分组字段与观测字段都可以是函数，并且拿到行下标', () => {
    const rows = [
      { team: 'A', raw: 1 },
      { team: 'B', raw: 2 },
      { team: 'A', raw: 3 },
    ];
    const bars = groupError(rows, { x: (row) => row.team, y: (row, index) => row.raw + index, type: 'minmax' });

    expect(bars.map((bar) => bar.x)).toEqual(['A', 'B']);
    // A 的观测是 1 + 0 与 3 + 2 → [1, 5]
    expect(bars[0].count).toBe(2);
    expect(bars[0].lo).toBe(1);
    expect(bars[0].hi).toBe(5);
    // B 只有一个观测 2 + 1 = 3：那个 +1 证明下标真的传进去了
    expect(bars[1].count).toBe(1);
    expect(bars[1].lo).toBe(3);
    expect(bars[1].hi).toBe(3);
  });

  it('类别为空的行跳过；观测不是数字的行不进值；整组没值的组不出棒', () => {
    interface Row {
      g?: string | null;
      v: number | string;
    }
    const rows: Row[] = [{ g: null, v: 10 }, { v: 20 }, { g: 'A', v: 1 }, { g: 'A', v: 'x' }, { g: 'B', v: 'N/A' }, { g: 'C', v: 5 }];
    const bars = groupError(rows, { x: 'g', y: 'v' });

    // 两个缺类别的行整行跳过，'x' 不进 A 的值列表
    expect(bars.map((bar) => bar.x)).toEqual(['A', 'C']);
    expect(bars[0].count).toBe(1);
    expect(bars[0].center).toBe(1);
    // B 建过桶但一个有效观测都没有：零宽区间会被读成「测到了一个确定值」
    expect(bars.some((bar) => bar.x === 'B')).toBe(false);
    expect(bars).toHaveLength(2);
  });
});

// ── 小提琴的边缘分支 ──

describe('chart-plugin / violin 统计的边缘分支', () => {
  it('非数字观测被跳过：密度只按有效观测算', () => {
    const withJunk = kernelDensity([1, 'x', 2, null, 3]);
    const clean = kernelDensity([1, 2, 3]);
    expect(withJunk).toBeDefined();
    expect(clean).toBeDefined();
    if (!withJunk || !clean) return;
    // 带宽走 Silverman 经验式：junk 若进了列表，σ 与 IQR 都会变
    expect(withJunk.bandwidth).toBeCloseTo(clean.bandwidth, 12);
    // 网格端点由 min / max 决定：junk 没有把它们拉走
    expect(withJunk.lo).toBeCloseTo(clean.lo, 12);
    expect(withJunk.hi).toBeCloseTo(clean.hi, 12);
  });

  it('显式带宽不是正数时返回 undefined：密度会退化成一根尖刺', () => {
    expect(kernelDensity([1, 2, 3], { bandwidth: 0 })).toBeUndefined();
    expect(kernelDensity([1, 2, 3], { bandwidth: -1 })).toBeUndefined();
    expect(kernelDensity([1, 2, 3], { bandwidth: Number.NaN })).toBeUndefined();
    // 对照：同一个正值带宽画得出来，说明返回 undefined 是因为带宽而不是数据
    expect(kernelDensity([1, 2, 3], { bandwidth: 0.5 })).toBeDefined();
  });

  it('分组字段与观测字段都可以是函数，并且拿到行下标', () => {
    const rows = [
      { team: 'A', raw: 1 },
      { team: 'B', raw: 2 },
      { team: 'A', raw: 3 },
      { team: 'A', raw: 4 },
      { team: 'B', raw: 5 },
    ];
    const { violins } = groupViolin(rows, { x: (row) => row.team, y: (row, index) => row.raw + index, bandwidth: 1 });

    expect(violins.map((violin) => violin.x)).toEqual(['A', 'B']);
    // A 的观测是 1 + 0 / 3 + 2 / 4 + 3 → [1, 5, 7]，中位数 5
    expect(violins[0].count).toBe(3);
    expect(violins[0].q2).toBe(5);
    // B 的观测是 2 + 1 / 5 + 4 → [3, 9]：下标真的传进去了，中位数是 6
    expect(violins[1].count).toBe(2);
    expect(violins[1].q2).toBe(6);
  });

  it('类别为空的行跳过；没有有效观测的组不出小提琴', () => {
    interface Row {
      team?: string | null;
      score: number | string | null;
    }
    const rows: Row[] = [{ team: null, score: 1 }, { score: 2 }, { team: 'A', score: 1 }, { team: 'A', score: 5 }, { team: 'B', score: '' }];
    const result = groupViolin(rows, { x: 'team', y: 'score', bandwidth: 1 });

    // 两个缺类别的行整行跳过；B 只有空串（没有有效观测），密度与五数都建不出来
    expect(result.violins.map((violin) => violin.x)).toEqual(['A']);
    expect(result.violins[0].count).toBe(2);
    // 只剩 A 一组，extent 就是它自己的网格端点
    const sole = kernelDensity([1, 5], { bandwidth: 1 });
    expect(sole).toBeDefined();
    if (!sole) return;
    expect(result.extent[0]).toBeCloseTo(sole.lo, 12);
    expect(result.extent[1]).toBeCloseTo(sole.hi, 12);
  });

  it('两组以上时 extent 取各组网格的并集：后一组更窄时不覆盖已有的边界', () => {
    const options = { bandwidth: 1, extend: 2 };
    const rows = [
      // wide：0..30 → 网格 [-2, 32]
      ...Array.from({ length: 4 }, (_, i) => ({ team: 'wide', score: i * 10 })),
      // narrow：100..103 → 网格 [98, 105]，下界比 wide 大、上界比 wide 大
      ...Array.from({ length: 4 }, (_, i) => ({ team: 'narrow', score: 100 + i })),
      // tiny：10..11 → 网格 [8, 13]，两个方向都在已有区间里面
      ...Array.from({ length: 2 }, (_, i) => ({ team: 'tiny', score: 10 + i })),
    ];
    const { violins, extent } = groupViolin(rows, { x: 'team', y: 'score', ...options });

    expect(violins.map((violin) => violin.x)).toEqual(['wide', 'narrow', 'tiny']);
    const wide = kernelDensity([0, 10, 20, 30], options);
    const narrow = kernelDensity([100, 101, 102, 103], options);
    const tiny = kernelDensity([10, 11], options);
    expect(wide).toBeDefined();
    expect(narrow).toBeDefined();
    expect(tiny).toBeDefined();
    if (!wide || !narrow || !tiny) return;

    // 后一组的 lo 更大：不该把已经更小的 lo 顶上去
    expect(narrow.lo).toBeGreaterThan(wide.lo);
    expect(tiny.lo).toBeGreaterThan(wide.lo);
    // 后一组的 hi 更小：同样不该把已经更大的 hi 压下来
    expect(tiny.hi).toBeLessThan(narrow.hi);
    expect(extent).toEqual([wide.lo, narrow.hi]);
    expect(extent[0]).toBeLessThan(tiny.lo);
    expect(extent[1]).toBeGreaterThan(tiny.hi);
  });

  it('没有任何可画的组时 extent 兜底成 [0, 1]：外面拿它建标度不该拿到 Infinity', () => {
    const result = groupViolin<{ team: string; score: number }>([], { x: 'team', y: 'score' });

    expect(result.violins).toEqual([]);
    expect(result.maxDensity).toBe(0);
    // lo / hi 停在 ±Infinity：不兜底的话值轴会建出一个空域
    expect(result.extent).toEqual([0, 1]);
  });
});
