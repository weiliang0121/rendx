const sources = import.meta.glob<string>(['./demos/*.js', '!./demos/element-history.js'], { query: '?raw', import: 'default' });

export async function loadBasicCode(id: string) {
  const load = sources[`./demos/${id}.js`];
  if (!load) throw new Error(`找不到基础示例 ${id}。`);
  return load();
}
