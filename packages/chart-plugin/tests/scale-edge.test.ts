import { afterEach, describe, expect, it, vi } from 'vitest';

import { bandScale, channelDomain, channelType, defaultSeries, domainRange, getPalette, Join, linearScale, logScale, niceLinear, ordinalScale, polar, powScale, sequentialScale, SERIES_PALETTE, timeScale, unionDomain } from '../src/main';
import { defaultDpr } from '../src/internal/dpr';

import type { Scale } from '../src/main';

/**
 * 标度 / 通道 / 节点池 / 色卡 / dpr / 极坐标的**边缘分支**。
 *
 * 这些行不是「主路径没测」，而是「只有特定输入才走得到」：空域、递减域、指数为 1、
 * 负域变换、非有限值、负容量……每一条都靠一次真实调用去断言结果，
 * 注释写清为什么是这个值——否则下一次有人「顺手化简」时看不出这里钉的是什么。
 *
 * 全部是纯函数：不需要画布，也不装 App。
 */

const iso = (value: Date) => value.toISOString();

// ── 色卡 mock：让 getPalette 交回一张「档位名被改过」或「根本没有 labels」的卡 ──
// `palette/series.ts` 靠 labels 查档，卡一旦缺档就必须抛错（静默退回默认色会让颜色不对查不出源头）。
// mock 只替换 getPalette，其余导出照旧走真实实现——本文件别的用例还要用真的色卡。
const paletteCard = vi.hoisted(() => ({ labels: undefined as readonly string[] | 'missing' | undefined }));

vi.mock('../src/palette/palettes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/palette/palettes')>();
  return {
    ...actual,
    getPalette: (id: string) => {
      const def = actual.getPalette(id);
      if (paletteCard.labels === undefined) return def;
      // 'missing' 模拟「这张卡压根没有档位名」（例如换成一张只有色值的卡）
      return { ...def, labels: paletteCard.labels === 'missing' ? undefined : paletteCard.labels };
    },
  };
});

afterEach(() => {
  paletteCard.labels = undefined;
  // 动态 import 的模块要重新求值，下一次断言才看得到新的色卡
  vi.resetModules();
  vi.unstubAllGlobals();
});

describe('scale / band：空域', () => {
  it('空 domain 的 invert 对任何像素都 undefined，不假装落到第 0 格', () => {
    const scale = bandScale({ domain: [], range: [0, 100] });

    // 没有类别就没有「离谁最近」：夹到首尾会读到 domain[0]（undefined），
    // 看起来像命中了某个不存在的类别，命中判定会跟着出错
    expect(scale.invert(0)).toBeUndefined();
    expect(scale.invert(50)).toBeUndefined();
    expect(scale.invert(-1000)).toBeUndefined();
    expect(scale.invert(1e6)).toBeUndefined();
    // map 同样没有落点
    expect(Number.isNaN(scale.map('a'))).toBe(true);
    expect(scale.domain).toEqual([]);
  });
});

describe('scale / continuous：取整与不可用变换', () => {
  it('递减域取整后仍然递减，两个端点各自向外扩到整数', () => {
    // niceLinear 把 [97, 3] 交给 nice(3, 97) 算完再翻回来：不翻的话 domain 变成递增，
    // 递减轴的刻度会跟像素方向打架（轴上的 0 跑到顶端）
    expect([...niceLinear([97, 3], 5)]).toEqual([100, 0]);

    const nice = linearScale({ domain: [97, 3], range: [0, 100] }).nice!(5);
    const domain = [...nice.domain] as [number, number];
    expect(domain).toEqual([100, 0]);
    expect(domain[0]).toBeGreaterThanOrEqual(97); // 上端向外
    expect(domain[1]).toBeLessThanOrEqual(3); // 下端向外
    expect(Number.isInteger(domain[0]) && Number.isInteger(domain[1])).toBe(true);
    // 方向没翻：值越大像素越小
    expect(nice.map(100)).toBe(0);
    expect(nice.map(0)).toBe(100);
  });

  it('域进了变换之后不可用（对数域混号）时 invert 给 NaN，不抛错也不给 0', () => {
    const broken = logScale({ domain: [-1, 1], range: [0, 100] });

    // Math.log(-1) 是 NaN → t0/t1 不有限，反解无从谈起。给 0 会被下游当成「真实的下界」画出来
    expect(Number.isNaN(Number(broken.invert(50)))).toBe(true);
    expect(Number.isNaN(broken.map(-1))).toBe(true);
  });
});

