import { describe, expect, it } from 'vitest';
import { Path } from '@weiliang0121/rendx-path';
import { createArc, createRing, createSector, createSectorNormal, createSectorRounded } from '../src/main';
import type { SectorOptions } from '../src/main';

interface Cmd {
  cmd: string;
  nums: number[];
}

/**
 * 把 path 拆成 [{cmd, nums}]。
 *
 * 不直接比字符串：这些形状要算三角函数，`cos(π/2)` 是 6.1e-17 而不是 0，
 * 十进制写法取决于浮点舍入。按命令结构 + 数值近似比，既精确又不会因为
 * 最后一位不同而误报。
 */
const parse = (d: string): Cmd[] =>
  d
    .trim()
    .split(/\s+(?=[A-Za-z])/)
    .filter(Boolean)
    .map((segment) => {
      const cmd = segment[0];
      const rest = segment.slice(1).trim();
      return { cmd, nums: rest === '' ? [] : rest.split(/\s+/).map(Number) };
    });

const cmdsOf = (fn: (path: Path) => void) => {
  const path = new Path();
  fn(path);
  return parse(path.toString());
};

const letters = (cmds: Cmd[]) => cmds.map((c) => c.cmd);
/** 所有 A 命令的 rx（圆角半径或主弧半径），按出现顺序 */
const radii = (cmds: Cmd[]) => cmds.filter((c) => c.cmd === 'A').map((c) => c.nums[0]);

describe('createArc', () => {
  it('四分之一弧：端点按角度落在圆上，不需要 largeArc', () => {
    const c = cmdsOf((p) => createArc(p, { cx: 100, cy: 100, r: 50, startAngle: 0, endAngle: Math.PI / 2, radius: 1 }));

    expect(letters(c)).toEqual(['M', 'A']);
    expect(c[0].nums[0]).toBeCloseTo(150, 10);
    expect(c[0].nums[1]).toBeCloseTo(100, 10);
    // rx ry angle largeArc sweep
    expect(c[1].nums.slice(0, 5)).toEqual([50, 50, 0, 0, 1]);
    expect(c[1].nums[5]).toBeCloseTo(100, 10);
    expect(c[1].nums[6]).toBeCloseTo(150, 10);
  });

  it('跨度超过 π 时 largeArcFlag 置 1', () => {
    const quarter = cmdsOf((p) => createArc(p, { cx: 0, cy: 0, r: 10, startAngle: 0, endAngle: Math.PI / 2, radius: 1 }));
    const threeQuarter = cmdsOf((p) => createArc(p, { cx: 0, cy: 0, r: 10, startAngle: 0, endAngle: (3 * Math.PI) / 2, radius: 1 }));

    expect(quarter[1].nums[3]).toBe(0);
    expect(threeQuarter[1].nums[3]).toBe(1);
  });

  it('跨度达到 2π 时退化成整圆，半径按 radius 比例缩', () => {
    const c = cmdsOf((p) => createArc(p, { cx: 100, cy: 100, r: 50, startAngle: 0, endAngle: Math.PI * 2, radius: 0.5 }));

    // 整圆是两段半圆而不是一条 A：起终点重合的弧在 SVG 里被当成零长度
    expect(letters(c)).toEqual(['M', 'A', 'A', 'Z']);
    expect(c[1].nums.slice(0, 2)).toEqual([25, 25]);
    expect(c[2].nums.slice(0, 2)).toEqual([25, 25]);
  });

  it('radius 只缩放半径，不改变圆心', () => {
    const c = cmdsOf((p) => createArc(p, { cx: 100, cy: 100, r: 50, startAngle: 0, endAngle: Math.PI / 2, radius: 0.25 }));

    expect(c[0].nums[0]).toBeCloseTo(112.5, 10);
    expect(c[0].nums[1]).toBeCloseTo(100, 10);
    expect(c[1].nums[0]).toBeCloseTo(12.5, 10);
  });
});

