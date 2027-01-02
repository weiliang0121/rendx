/** 从公开 Markdown 里选取一个二级标题及其下级内容。代码片段中的标题仍属于示例。 */
export function excerpt(markdown: string, index: number): string {
  const lines = markdown.split('\n');
  let fence = '';
  let current = -1;
  let start = -1;
  for (const [i, line] of lines.entries()) {
    const text = line.trim();
    if (fence) {
      if (text.startsWith(fence) && /^(`+|~+)$/.test(text)) fence = '';
      continue;
    }
    fence = text.match(/^`{3,}|^~{3,}/)?.[0] ?? '';
    if (!/^##\s/.test(line)) continue;
    if (start !== -1) return [lines[0], '', ...lines.slice(start, i)].join('\n').trim();
    if (++current === index) start = i;
  }
  if (start < 0) throw new Error('找不到对应章节');
  return [lines[0], '', ...lines.slice(start)].join('\n').trim();
}