describe('scale / ordinal：反查与循环取用', () => {
  it('invert 收到 range 里没有的值返回 undefined，不从 domain 里随便挑一个', () => {
    const scale = ordinalScale({ domain: ['a', 'b'], range: ['red', 'green'] });

    expect(scale.invert('blue')).toBeUndefined();
    expect(scale.invert('red')).toBe('a');
    expect(scale.invert('green')).toBe('b');
  });

  it('range 与 domain 不等长时两边都按取模循环，不会读成 undefined', () => {
    // range 短：apply 循环取用（2 % 1）
    const short = ordinalScale({ domain: ['a', 'b', 'c'], range: ['red'] });
    expect(short.apply('c')).toBe('red');
    expect(short.invert('red')).toBe('a'); // 0 % 3

    // range 长：invert 也要绕回来（2 % 2），否则第 3 个色值反查成 undefined
    const long = ordinalScale({ domain: ['a', 'b'], range: ['r', 'g', 'b'] });
    expect(long.invert('b')).toBe('a');
  });
});

describe('scale / pow：exponent 为 1 时不挂变换', () => {
  it('1 次幂就是线性映射，2 次幂把中值压到四分之一处', () => {
    const one = powScale({ domain: [0, 100], range: [0, 100], exponent: 1 });
    const two = powScale({ domain: [0, 100], range: [0, 100], exponent: 2 });

    // 不挂变换 = 与 linearScale 同值；挂上 pow 即使指数是 1 也要过一次 Math.pow，语义上等于没做
    expect(one.map(50)).toBe(50);
    expect(one.map(25)).toBe(25);
    expect(two.map(50)).toBe(25); // (50/100)^2
    expect(two.map(25)).toBe(6.25); // (25/100)^2
    // 反解同像素给不同值：25px 在 1 次幂下是 25，在 2 次幂下是面积的平方根 50
    expect(Number(one.invert(25))).toBe(25);
    expect(Number(two.invert(25))).toBe(50);
    // 变换只影响映射，不影响刻度：轴上的读数仍是原始值
    expect(one.ticks!(4)).toEqual(two.ticks!(4));
  });
});

describe('scale / sequential：非法值与退化域', () => {
  const ramp = (t: number) => Math.round(t * 255);

  it('非有限值 normalize 出 NaN、apply 出 undefined', () => {
    const scale = sequentialScale({ domain: [0, 100], interpolator: ramp });

    expect(scale.normalize('abc')).toBeNaN();
    expect(scale.normalize(Number.POSITIVE_INFINITY)).toBeNaN();
    // undefined 必须比 0 更早被拦下：Number(undefined) 是 NaN，Number(null) 才是 0
    expect(scale.apply('abc')).toBeUndefined();
    expect(scale.apply(undefined)).toBeUndefined();
    expect(scale.normalize(0)).toBe(0);
  });

  it('零宽域固定在 t = 0.5，既不给 0 也不给 NaN', () => {
    const flat = sequentialScale({ domain: [5, 5], interpolator: (t) => t * 100 });

    // 单值数据贴在端点会像画错，落在中间更合常理（与 linearScale 的退化域同口径）：
    // normalize 给的是 t，插值才把它变成 50
    expect(flat.normalize(999)).toBe(0.5);
    expect(flat.apply(-1e9)).toBe(50);
    // 跨到无穷的域同样没有宽度
    expect(sequentialScale({ domain: [0, Number.POSITIVE_INFINITY], interpolator: (t) => t }).normalize(1)).toBe(0.5);
  });

  it('clamp 夹到 [0, 1]，不 clamp 时照常外推', () => {
    const clamped = sequentialScale({ domain: [0, 100], interpolator: (t) => t, clamp: true });

    expect(clamped.normalize(-20)).toBe(0);
    expect(clamped.normalize(140)).toBe(1);
    expect(clamped.apply(140)).toBe(1);
    expect(sequentialScale({ domain: [0, 100], interpolator: (t) => t }).normalize(150)).toBe(1.5);
  });
});

