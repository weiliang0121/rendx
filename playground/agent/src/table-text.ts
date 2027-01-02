function readLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  // 支持表格中复制出的制表符和单行 CSV，包括字段内的逗号和成对双引号。
  let value = '';
  let quoted = false;
  let closed = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (line[i + 1] === '"') {
        value += c;
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === delimiter) {
      cells.push(value.trim());
      value = '';
      closed = false;
    } else if (c === '"' && !value && !closed) quoted = true;
    else if (closed || c === '"') throw new Error('请核对单元格的双引号和分隔符。');
    else value += c;
  }
  if (quoted) throw new Error('双引号未闭合，暂不支持单元格内换行。');
  cells.push(value.trim());
  return cells;
}

export function readTableText(source: string) {
  if (source.length > 120000) throw new Error('表格过大，请保留所需列，最多 12 万字符。');
  const lines = source
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n+$/, '')
    .split('\n');
  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  return lines.map((line) => readLine(line, delimiter));
}

export const DECIMAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
export const validCell = (text: string) => !/[\p{Cc}\p{Cs}\uFFFE\uFFFF]/u.test(text);

// 首列保持原文和行序。只有明确可加的结果表才做合计列、单位与非负值检查。
export function readPeriods(source: string, additive: boolean) {
  const [header, ...records] = readTableText(source);
  const [period, ...fields] = header;
  if (!period || fields.length < (additive ? 2 : 1) || fields.length > 10 || new Set(header).size !== header.length || header.some((v) => !v || v.length > 40 || !validCell(v))) throw new Error(additive ? '首行需要期间名和 2 至 10 个不重复的分项名，每个 1 至 40 字。' : '首行需要期间名和 1 至 10 个不同的指标名，每个 1 至 40 字。');
  if (records.length < 2 || records.length > 60) throw new Error('请在表头下提供 2 至 60 期记录。');
  if (additive) {
    if (fields.some((v) => /^(?:[总小合]计|总量|总数|总额|全部|total|sum)(?:$|\s*[（(])/i.test(v))) throw new Error('请移除合计列，避免把分项重复计入总量。');
    const units = fields.map((v) => v.match(/[（(]([^()（）]+)[）)]$/)?.[1].trim()).filter(Boolean);
    if (new Set(units).size > 1 || fields.some((v) => /[%％]/.test(v))) throw new Error('请提供同一单位的原始分项，不能混用单位或直接输入占比。');
  }
  const labels = new Set<string>();
  const periods = records.map((row, i) => {
    const [label, ...cells] = row;
    if (!label || label.length > 40 || !validCell(label) || labels.has(label)) throw new Error('第 ' + (i + 2) + ' 行的期间需要唯一，长度为 1 至 40 字。');
    if (row.length !== header.length) throw new Error('第 ' + (i + 2) + ' 行与表头列数不同，缺测请保留空格位。');
    labels.add(label);
    const values = cells.map((cell, j) => {
      if (!cell) return null;
      const n = Number(cell);
      if (!DECIMAL.test(cell) || cell.length > 64 || !Number.isFinite(n) || (additive && n < 0) || Math.abs(n) > 1e12 || (n === 0 && /[1-9]/.test(cell.split(/[eE]/)[0]))) throw new Error('第 ' + (i + 2) + ' 行的「' + fields[j] + (additive ? '」需要 0 到 10¹² 之间的数值，缺测请留空。' : '」需要绝对值不超过 10¹² 的数值。'));
      return n;
    });
    return { label, values };
  });
  return { fields, periods };
}
