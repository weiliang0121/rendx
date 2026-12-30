import { afterEach, describe, expect, it, vi } from 'vitest';

interface CtxLog {
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  miterLimit: number;
  lineDashOffset: number;
  dash: number[][];
  saves: number;
  restores: number;
}

/** 一个只记录写入的 2D 上下文：命中结果由 isPointInPath / isPointInStroke 决定 */
const installFakeCanvas = (hitPath: boolean, hitStroke: boolean) => {
  const log: CtxLog = { lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', miterLimit: 10, lineDashOffset: 0, dash: [], saves: 0, restores: 0 };
  const ctx = {
    get lineWidth() {
      return log.lineWidth;
    },
    set lineWidth(v: number) {
      log.lineWidth = v;
    },
    get lineCap() {
      return log.lineCap;
    },
    set lineCap(v: string) {
      log.lineCap = v;
    },
    get lineJoin() {
      return log.lineJoin;
    },
    set lineJoin(v: string) {
      log.lineJoin = v;
    },
    get miterLimit() {
      return log.miterLimit;
    },
    set miterLimit(v: number) {
      log.miterLimit = v;
    },
    get lineDashOffset() {
      return log.lineDashOffset;
    },
    set lineDashOffset(v: number) {
      log.lineDashOffset = v;
    },
    setLineDash: (d: number[]) => log.dash.push(d),
    save: () => {
      log.saves += 1;
    },
    restore: () => {
      log.restores += 1;
    },
    isPointInPath: () => hitPath,
    isPointInStroke: () => hitStroke,
  };
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return ctx;
      }
    },
  );
  return log;
};

const load = async () => {
  vi.resetModules();
  return import('../src/core/canvas-hit');
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const path = {} as Path2D;

describe('裁剪命中预筛', () => {
  it('共用一个裁剪只解析一次，原地改路径才重建', async () => {
    installFakeCanvas(true, false);
    const parsed: string[] = [];
    vi.stubGlobal(
      'Path2D',
      class {
        constructor(d: string) {
          parsed.push(d);
        }
      },
    );
    const { isInClip } = await load();
    const clip = { id: 'plot', path: 'M0 0H20V20Z' };
    expect(isInClip(clip, [10, 10])).toBe(true);
    expect(isInClip(clip, [15, 10])).toBe(true);
    clip.path = 'M0 0H30V30Z';
    expect(isInClip(clip, [25, 10])).toBe(true);
    expect(parsed).toEqual(['M0 0H20V20Z', 'M0 0H30V30Z']);
  });

  it.each(['Path2D', 'OffscreenCanvas'])('缺少 %s 时保留原有形状命中，空路径仍不可见', async (missing) => {
    installFakeCanvas(false, false);
    vi.stubGlobal('Path2D', class {});
    vi.stubGlobal(missing, undefined);
    const { isInClip } = await load();
    expect(isInClip({ id: 'c', path: 'M0 0H20V20Z' }, [60, 60])).toBe(true);
    expect(isInClip({ id: 'c', path: '' }, [0, 0])).toBe(false);
  });
});

describe('isHit - 逻辑命中', () => {
  it('没有 OffscreenCanvas 时一律不命中（不能拿包围盒冒充）', async () => {
    vi.stubGlobal('OffscreenCanvas', undefined);
    const { isHit } = await load();

    expect(isHit(path, [0, 0], '#fff', '#000')).toBe(false);
  });

  it('填充色为空且描边色为空时不命中：没墨的地方点不到', async () => {
    installFakeCanvas(true, true);
    const { isHit } = await load();

    expect(isHit(path, [0, 0], '', '')).toBe(false);
    expect(isHit(path, [0, 0], undefined as unknown as string, '')).toBe(false);
  });

  it('填充命中即返回，不再问描边', async () => {
    const log = installFakeCanvas(true, false);
    const { isHit } = await load();

    expect(isHit(path, [0, 0], '#fff', '#000')).toBe(true);
    // 走了填充分支就不会 save/restore
    expect(log.saves).toBe(0);
  });

  it('填充没命中时再看描边，命中则算命中', async () => {
    const log = installFakeCanvas(false, true);
    const { isHit } = await load();

    expect(isHit(path, [0, 0], '#fff', '#000', { strokeWidth: 4 })).toBe(true);
    expect(log.saves).toBe(1);
    expect(log.restores).toBe(1);
    expect(log.lineWidth).toBe(4);
  });

  it('两个都不命中时返回 false', async () => {
    installFakeCanvas(false, false);
    const { isHit } = await load();

    expect(isHit(path, [0, 0], '#fff', '#000')).toBe(false);
  });
});

describe('setCanvasRenderingContext2StrokeAttrs', () => {
  it('数字类属性只在是数字时写入', async () => {
    const log = installFakeCanvas(false, false);
    const { setCanvasRenderingContext2StrokeAttrs } = await load();
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')!;

    setCanvasRenderingContext2StrokeAttrs(ctx as never, {
      strokeWidth: 3,
      strokeMiterlimit: 7,
      strokeDashoffset: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'bevel',
    });

    expect(log.lineWidth).toBe(3);
    expect(log.miterLimit).toBe(7);
    expect(log.lineDashOffset).toBe(2);
    expect(log.lineCap).toBe('round');
    expect(log.lineJoin).toBe('bevel');
  });

  it('类型不对的值被忽略，不会把 ctx 写成 NaN 或乱字符串', async () => {
    const log = installFakeCanvas(false, false);
    const { setCanvasRenderingContext2StrokeAttrs } = await load();
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')!;

    setCanvasRenderingContext2StrokeAttrs(ctx as never, { strokeWidth: '3', strokeLinecap: 5, strokeMiterlimit: '7', strokeDashoffset: null });

    expect(log.lineWidth).toBe(1);
    expect(log.lineCap).toBe('butt');
    expect(log.miterLimit).toBe(10);
    expect(log.lineDashOffset).toBe(0);
  });

  it('strokeDasharray 是逗号分隔的字符串，转成数字数组', async () => {
    const log = installFakeCanvas(false, false);
    const { setCanvasRenderingContext2StrokeAttrs } = await load();
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')!;

    setCanvasRenderingContext2StrokeAttrs(ctx as never, { strokeDasharray: '5, 4' });

    expect(log.dash).toEqual([[5, 4]]);
  });

  it('空属性对象不写入任何东西', async () => {
    const log = installFakeCanvas(false, false);
    const { setCanvasRenderingContext2StrokeAttrs } = await load();
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')!;

    setCanvasRenderingContext2StrokeAttrs(ctx as never, {});

    expect(log.dash).toEqual([]);
    expect(log.lineWidth).toBe(1);
  });
});