describe('scale / log：负域、倍数分支与幂次取整', () => {
  it('负域的变换参与 map 与 invert：[-100, -1] 单调且端点对齐 range', () => {
    const scale = logScale({ domain: [-100, -1], range: [0, 100] });

    expect(scale.map(-100)).toBe(0);
    expect(scale.map(-1)).toBe(100);
    // 中间是 -10：幅值差一个数量级，正好落在 50
    expect(scale.map(-10)).toBeCloseTo(50, 10);
    expect(scale.map(-100)).toBeLessThan(scale.map(-10));
    expect(scale.map(-10)).toBeLessThan(scale.map(-1));
    // 反解走负域那支（-exp(-y)）：没有它这个像素只能得到 NaN
    expect(Number(scale.invert(50))).toBeCloseTo(-10, 10);
    expect(Number(scale.invert(0))).toBeCloseTo(-100, 10);
  });

  it('负域的 nice 向外扩，不会塌成零宽域', () => {
    const nice = logScale({ domain: [-90, -2], range: [0, 100] }).nice!();
    const [lo, hi] = nice.domain as [number, number];

    // 曾经这里是 [-10, -10]：取整方向没跟着符号翻，域宽度 0，所有点都落在中间
    expect([lo, hi]).toEqual([-100, -1]);
    expect(hi - lo).toBe(99);
    expect(nice.map(-100)).toBe(0);
    expect(nice.map(-1)).toBe(100);
  });

  it('下界不是 base 整数次幂时跳过小于 u 的倍数（[20, 500] 里没有 10）', () => {
    const ticks = logScale({ domain: [20, 500], range: [0, 100], base: 10 }).ticks!(10) as number[];

    // p = 1 时 m = 1 给出 10 < 20 → 必须 continue，否则轴上会多一个域外的刻度；
    // m = 6 起超过 500 → break，900 / 1000 都不出现
    expect(ticks).toEqual([20, 30, 40, 50, 60, 70, 80, 90, 100, 200, 300, 400, 500]);
  });

  it('跨 1 的窄域按 1..base-1 的倍数逐个给出（负幂次那支）', () => {
    const ticks = logScale({ domain: [0.02, 5], range: [0, 100], base: 10 }).ticks!(6) as number[];

    // p 从 -2 起：0.01 < 0.02 被跳过，0.02 起逐档给到 0.09，再 0.1..0.9、1..5
    expect(ticks.slice(0, 4)).toEqual([0.02, 0.03, 0.04, 0.05]);
    expect(ticks.at(-1)).toBe(5);
    expect(ticks.length).toBe(22); // 八档 + 九档 + 五档
  });

  it('端点为 0 或无穷时，幂次取整把 0 原样留着、把无穷传下去', () => {
    // 0 既不算「正」也不算「负」：取整必须直接给 0，否则 log10(0) 的 -Infinity 会进 domain
    expect([...logScale({ domain: [0, 100], range: [0, 100] }).nice!().domain]).toEqual([0, 100]);
    expect([...logScale({ domain: [0, 0], range: [0, 100] }).nice!().domain]).toEqual([0, 0]);

    // 无穷端点的幂次仍是无穷：pows(Infinity) 若落成 0 或 NaN，开区间域会被悄悄收窄
    const open = logScale({ domain: [1, Number.POSITIVE_INFINITY], range: [0, 100] }).nice!().domain as [number, number];
    expect(open[0]).toBe(1);
    expect(open[1]).toBe(Number.POSITIVE_INFINITY);
  });

  it('宽跨度时负幂次的位置落到 0：powOf 对负指数返回 0 的现行口径', () => {
    // 0.001 → 1e6 跨 9 个数量级，count 6 让「跨度小于 count」不成立，于是走 linearTicks 再取幂，
    // 幂次里出现 -2。base 10 的 powOf 对负指数给 0（不是 1e-2），所以这里冒出一个 0 刻度：
    // 0 在对数域里没有位置（map 给 NaN），轴上会被 guideTicks 丢掉。见报告里标出的疑点。
    const scale = logScale({ domain: [0.001, 1e6], range: [0, 100] });
    const ticks = scale.ticks!(6) as number[];

    expect(ticks).toEqual([0, 1, 100, 10000, 1000000]);
    expect(Number.isNaN(scale.map(ticks[0]))).toBe(true);
  });
});

