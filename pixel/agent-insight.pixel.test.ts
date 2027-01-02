import { expect, it } from 'vitest';

import page from '../playground/agent/insight.html?raw';
import { createSeriesDataset } from '../playground/agent/src/binding';
import { BINDING_SAMPLES } from '../playground/agent/src/binding-samples';
import { INSIGHT_PATH, resolveInsight, withGoal } from '../playground/agent/src/insight';
import { insightSvg } from '../playground/agent/src/insight-figure';
import { API_PATH } from '../playground/agent/src/protocol';

async function mount(respond: (url: string, init?: RequestInit) => Promise<Response>) {
  const frame = document.createElement('iframe');
  frame.width = '1150';
  frame.height = '1040';
  Object.assign(frame, { respond });
  frame.srcdoc = page.replace('<script src="../theme-boot.js"></script>', '<base href="/playground/agent/"><script>window.fetch=frameElement.respond;window.__vitest_browser_runner__=parent.__vitest_browser_runner__</script>');
  const loaded = new Promise<void>((resolve) => {
    frame.onload = () => resolve();
  });
  document.body.append(frame);
  await loaded;
  const doc = frame.contentDocument!;
  const get = (id: string) => doc.getElementById(id)!;
  const set = (id: string, value: string) => {
    const field = get(id) as HTMLSelectElement;
    field.value = value;
    field.dispatchEvent(new Event('change'));
  };
  const evidence = (role: string) => get('plot').querySelector('[data-chart-focus="' + role + '"] text')?.textContent;
  await expect.poll(() => get('model').dataset.ready).toBeDefined();
  return { doc, get, set, frame, evidence };
}

it('同一份结果换个阅读目标，标题、标注、对照数值和原始数据一起更新', async ({ onTestFinished }) => {
  const { doc, get, set, frame, evidence } = await mount(async () => Response.json({ model: null }));
  onTestFinished(() => frame.remove());
  expect(get('model-form').hidden).toBe(true);
  expect(get('headline').textContent).toContain('减少 81 单');
  expect(evidence('reference')).toBe('269单');
  expect(evidence('point')).toBe('188单');
  expect(get('evidence').textContent).toContain('−81 单');
  const chart = doc.querySelector<HTMLElement>('#plot [role=listbox]')!;
  chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  expect(get('caption').textContent).toContain('仍基于完整结果表');
  get('compare').click();
  expect(evidence('point')).toBeUndefined();
  expect(get('evidence').hidden).toBe(true);
  expect(get('caption').textContent).toContain('W01');
  get('compare').click();
  set('reading', 'change');
  expect(get('headline').textContent).toContain('增加 246 单');
  expect(evidence('reference')).toBe('182单');
  expect(evidence('point')).toBe('428单');
  set('reading', 'gap');
  expect(get('headline').textContent).toContain('W11');
  expect(get('evidence').textContent).toContain('+184 单');
  get('verify').click();
  expect((get('rows-detail') as HTMLDetailsElement).open).toBe(true);
  expect(get('rows').querySelector('[data-evidence="target"]')?.textContent).toBe('396');
  expect(get('rows').querySelector('[data-evidence="base"]')?.textContent).toBe('212');
  set('dataset', 'delivery-regions');
  set('metrics', '["hours"]');
  expect(get('reading').textContent).not.toContain('相邻变化');
  expect(get('headline').textContent).toContain('相差 16 小时');
  expect(get('caption').textContent).not.toContain('W01');
  expect(evidence('reference')).toBe('21.8小时');
  expect(evidence('point')).toBe('37.8小时');
  frame.width = '335';
  await expect.poll(() => frame.contentWindow!.innerWidth).toBe(335);
  await expect.poll(() => doc.documentElement.scrollWidth).toBeLessThanOrEqual(336);
});

it('外发只有字段和问题，越界解读、澄清与迟到回复均保留已有视图', async ({ onTestFinished }) => {
  const bodies: RequestInit[] = [];
  const replies: ((res: Response) => void)[] = [];
  const { get, set, frame } = await mount(async (url, init) => {
    if (url === API_PATH) return Response.json({ model: 'demo' });
    if (url !== INSIGHT_PATH || !init) throw new Error('意外请求');
    bodies.push(init);
    return new Promise((resolve) => replies.push(resolve));
  });
  onTestFinished(() => frame.remove());
  function ask() {
    const question = '比较门店订单的首尾变化';
    (get('question') as HTMLInputElement).value = question;
    get('send').click();
    const i = bodies.length - 1;
    expect(JSON.parse(String(bodies[i].body))).toEqual({ schema: JSON.parse(get('schema').textContent!), question });
    return replies[i];
  }
  const plan = { ...JSON.parse(get('plan').textContent!), series: ['store'], reading: 'change' };
  ask()(Response.json({ plan }));
  await expect.poll(() => get('headline').textContent).toContain('增加 159 单');
  for (const body of [{ question: '改为看相邻变化吗？' }, { plan: { ...plan, delta: 999 } }, { plan: { ...plan, version: 'stale' } }]) {
    ask()(Response.json(body));
    await expect.poll(() => get('cancel').hidden).toBe(true);
    expect(get('headline').textContent).toContain('增加 159 单');
  }
  const late = ask();
  set('reading', 'swing');
  const manual = get('headline').textContent;
  expect(bodies.at(-1)!.signal!.aborted).toBe(true);
  late(Response.json({ plan }));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(get('headline').textContent).toBe(manual);
});