describe('createRing', () => {
  it('两条闭合子路径组成环，外圈与内圈半径分开', () => {
    const c = cmdsOf((p) => createRing(p, { cx: 100, cy: 100, r: 50, innerRadius: 0.5, outerRadius: 1 }));

    expect(letters(c)).toEqual(['M', 'A', 'L', 'A', 'Z', 'M', 'A', 'L', 'A', 'Z']);
    expect(radii(c)).toEqual([50, 25, 25, 50]);
    // 外圈从正上方开始
    expect(c[0].nums).toEqual([100, 50]);
    expect(c[5].nums).toEqual([100, 75]);
  });

  it('内半径为 0 时两段弧退化为同一个点', () => {
    const c = cmdsOf((p) => createRing(p, { cx: 0, cy: 0, r: 10, innerRadius: 0, outerRadius: 1 }));

    expect(letters(c)).toEqual(['M', 'A', 'L', 'A', 'Z', 'M', 'A', 'L', 'A', 'Z']);
    expect(radii(c)).toEqual([10, 0, 0, 10]);
  });
});

describe('createSectorNormal', () => {
  const base = { cx: 100, cy: 100, r: 50, startAngle: 0, endAngle: Math.PI / 2, innerRadius: 0, outerRadius: 1 };

  it('内半径为 0 时收在圆心', () => {
    const c = cmdsOf((p) => createSectorNormal(p, base));

    expect(letters(c)).toEqual(['M', 'A', 'L', 'Z']);
    expect(c[2].nums).toEqual([100, 100]);
  });

  it('内半径大于 0 时有两段弧，内弧反向绕回来', () => {
    const c = cmdsOf((p) => createSectorNormal(p, { ...base, innerRadius: 0.5 }));

    expect(letters(c)).toEqual(['M', 'A', 'L', 'A', 'Z']);
    expect(radii(c)).toEqual([50, 25]);
    // 外弧 sweep=1（顺时针），内弧 sweep=0（逆时针），否则环孔会被填上
    expect(c[1].nums[4]).toBe(1);
    expect(c[3].nums[4]).toBe(0);
  });

  it('跨度超过 π 时两段弧都用 largeArcFlag=1', () => {
    const c = cmdsOf((p) => createSectorNormal(p, { ...base, endAngle: (3 * Math.PI) / 2, innerRadius: 0.5 }));

    expect(c[1].nums[3]).toBe(1);
    expect(c[3].nums[3]).toBe(1);
  });

  it('整圆交给 createRing', () => {
    const c = cmdsOf((p) => createSectorNormal(p, { ...base, endAngle: Math.PI * 2, innerRadius: 0.5 }));

    expect(letters(c)).toEqual(['M', 'A', 'L', 'A', 'Z', 'M', 'A', 'L', 'A', 'Z']);
  });
});

describe('createSector 分发', () => {
  const spec = (): SectorOptions => ({
    cx: 100,
    cy: 100,
    r: 50,
    startAngle: 0,
    endAngle: Math.PI / 2,
    innerRadius: 0.5,
    outerRadius: 1,
    padAngle: 0.2,
  });

  it('padAngle 由两边各让一半', () => {
    const padded = cmdsOf((p) => createSector(p, spec()));
    const manual = cmdsOf((p) => createSectorNormal(p, { cx: 100, cy: 100, r: 50, startAngle: 0.1, endAngle: Math.PI / 2 - 0.1, innerRadius: 0.5, outerRadius: 1 }));

    expect(padded.map((c) => c.nums.map((n) => (Number.isFinite(n) ? Number(n.toFixed(9)) : n)))).toEqual(manual.map((c) => c.nums.map((n) => (Number.isFinite(n) ? Number(n.toFixed(9)) : n))));
  });

  it('去掉 padAngle 后宽度不足 1e-4 就什么都不画', () => {
    const path = new Path();
    createSector(path, { ...spec(), startAngle: 0, endAngle: 0.05, padAngle: 0.05 });

    expect(path.toString()).toBe('');
  });

  it('改写调用方 options 是旧行为，现在不改', () => {
    // 之前是 options.startAngle = start + pad/2 写回：调用方把一个 spec 复用两次
    // （引擎的 SectorShape 每次 build 都传新对象，所以只在直接调用时暴露）
    // 第二次进来角度已经缩过一次，缝隙越画越大
    const options = spec();
    const first = cmdsOf((p) => createSector(p, options));
    const second = cmdsOf((p) => createSector(p, options));

    expect(options.startAngle).toBe(0);
    expect(options.endAngle).toBe(Math.PI / 2);
    expect(second).toEqual(first);
  });

  it('rc 为 0 时仍走直角路径', () => {
    const plain = cmdsOf((p) => createSector(p, { ...spec(), padAngle: 0 }));
    const zeroRounded = cmdsOf((p) => createSector(p, { ...spec(), padAngle: 0, rc: 0 }));

    expect(zeroRounded).toEqual(plain);
    expect(letters(zeroRounded)).toEqual(['M', 'A', 'L', 'A', 'Z']);
  });
});

