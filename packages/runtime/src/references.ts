import { validateSeries } from './series';

import type { SeriesData } from './series';

export interface SeriesReferences {
  datasetId: string;
  /** 与输入标签按位置对应。 */
  labels: string[];
  /** 与输入系列按位置对应。 */
  series: string[];
}

// FNV-1a 的 64 位变体，每次混入一个 UTF-16 码元，取十进制末尾指定位数。
function digits(text: string, width: number) {
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) hash = BigInt.asUintN(64, (hash ^ BigInt(text.charCodeAt(i))) * 0x100000001b3n);
  return String(hash).padStart(width, '0').slice(-width);
}

function nameIds(names: readonly string[], prefix: string) {
  const ids = names.map((name) => prefix + digits(name, 6));
  const groups = new Map<string, number[]>();
  for (const [i, id] of ids.entries()) {
    const group = groups.get(id);
    if (group) group.push(i);
    else groups.set(id, [i]);
  }
  // 仅冲突组追加序号。原文按码元比较，避免依赖语言环境或输入顺序。
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => (names[a] < names[b] ? -1 : names[a] > names[b] ? 1 : 0));
    for (const [rank, i] of group.entries()) ids[i] += rank + 1;
  }
  return ids;
}

/**
 * 按命名空间及有序数据生成数据集 ID。名称 ID 只取决于原文和同域内的冲突成员。
 * 宿主须先核对数据集，再按位置解析名称 ID。这些非密码学标识不能用作授权凭据。
 */
export function createSeriesReferences(data: SeriesData, namespace = ''): SeriesReferences {
  validateSeries(data);
  if (!data.series.length || typeof namespace !== 'string') throw new TypeError('Expected nonempty series and a string namespace.');
  const content = JSON.stringify([namespace, [...data.labels], data.series.map(({ name, values }) => [name, [...values]])]);
  return {
    datasetId: 'D' + digits(content, 15),
    labels: nameIds(data.labels, 'L'),
    series: nameIds(
      data.series.map(({ name }) => name),
      'S',
    ),
  };
}