it('SVG 把标题、解读和证据条形图连同主图一起导出，字段文本不能成为标记', () => {
  const dataset = createSeriesDataset(
    {
      datasetId: 'a',
      version: 'b',
      fields: [
        { id: 't', name: '季度', type: 'time' },
        { id: 'n', name: '净值</text>&', type: 'number', unit: '元' },
      ],
    },
    [
      { t: 'Q1', n: -12 },
      { t: 'Q2', n: 8 },
    ],
  );
  const figure = resolveInsight(dataset, { datasetId: 'a', version: 'b', series: ['n'], label: 't', mark: 'line', reading: 'change' });
  const svg = insightSvg(figure, false, ['Q1']);
  const xml = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(xml.querySelector('parsererror')).toBeNull();
  expect(xml.querySelector('title')?.textContent).toContain('净值</text>&增加 20 元');
  expect(xml.querySelector('desc')?.textContent).toContain('已选 Q1');
  expect(xml.querySelectorAll('[data-chart-focus]')).toHaveLength(2);
  expect(xml.querySelector('[aria-label]')?.getAttribute('aria-label')).toContain('差值，20 元');
});

it('分步读图只标当前区间。转折后一点、逐期变化和原表相互对应', async ({ onTestFinished }) => {
  const { get, frame, evidence, set, doc } = await mount(async () => Response.json({ model: null }));
  onTestFinished(() => frame.remove());
  const step = (id: string) => get('steps').querySelector<HTMLButtonElement>('[data-reading="' + id + '"]')!;
  expect(get('steps').children).toHaveLength(3);
  step('turn').focus();
  step('turn').click();
  expect(get('headline').textContent).toContain('W04，线上订单由升转降');
  expect(get('plot').querySelector('[data-chart-span]')?.getAttribute('data-chart-span')).toBe('2:4');
  expect(get('plot').querySelectorAll('[data-chart-context]')).toHaveLength(1);
  expect(evidence('point')).toBe('269单');
  expect(get('evidence').textContent).toContain('−81');
  expect(get('rows').querySelector('[data-evidence=context]')?.textContent).toBe('188');
  expect(step('turn').getAttribute('aria-current')).toBe('step');
  expect(doc.activeElement).toBe(step('turn'));
  step('streak').click();
  expect(get('plot').querySelector('[data-chart-context]')).toBeNull();
  expect(get('plot').querySelector('[data-chart-span]')?.getAttribute('data-chart-span')).toBe('4:7');
  expect(get('rows').querySelectorAll('[data-evidence]')).toHaveLength(4);
  expect(get('evidence').textContent).toContain('+49');
  get('compare').click();
  expect(get('steps').hidden).toBe(true);
  expect(get('plot').querySelector('[data-chart-span]')).toBeNull();
  get('compare').click();
  set('metrics', '["store"]');
  expect(get('detail').textContent).toContain('改看首尾');
  expect(get('plot').querySelector('[data-chart-span]')).toBeNull();
  set('dataset', 'delivery-regions');
  expect(get('steps').hidden).toBe(true);
  expect(get('goal-toggle').hidden).toBe(true);
  expect(get('reading').textContent).not.toMatch(/局部转折|连续走势/);
});

it('手设目标与自动解读互斥，刷选、原图和换图形保留目标。切换指标清除目标，不向模型发送', async ({ onTestFinished }) => {
  const requests: string[] = [];
  const { get, frame, set } = await mount(async (url, init) => {
    if (url === API_PATH) return Response.json({ model: 'demo' });
    requests.push(String(init?.body));
    return Response.json({ question: '要比较哪项指标？' });
  });
  onTestFinished(() => frame.remove());
  const add = (n: string) => {
    get('goal-toggle').click();
    (get('goal-input') as HTMLInputElement).value = n;
    get('goal-apply').click();
  };
  const line = () => get('plot').querySelector('[data-chart-goal]')?.getAttribute('data-chart-goal');
  add('300');
  expect(line()).toBe('300');
  expect(get('headline').textContent).toContain('高出目标 128 单');
  expect(get('detail').textContent).toContain('5 期达到或超过目标，首次出现在 W08');
  expect(get('rows').querySelectorAll('[data-evidence]')).toHaveLength(5);
  expect(get('evidence').textContent).toContain('+128 单');
  get('plot')
    .querySelector('[role=listbox]')!
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  expect(get('caption').textContent).toContain('W01');
  get('compare').click();
  expect(line()).toBeUndefined();
  get('compare').click();
  set('mark-type', 'bar');
  expect(line()).toBe('300');
  expect(get('caption').textContent).toContain('W01');
  expect(requests).toHaveLength(0);
  (get('question') as HTMLInputElement).value = '看看变化';
  get('send').click();
  await expect.poll(() => get('feedback').textContent).toContain('要比较');
  expect(requests[0]).not.toMatch(/goal|300|W08/);
  expect(line()).toBe('300');
  get('goal-toggle').click();
  get('goal-remove').click();
  expect(line()).toBeUndefined();
  add('0');
  expect(line()).toBe('0');
  set('metrics', '["paid"]');
  expect(line()).toBeUndefined();
  expect(get('plan').textContent).not.toContain('localGoal');
});

it('导出的解读图保留实际区间与每次变化，目标版只展示末期和目标', () => {
  const [{ dataset, initial }] = BINDING_SAMPLES;
  const turn = resolveInsight(dataset, { ...initial, series: ['web'], reading: 'turn' });
  const marked = insightSvg(turn, true, []);
  expect(marked).toContain('data-chart-span="2:4"');
  expect(marked).toContain('较上期−81单');
  const goal = insightSvg(withGoal(turn, 500), false, []);
  expect(goal).toContain('data-chart-goal="500"');
  expect(goal).toContain('距目标还差 72 单');
  expect(goal).not.toMatch(/data-chart-span|data-chart-context|局部转折/);
});
