type Mark = (x: number, y: number) => void;

/** SVG 端点形式的椭圆弧。将弦的中点作为原点，先在椭圆自身的坐标系中求圆心。 */
function markArc(mark: Mark, x0: number, y0: number, x: number, y: number, rx: number, ry: number, rotation: number, large: boolean, sweep: boolean) {
  if (rx === 0 || ry === 0 || (x0 === x && y0 === y)) {
    mark(x, y);
    return;
  }
  const angle = (rotation % 360) * (Math.PI / 180);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = (x0 - x) / 2;
  const dy = (y0 - y) / 2;
  const u = (cos * dx + sin * dy) / rx;
  const v = (-sin * dx + cos * dy) / ry;
  // 归一化半弦长超过 1 时，SVG 会等比例放大半径直到能连接两个端点。
  const length = Math.hypot(u, v);
  const scale = Math.max(1, length);
  rx *= scale;
  ry *= scale;
  const ex = Math.hypot(rx * cos, ry * sin);
  const ey = Math.hypot(rx * sin, ry * cos);
  // 保留原来端点两侧的余量。小弧在任一轴上超过两端的距离至多为该轴的投影半径。
  mark(Math.min(x0, x) - ex, Math.min(y0, y) - ey);
  mark(Math.max(x0, x) + ex, Math.max(y0, y) + ey);
  if (!large || length >= 1 || length === 0) return;

  // 大弧可绕到椭圆另一侧，补上由圆心和投影半径确定的完整范围。
  const sign = sweep ? -1 : 1;
  const distance = sign * Math.sqrt(1 - length * length);
  const ox = rx * (v / length) * distance;
  const oy = -ry * (u / length) * distance;
  const centerX = (x0 + x) / 2 + cos * ox - sin * oy;
  const centerY = (y0 + y) / 2 + sin * ox + cos * oy;
  mark(centerX - ex, centerY - ey);
  mark(centerX + ex, centerY + ey);
}

/**
 * 从 SVG 路径计算保守轴对齐包围盒。贝塞尔曲线计入所有控制点，弧线按投影半径扩展。
 * @returns [minX, minY, maxX, maxY]，空路径返回 null
 */
export function pathBBox(d: string): [number, number, number, number] | null {
  const tokens = d?.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const mark: Mark = (x, y) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  let i = 0;
  const num = () => (i < tokens.length ? parseFloat(tokens[i++]) : 0);
  const isNum = () => i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]);
  // 弧线标志各占一位，允许两个标志与后续坐标紧写（例如 0110 20）。
  const flag = () => {
    const token = tokens[i];
    if (token?.length > 1 && (token[0] === '0' || token[0] === '1')) {
      tokens[i] = token.slice(1);
      return token[0] === '1';
    }
    return num() === 1;
  };

  let cx = 0;
  let cy = 0;
  let mx = 0;
  let my = 0;
  // 只有紧接同阶贝塞尔的平滑命令可以反射上一个控制点。
  let curve: 'cubic' | 'quadratic' | undefined;
  let controlX = 0;
  let controlY = 0;

  while (i < tokens.length) {
    const command = tokens[i++];
    const kind = command.toUpperCase();
    const relative = command !== kind;
    if (kind === 'Z') {
      cx = mx;
      cy = my;
      curve = undefined;
      continue;
    }
    if (kind === 'M') {
      cx = mx = (relative ? cx : 0) + num();
      cy = my = (relative ? cy : 0) + num();
      mark(cx, cy);
      curve = undefined;
      // M 后多余的坐标对按 L 处理。
    }

    while (isNum()) {
      const x0 = relative ? cx : 0;
      const y0 = relative ? cy : 0;
      switch (kind) {
        case 'M':
        case 'L':
          cx = x0 + num();
          cy = y0 + num();
          break;
        case 'H':
          cx = x0 + num();
          break;
        case 'V':
          cy = y0 + num();
          break;
        case 'S':
        case 'C':
          if (kind === 'C') mark(x0 + num(), y0 + num());
          else if (curve === 'cubic') mark(2 * cx - controlX, 2 * cy - controlY);
          controlX = x0 + num();
          controlY = y0 + num();
          mark(controlX, controlY);
          curve = 'cubic';
          cx = x0 + num();
          cy = y0 + num();
          mark(cx, cy);
          continue;
        case 'T':
        case 'Q':
          controlX = kind === 'Q' ? x0 + num() : curve === 'quadratic' ? 2 * cx - controlX : cx;
          controlY = kind === 'Q' ? y0 + num() : curve === 'quadratic' ? 2 * cy - controlY : cy;
          mark(controlX, controlY);
          curve = 'quadratic';
          cx = x0 + num();
          cy = y0 + num();
          mark(cx, cy);
          continue;
        case 'A': {
          const rx = Math.abs(num());
          const ry = Math.abs(num());
          const rotation = num();
          const large = flag();
          const sweep = flag();
          const x = x0 + num();
          const y = y0 + num();
          markArc(mark, cx, cy, x, y, rx, ry, rotation, large, sweep);
          cx = x;
          cy = y;
          break;
        }
        default:
          i++;
          continue;
      }
      curve = undefined;
      mark(cx, cy);
    }
  }
  return minX === Infinity ? null : [minX, minY, maxX, maxY];
}
