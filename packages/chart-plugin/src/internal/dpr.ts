/**
 * 设备像素比。
 *
 * 只在给 guide 求值时用到（刻度文字要不要按 dpr 取整），判定逻辑本身不看环境：
 * Node / headless 退化到 1，所以同一份输入在任何环境下产出同样的坐标。
 */
export function defaultDpr(): number {
  const value = (globalThis as { devicePixelRatio?: number }).devicePixelRatio;
  return typeof value === 'number' && value > 0 ? value : 1;
}
