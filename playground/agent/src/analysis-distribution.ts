import { boxStats, linearScale } from '@weiliang0121/rendx-chart-plugin';

import { dimensionWidth, escapeText } from './chart-focus.ts';
import { inks, namespace } from './figure-svg.ts';

// 只在显示插值时消除浮点尾数。若会与相邻观测混淆，则保留原精度。
function quartileText(value: number, values: number[]) {
  const rounded = value.toPrecision(15);
  return String(values.some((n) => n.toPrecision(15) === rounded) ? value : Number(rounded));
}

/** 一次只读选区的一列。离群行号从选区首行算起，同值的各期分别保留。 */
export function resolveDistribution(field: string, labels: string[], values: number[]) {
  if (values.length < 3 || values.length > 60 || labels.length !== values.length) throw new RangeError('箱线图需要 3 至 60 行对应的期名和读数。');
  for (const value of values) {
    if (!Number.isFinite(value) || Math.abs(value) > 1e12) throw new RangeError('箱线图的读数不能为空，绝对值不能超过 10¹²。');
  }
  const { min, q1, q2: median, q3, max, outliers: unusual } = boxStats(values)!;
  const outliers = values.flatMap((value, i) => (unusual.includes(value) ? [i] : []));
  const headline = `${field}的中位数为 ${quartileText(median, values)}，${outliers.length ? '有 ' + outliers.length + ' 个离群点' : '没有离群点'}`;
  const examples = outliers
    .slice(0, 3)
    .map((i) => `${labels[i]}（${values[i]}）`)
    .join('、');
  const note = examples ? examples + (outliers.length > 3 ? '等' : '') + '落在这个范围外。' : '';
  const detail = `箱体从下四分位数 ${quartileText(q1, values)} 到上四分位数 ${quartileText(q3, values)}。两端各向外延伸 1.5 倍四分位距，范围外的读数记为离群点。${note}`;
  return { headline, detail, field, labels: [...labels], values: [...values], min, q1, median, q3, max, outliers };
}

export type DistributionAnswer = ReturnType<typeof resolveDistribution>;

// 不对横坐标加抖动。优先占用贴近数轴的空位，重复观测沿纵向堆叠。
function stackPoints(xs: number[]) {
  const ends: number[] = [];
  const lanes: number[] = [];
  for (const [i, x] of Array.from(xs.entries()).sort((a, b) => a[1] - b[1])) {
    const free = ends.findIndex((end) => x - end >= 11);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = x;
    lanes[i] = lane;
  }
  const step = Math.min(11, 180 / ends.length);
  return { lanes, step, height: Math.max(54, step * ends.length) };
}

function label(value: string, x: number, y: number, color: string, space: number, size = 12, weight = 450) {
  const fit = dimensionWidth(value) * (size / 12) > space ? ` textLength="${space}" lengthAdjust="spacingAndGlyphs"` : '';
  return `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}"${fit}>${escapeText(value)}</text>`;
}