describe('createSectorRounded', () => {
  const base = { cx: 100, cy: 100, r: 100, startAngle: 0, endAngle: Math.PI / 2, innerRadius: 0, outerRadius: 1 };

  it('内半径为 0 时圆外弧两端，径向照直走到圆心', () => {
    const c = cmdsOf((p) => createSectorRounded(p, { ...base, rc: 8 }));

    expect(letters(c)).toEqual(['M', 'A', 'A', 'A', 'L', 'Z']);
    // 外弧两端各一段圆角，中间是主弧；圆心那头没有角可圆
    expect(radii(c)).toEqual([8, 100, 8]);
    expect(c[4].nums).toEqual([100, 100]);
  });

  it('环孔四个角都圆，顺序是两个外角夹外弧、两个内角夹内弧', () => {
    const c = cmdsOf((p) => createSectorRounded(p, { ...base, innerRadius: 0.5, rc: 8 }));

    expect(letters(c)).toEqual(['M', 'A', 'A', 'A', 'L', 'A', 'A', 'A', 'Z']);
    expect(radii(c)).toEqual([8, 100, 8, 8, 50, 8]);
  });

  it('圆角超过径向厚度的一半就收缩，不会把扇形压成橄榄形', () => {
    // dr = r1 - r0 = 50，下限是 25；四个角共用一个上限
    const c = cmdsOf((p) => createSectorRounded(p, { ...base, innerRadius: 0.5, rc: 999 }));
    const corners = radii(c).filter((r) => r !== 100 && r !== 50);

    expect(corners).toEqual([25, 25, 25, 25]);
  });

  it('四元素数组按 [outerLeft, innerLeft, outerRight, innerRight] 取值', () => {
    const c = cmdsOf((p) => createSectorRounded(p, { ...base, innerRadius: 0.5, rc: [6, 4, 10, 8] }));

    expect(radii(c)).toEqual([6, 100, 10, 8, 50, 4]);
  });

  it('负圆角被夹到 0（等价于直角）', () => {
    const c = cmdsOf((p) => createSectorRounded(p, { ...base, innerRadius: 0.5, rc: -5 }));

    expect(radii(c).filter((r) => r !== 100 && r !== 50)).toEqual([0, 0, 0, 0]);
  });

  it('整圆没有角，交给 createRing', () => {
    const c = cmdsOf((p) => createSectorRounded(p, { ...base, endAngle: Math.PI * 2, innerRadius: 0.5, rc: 8 }));

    expect(letters(c)).toEqual(['M', 'A', 'L', 'A', 'Z', 'M', 'A', 'L', 'A', 'Z']);
  });

  it('角度宽度为 0 时不画', () => {
    const path = new Path();
    createSectorRounded(path, { ...base, endAngle: 0, rc: 8 });

    expect(path.toString()).toBe('');
  });

  it('跨度超过半圈时主弧用 largeArcFlag=1，圆角让出的角度也扣掉', () => {
    const c = cmdsOf((p) => createSectorRounded(p, { ...base, endAngle: (3 * Math.PI) / 2, innerRadius: 0.5, rc: 8 }));
    const outer = c[2].nums;

    expect(outer[0]).toBe(100);
    expect(outer[3]).toBe(1);
  });
});
