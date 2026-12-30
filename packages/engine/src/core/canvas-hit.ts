import { isEmpty, isNone, isNum, isStr } from '@weiliang0121/rendx-core';

import type { AO, ClipPath, Point } from '@weiliang0121/rendx-core';

const isEmptyOrNone = (v: unknown) => isEmpty(v) || isNone(v);

export function setCanvasRenderingContext2StrokeAttrs(ctx: OffscreenCanvasRenderingContext2D, attributes: AO) {
  const { strokeWidth, strokeLinecap, strokeLinejoin, strokeMiterlimit, strokeDasharray, strokeDashoffset } = attributes;
  if (isNum(strokeWidth)) ctx.lineWidth = strokeWidth;
  if (isStr(strokeLinecap)) ctx.lineCap = strokeLinecap as CanvasLineCap;
  if (isStr(strokeLinejoin)) ctx.lineJoin = strokeLinejoin as CanvasLineJoin;
  if (isNum(strokeMiterlimit)) ctx.miterLimit = strokeMiterlimit;
  if (isNum(strokeDashoffset)) ctx.lineDashOffset = strokeDashoffset;
  if (isStr(strokeDasharray)) ctx.setLineDash(strokeDasharray.split(',').map((x) => Number(x.trim())));
}

let _ctx: OffscreenCanvasRenderingContext2D | null = null;
const getCtx = (): OffscreenCanvasRenderingContext2D | null => {
  if (!_ctx && typeof OffscreenCanvas !== 'undefined') {
    _ctx = new OffscreenCanvas(1, 1).getContext('2d');
  }
  return _ctx;
};

// 一份绘图区常被整层共用。对象随节点释放，裁剪动画原地改写 path 时才重新解析。
const clips = new WeakMap<ClipPath, { path: string; geometry: Path2D }>();

export function isInClip(clip: ClipPath, point: Point): boolean {
  if (!clip.path) return false;
  // 没有路径检测能力时跳过裁剪预筛，仍由原有的形状命中逻辑决定。
  const ctx = getCtx();
  if (!ctx || typeof Path2D === 'undefined') return true;
  let entry = clips.get(clip);
  if (entry?.path !== clip.path) {
    entry = { path: clip.path, geometry: new Path2D(clip.path) };
    clips.set(clip, entry);
  }
  return ctx.isPointInPath(entry.geometry, point[0], point[1]);
}

const checkHit = (method: 'isPointInPath' | 'isPointInStroke', path: Path2D, point: Point, style: string, strokeAttrs?: AO): boolean => {
  const ctx = getCtx();
  if (!isEmptyOrNone(style) && ctx) {
    if (method === 'isPointInPath') return ctx.isPointInPath(path, point[0], point[1]);
    if (method === 'isPointInStroke') {
      ctx.save();
      if (strokeAttrs) setCanvasRenderingContext2StrokeAttrs(ctx, strokeAttrs);
      const flag = ctx.isPointInStroke(path, point[0], point[1]);
      ctx.restore();
      return flag;
    }
  }
  return false;
};

export const isHit = (path: Path2D, point: Point, fill: string, stroke: string, strokeAttrs?: AO): boolean => {
  if (!getCtx()) return false;
  if (checkHit('isPointInPath', path, point, fill)) return true;
  return checkHit('isPointInStroke', path, point, stroke, strokeAttrs);
};