describe('scale / time：递减域取整、非法端点与 Date 刻度', () => {
  it('递减域 nice 后仍是递减域：起点 ceil、终点 floor', () => {
    const scale = timeScale({ domain: [new Date('2024-11-20T13:45:00.000Z'), new Date('2024-01-15T07:21:00.000Z')], range: [0, 1] });
    const nice = scale.nice!();
    const [from, to] = nice.domain as [Date, Date];

    // 跨度约 10 个月 → 月间隔；递减域只能「起点往上、终点往下」才包得住原域
    expect(iso(from)).toBe('2024-12-01T00:00:00.000Z');
    expect(iso(to)).toBe('2024-01-01T00:00:00.000Z');
    expect(from.getTime()).toBeGreaterThan(to.getTime());
    // 取整后的标度按新域映射，方向没被翻过来
    expect(nice.map(new Date('2024-12-01T00:00:00.000Z'))).toBe(0);
    expect(nice.map(new Date('2024-01-01T00:00:00.000Z'))).toBe(1);
  });

  it('timeTickInterval 给不出间隔时 nice 原样返回自身，不重建标度', () => {
    // 端点之一是无穷：|stop - start| 不有限，选不出粒度
    const scale = timeScale({ domain: [Date.UTC(2024, 0, 1), Number.POSITIVE_INFINITY], range: [0, 1] });

    expect(scale.nice!()).toBe(scale);
    // new Date(Infinity) 是 Invalid Date：域照原样留着，不会悄悄换成一个能算的域
    expect(Number.isNaN((scale.domain[1] as Date).getTime())).toBe(true);
  });

  it('ticks 返回 Date 而不是时间戳，且首尾都包含', () => {
    const scale = timeScale({ domain: [new Date('2024-01-01T00:00:00.000Z'), new Date('2024-01-08T00:00:00.000Z')], range: [0, 100] });
    const ticks = scale.ticks!(7);

    expect(ticks.every((value) => value instanceof Date)).toBe(true);
    expect(ticks.map((value) => iso(value as Date))).toEqual(['2024-01-01T00:00:00.000Z', '2024-01-02T00:00:00.000Z', '2024-01-03T00:00:00.000Z', '2024-01-04T00:00:00.000Z', '2024-01-05T00:00:00.000Z', '2024-01-06T00:00:00.000Z', '2024-01-07T00:00:00.000Z', '2024-01-08T00:00:00.000Z']);
  });

  it('域端点直接给时间戳（不包 Date）也认：对外仍是 Date', () => {
    const scale = timeScale({ domain: [Date.UTC(2024, 0, 1), Date.UTC(2024, 1, 1)], range: [0, 1] });

    expect(scale.domain[0]).toBeInstanceOf(Date);
    expect((scale.domain[0] as Date).getTime()).toBe(Date.UTC(2024, 0, 1));
    // 1 月有 31 天：16 日中午正好是一半
    expect(scale.map(Date.UTC(2024, 0, 16, 12))).toBeCloseTo(0.5, 6);
  });
});

