const sources = import.meta.glob<string>('./charts/*.js', { query: '?raw', import: 'default' });

export async function loadChartCode(id: string) {
  const load = sources[`./charts/${id}.js`];
  if (!load) throw new Error(`找不到图表示例 ${id}。`);
  return load();
}