export function distributionFigure(answer: DistributionAnswer, width: number, dark: boolean): string {
  if (!Number.isFinite(width) || width < 260) throw new RangeError('箱线图宽度至少为 260 像素。');
  const { field, values, labels, min, q1, median, q3, max, outliers } = answer;
  const { muted, ink, paper, rule } = inks(dark);
  const accent = dark ? '#58e0c8' : '#007e6e';
  const highlight = dark ? '#ffbc68' : '#b45309';
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.min(width / 5, Math.max(24, dimensionWidth(String(lo)) / 2 + 6, dimensionWidth(String(hi)) / 2 + 6));
  const scale = linearScale({ domain: [lo, hi], range: [pad, width - pad] });
  const xs = values.map(scale.map);
  const { lanes, step, height } = stackPoints(xs);
  const axis = 152 + height;
  const bottom = axis + 66;
  let body = `<rect width="${width}" height="${bottom}" fill="${paper}"/>`;
  // 保留精确的两个极值。极小步长的倒数可能溢出，此时省去中间刻度。
  const ticks = hi - lo < 1e-300 ? [] : scale.ticks!(Math.min(10, Math.floor(width / 70))).map(Number);
  let right = 0;
  for (const tick of new Set([lo, ...ticks, hi])) {
    const x = scale.map(tick);
    const space = Math.min(dimensionWidth(String(tick)), 2 * pad - 10);
    if (tick !== lo && tick !== hi && (x - space / 2 < right + 16 || x + space / 2 > width - 2 * pad - 12)) continue;
    right = x + space / 2;
    body += `<path d="M${x} 82V${axis}" stroke="${rule}" stroke-dasharray="3 4"/>` + label(String(tick), x, axis + 17, muted, space);
  }
  body += `<path d="M${pad - 10} ${axis}H${width - pad + 10}" stroke="${rule}"/>`;

  // 标注顺序与分位数一致。三者重合时只引出一个读数。
  const left = scale.map(q1);
  const center = scale.map(median);
  const rightBox = scale.map(q3);
  const longest = Math.max(...[q1, median, q3].map((n) => dimensionWidth(quartileText(n, values))));
  const slot = Math.min(Math.max(136, longest * 1.35), width / 3);
  const middle = Math.max(1.5 * slot, Math.min(width - 1.5 * slot, center));
  function callout(name: string, value: number, x: number, key = false) {
    const color = key ? accent : muted;
    const space = q1 === q3 ? width - 20 : slot - 10;
    body += label(name, x, 14, color, space) + label(quartileText(value, values), x, 41, key ? accent : ink, space, key ? 19 : 16, 650);
    body += `<path d="M${x} 58L${scale.map(value)} 78V86" fill="none" stroke="${color}" stroke-opacity=".65"/>`;
  }
  if (q1 === q3) callout('上下四分位数与中位数', median, width / 2, true);
  else if (longest > slot - 10) {
    // 窄屏上的长小数分行排列，保留完整精度。
    for (const [i, value] of [q1, median, q3].entries()) {
      const name = ['下四分位数', '中位数', '上四分位数'][i];
      const y = 14 + i * 24;
      body += label(name, 40, y, i === 1 ? accent : muted, 68) + label(quartileText(value, values), width / 2 + 36, y, i === 1 ? accent : ink, width - 92, 14, 600);
    }
  } else {
    callout('下四分位数', q1, Math.max(slot / 2, Math.min(middle - slot, left)));
    callout('中位数', median, middle, true);
    callout('上四分位数', q3, Math.min(width - slot / 2, Math.max(middle + slot, rightBox)));
  }
  body += `<g stroke="${accent}" stroke-width="1.8" fill="none">
    <path d="M${scale.map(min)} 97v24m0 -12H${left}M${scale.map(max)} 97v24m0 -12H${rightBox}"><title>下须 ${min} · 上须 ${max}</title></path>
    <rect x="${left}" y="86" width="${rightBox - left}" height="46" rx="3" fill="${accent}" fill-opacity=".18"/>
    <path d="M${center} 85V133" stroke-width="4"/></g>`;
  for (const [i, x] of xs.entries()) {
    const unusual = outliers.includes(i);
    const style = unusual ? `data-outlier="true" fill="${paper}" stroke="${highlight}" stroke-width="${step * 0.18}"` : `fill="${accent}"`;
    const title = `${labels[i]} · ${field} ${values[i]}${unusual ? ' · 离群点' : ''}`;
    body += `<circle data-row="${i}" cx="${x}" cy="${axis - 13 - lanes[i] * step}" r="${step * 0.34}" ${style}><title>${escapeText(title)}</title></circle>`;
  }
  const y = axis + 49;
  body += `<circle cx="${width / 2 - 92}" cy="${y}" r="3.8" fill="${accent}"/><circle cx="${width / 2 + 19}" cy="${y}" r="3.8" fill="${paper}" stroke="${highlight}" stroke-width="2"/>`;
  body += label(`非离群 ${values.length - outliers.length} 条`, width / 2 - 42, y, muted, 80) + label(`离群 ${outliers.length} 条`, width / 2 + 62, y, highlight, 72);
  return `<svg xmlns="${namespace}" width="${width}" height="${bottom}" viewBox="0 0 ${width} ${bottom}" role="img" font-family="system-ui,sans-serif" dominant-baseline="middle" text-anchor="middle"><title>${escapeText(field)}箱线图与 ${values.length} 条原始读数</title>${body}</svg>`;
}