describe('channel / 类型推断与域的边界', () => {
  /** 既没有 bandwidth 也没有 ticks 的自建标度：类型判定只能退回扫数据 */
  const bare: Scale = { domain: [0, 1], range: [0, 1], map: (value) => Number(value), invert: (pixel) => pixel };

  it('标度既无 bandwidth 也无 ticks 时，类型判定退回扫数据', () => {
    // 有带宽算类别、有 ticks 算连续，两条都不成立时只能看数据本身是数还是字
    expect(channelType({ field: 'v', scale: bare }, [{ v: 1 }, { v: 2 }])).toBe('continuous');
    expect(channelType({ field: 'm', scale: bare }, [{ m: 'a' }, { m: 'b' }])).toBe('ordinal');
  });

  it('类别通道里的 null 被跳过，全 null 时整个域是 undefined', () => {
    expect(channelDomain({ field: 'm' }, [{ m: 'a' }, { m: null }, { m: 'b' }])).toEqual({ type: 'ordinal', keys: ['a', 'b'] });
    // 一个有效 key 都没有时返回 undefined：调用方据此跳过这支标度，而不是画一条空轴
    expect(channelDomain({ field: 'm', type: 'ordinal' }, [{ m: null }, { m: null }])).toBeUndefined();
  });

  it('baseline 大于数据最大值时把域上界撑到 baseline（反过来撑下界）', () => {
    // 不撑的话基线落在域外，柱底跑到 plot 外面
    expect(channelDomain({ field: 'v', baseline: 100 }, [{ v: 10 }, { v: 20 }])).toEqual({ type: 'continuous', min: 10, max: 100, count: 2 });
    expect(channelDomain({ field: 'v', baseline: -5 }, [{ v: 10 }, { v: 20 }])).toEqual({ type: 'continuous', min: -5, max: 20, count: 2 });
  });

  it('unionDomain 里后一个域的 min 更大时不更新：以更小的那个为准', () => {
    const merged = unionDomain([
      { type: 'continuous', min: 0, max: 10, count: 2 },
      { type: 'continuous', min: 3, max: 20, count: 3 },
    ]);

    expect(merged).toEqual({ type: 'continuous', min: 0, max: 20, count: 5 });
  });

  it('domainRange 对类别域给 0 到 len − 1，单类别退回 0 到 1', () => {
    expect(domainRange({ type: 'ordinal', keys: ['a', 'b', 'c'] })).toEqual([0, 2]);
    // 只有一个类别时除数不能是 0：退回 [0, 1]，由标度自己把单点居中
    expect(domainRange({ type: 'ordinal', keys: ['a'] })).toEqual([0, 1]);
  });
});

describe('join / 池容量', () => {
  it('maxParked 可以读回，setMaxParked 把负数夹到 0', () => {
    const join = new Join<string>();

    expect(join.maxParked).toBe(Number.POSITIVE_INFINITY);
    expect(join.setMaxParked(5).maxParked).toBe(5);
    expect(join.setMaxParked(-3).maxParked).toBe(0);
  });

  it('构造函数收到负容量：池子被清空，淘汰顺序就是停放顺序', () => {
    const join = new Join<string>({ maxParked: -1 });
    // 构造不夹取（只有 setMaxParked 夹），所以负容量能原样进来
    expect(join.maxParked).toBe(-1);

    join.compare(['a', 'b', 'c'], () => true);
    const result = join.compare([], () => true);

    expect(result.park).toEqual(['a', 'b', 'c']);
    // 空池（size 0）也算超容（0 > -1），于是 next() 直接 done —— 没有这条 break 就是死循环。
    // 淘汰顺序与停放顺序一致：先停的先销毁。
    expect(result.remove).toEqual(['a', 'b', 'c']);
    expect(join.parkedCount).toBe(0);
    // 之后还能正常比对：循环真的退出了
    expect(join.compare(['d'], () => true).enter).toEqual(['d']);
  });
});

