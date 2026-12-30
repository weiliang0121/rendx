import { App } from '@weiliang0121/rendx-engine';

import type { AppConfig } from '@weiliang0121/rendx-engine';

export type RGBA = [number, number, number, number];

const hosts: HTMLElement[] = [];
const apps: App[] = [];

/** 建一个挂在真实文档上的 App；`cleanup()` 统一回收 */
export function mountApp(cfg: Partial<AppConfig> = {}): App {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new App({ width: 200, height: 200, ...cfg });
  app.mount(host);
  hosts.push(host);
  apps.push(app);
  return app;
}

export function cleanup() {
  for (const app of apps.splice(0)) app.dispose();
  for (const host of hosts.splice(0)) host.remove();
}

/** 把一张 `<svg>` 光栅化成位图（异步：要等 `<img>` 解码） */
async function rasterizeSvg(svg: SVGSVGElement, width: number, height: number): Promise<HTMLCanvasElement> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const xml = new XMLSerializer().serializeToString(clone);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
  return canvas;
}

/**
 * 把所有渲染层按 z 顺序叠成一张位图——**不触发任何重绘**，叠的就是屏幕上现在的样子。
 * （`app.toCanvas()` 会先 `render()`，拿它断言「该重画却没重画」会把问题掩盖掉。）
 */
export async function snapshot(app: App): Promise<{ at(x: number, y: number): RGBA }> {
  const { width, height } = app.cfg;
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  // 等待首张 SVG 解码时，rAF 可能已推进动画。先同步克隆所有 SVG，再按层序合成。
  const sources = app.scene.layers
    .filter((layer) => !layer.isEventLayer && layer.hasRenderer)
    .map((layer) => layer.renderer.el)
    .map((el) => (el instanceof HTMLCanvasElement ? el : rasterizeSvg(el, width, height)));
  for (const source of sources) {
    const src = source instanceof HTMLCanvasElement ? source : await source;
    ctx.drawImage(src, 0, 0, src.width, src.height, 0, 0, width, height);
  }
  return {
    at(x, y) {
      const d = ctx.getImageData(x, y, 1, 1).data;
      return [d[0], d[1], d[2], d[3]];
    },
  };
}

/** 颜色近似相等（抗锯齿 / 色彩管理留 ±tol 的余量） */
export function near(a: RGBA, b: RGBA, tol = 6): boolean {
  return a.every((v, i) => Math.abs(v - b[i]) <= tol);
}

export const RED: RGBA = [255, 0, 0, 255];
export const BLUE: RGBA = [0, 0, 255, 255];
export const EMPTY: RGBA = [0, 0, 0, 0];
