import { mat2d, vec2 } from 'gl-matrix';

import { lerp } from './number';
import { interpolateRotate } from './vector';

/**
 * 线性部分 = 旋转 × [[sx, shear], [0, sy]]。sy 有符号，保留镜像。
 * 直接取第二列在第一列方向的投影，sy 为 0 时也能重组。
 * 缩放与剪切在重组时可能相消，内部计算一直保留 number 精度。
 */
const decomposeLinear = (mat: mat2d) => {
  const [a, b, c, d] = mat;
  const sx = Math.hypot(a, b);
  if (sx === 0) {
    const sy = Math.hypot(c, d);
    return { rotation: sy ? Math.atan2(-c, d) : 0, sx, sy, shear: 0 };
  }
  const cos = a / sx;
  const sin = b / sx;
  return { rotation: Math.atan2(b, a), sx, sy: cos * d - sin * c, shear: cos * c + sin * d };
};

/** 将仿射矩阵分解为平移、旋转、缩放与剪切分量。 */
export const decompose = (mat: mat2d) => {
  const { rotation, sx, sy, shear } = decomposeLinear(mat);
  return { translation: vec2.fromValues(mat[4], mat[5]), rotation, scale: vec2.fromValues(sx, sy), shear };
};

/**
 * 插值矩阵函数构造器
 * 预分配输出矩阵，每次调用复用同一对象
 * @param a 起始矩阵
 * @param b 结束矩阵
 * @returns 插值矩阵函数 (t) => mat2d（注意：返回的 mat2d 是复用对象）
 */
export const interpolateMat2d = (a: mat2d, b: mat2d) => {
  const start = decomposeLinear(a);
  const end = decomposeLinear(b);
  const rotate = interpolateRotate(start.rotation, end.rotation);
  const scaleX = lerp(start.sx, end.sx);
  const scaleY = lerp(start.sy, end.sy);
  const skew = lerp(start.shear, end.shear);
  const translateX = lerp(a[4], b[4]);
  const translateY = lerp(a[5], b[5]);
  // 捕获构造时的端点。端点直接复制，避免三角函数重组引入残差。
  const from = mat2d.clone(a);
  const to = mat2d.clone(b);
  const same = mat2d.exactEquals(a, b);
  const out = mat2d.create();
  return (t: number) => {
    if (same || t === 0) return mat2d.copy(out, from);
    if (t === 1) return mat2d.copy(out, to);
    const r = rotate(t);
    const cos = Math.cos(r);
    const sin = Math.sin(r);
    const sx = scaleX(t);
    const sy = scaleY(t);
    const shear = skew(t);
    out[0] = cos * sx;
    out[1] = sin * sx;
    out[2] = cos * shear - sin * sy;
    out[3] = sin * shear + cos * sy;
    out[4] = translateX(t);
    out[5] = translateY(t);
    return out;
  };
};