describe('palette / 默认系列色', () => {
  it('dark 与 light 各取卡上的七档，顺序是「离纸色由远到近」', () => {
    // 值就是 mono.radix-gray-dark 的原值：没有插值，也没有往卡外调色
    expect(defaultSeries('dark')).toEqual(['#eeeeee', '#b4b4b4', '#7b7b7b', '#6e6e6e', '#606060', '#484848', '#3a3a3a']);
    expect(defaultSeries('light')).toEqual(['#111111', '#2a2a2a', '#3a3a3a', '#484848', '#606060', '#7b7b7b', '#b4b4b4']);
    // 缺省是深色
    expect(defaultSeries()).toEqual(defaultSeries('dark'));
    const card = getPalette(SERIES_PALETTE);
    expect(defaultSeries('dark')[0]).toBe(card.steps[card.labels!.indexOf('12')]);
  });

  it('卡上根本没有 labels：import 时就抛错，不会静默画一列默认色', async () => {
    paletteCard.labels = 'missing';
    vi.resetModules();

    // DEFAULT_MARK_COLOR 在模块求值时就算出来：抛错发生在 import 那一刻。
    // 没有 labels 时 indexOf 无从谈起（走 `?? -1`），同样要当成「找不到档位」而不是第 0 档
    await expect(import('../src/palette/series')).rejects.toThrow('没有第 10 档');
  });

  it('只缺系列色那几档：模块能加载，取系列色时才抛错', async () => {
    // 够算默认填充/描边，不够算七档系列色
    paletteCard.labels = ['10', '7'];
    vi.resetModules();
    const fresh = await import('../src/palette/series');

    // mock 只换了档位名、没换 steps：'10' 落到第 0 档、'7' 落到第 1 档
    expect(fresh.DEFAULT_MARK_COLOR).toBe('#111111');
    expect(fresh.DEFAULT_OUTLINE_COLOR).toBe('#191919');
    expect(() => fresh.defaultSeries('dark')).toThrow('没有第 12 档');
    expect(() => fresh.defaultSeries('light')).toThrow('没有第 1 档');
  });

  it('卡在运行期才丢 labels：defaultSeries 每次重查，于是也在取色时抛错', async () => {
    vi.resetModules();
    const fresh = await import('../src/palette/series'); // 真卡：import 正常
    paletteCard.labels = 'missing';

    // 与 DEFAULT_MARK_COLOR 不同，defaultSeries 是每次调用才查卡：丢档的卡要当场报错，
    // 而不是返回一列 undefined（那会变成透明节点，看起来像“数据没了”）
    expect(() => fresh.defaultSeries('dark')).toThrow('没有第 12 档');
  });
});

describe('internal / dpr', () => {
  it('devicePixelRatio 为非正数、NaN 或非数字时退回 1', () => {
    vi.stubGlobal('devicePixelRatio', 2);
    expect(defaultDpr()).toBe(2);

    // 0 / 负数 / NaN 会把「设备像素里的间距」算成 0 或负，后面所有可表达性判定跟着崩
    vi.stubGlobal('devicePixelRatio', 0);
    expect(defaultDpr()).toBe(1);
    vi.stubGlobal('devicePixelRatio', -3);
    expect(defaultDpr()).toBe(1);
    vi.stubGlobal('devicePixelRatio', Number.NaN);
    expect(defaultDpr()).toBe(1);

    // 类型不对（字符串）也退回 1：不去 parse，免得 "3" 和 3 混用
    vi.stubGlobal('devicePixelRatio', '3');
    expect(defaultDpr()).toBe(1);
    vi.stubGlobal('devicePixelRatio', undefined);
    expect(defaultDpr()).toBe(1);
  });
});

describe('coord / polar：扫掠为负', () => {
  /** 100 × 100 的方块：圆心 (100/2, 100/2) = (50, 50) */
  const PLOT = { x: 0, y: 0, width: 100, height: 100 };

  it('endAngle 小于 startAngle 时把偏移折成负值，落在 [endAngle, startAngle] 里', () => {
    const clockwise = polar({ plot: PLOT, startAngle: 0, endAngle: -Math.PI / 2 });
    const [angle, radius] = clockwise.invert(50, 0);

    // 正上方按 atan2 是 +π/2：逆时针扫掠下它在起点「之前」，顺时针扫掠下必须折成 -3π/2，
    // 否则角度会落在 [0, 2π) 里，逆着扫掠方向的扇形永远命中不到
    expect(radius).toBe(50);
    expect(angle).toBeCloseTo(-1.5 * Math.PI, 10);
    // 折出来的角度能映射回同一个像素：两条方向口径是同一套
    const back = clockwise.map(angle, radius);
    expect(back[0]).toBeCloseTo(50, 10);
    expect(back[1]).toBeCloseTo(0, 10);
  });

  it('偏移恰好为 0 时不折：起点上的点角度就是 startAngle', () => {
    const clockwise = polar({ plot: PLOT, startAngle: 0, endAngle: -Math.PI / 2 });

    // 0 - 2π 会把起点本身折到一圈之外，所以折的前提是 offset !== 0
    expect(clockwise.invert(60, 50)).toEqual([0, 10]);
  });
});
