import { expect, it, vi } from 'vitest';

import page from '../playground/agent/index.html?raw';
import { ANALYSIS_PATH } from '../playground/agent/src/analysis-transport';
import { API_PATH } from '../playground/agent/src/protocol';

import type { TestContext } from 'vitest';

async function mount({ onTestFinished }: TestContext, online = false) {
  const frame = document.createElement('iframe');
  onTestFinished(() => frame.remove());
  frame.width = '1150';
  frame.height = '1080';
  const downloads: Blob[] = [];
  const requests: { init: RequestInit; reply: (response: Response) => void }[] = [];
  const respond = async (url: string, init?: RequestInit) => {
    if (url === API_PATH && !init) return Response.json({ model: online ? 'demo' : null });
    if (url !== ANALYSIS_PATH || !init) throw new Error('意外请求');
    // 故意允许取消后的请求继续返回，检查旧结果不会替换新图。
    return new Promise<Response>((reply) => requests.push({ init, reply }));
  };
  Object.assign(frame, { respond, downloads });
  frame.srcdoc = page.replace(
    '<script src="../theme-boot.js"></script>',
    `<base href="/playground/agent/index.html?mode=analysis"><script>
      window.__vitest_browser_runner__ = parent.__vitest_browser_runner__;
      window.fetch = frameElement.respond;
      HTMLAnchorElement.prototype.click = () => {};
      URL.createObjectURL = blob => { frameElement.downloads.push(blob); return 'blob:preview'; };
    </script>`,
  );
  const loaded = new Promise<void>((resolve) => {
    frame.onload = () => resolve();
  });
  document.body.append(frame);
  await loaded;
  const doc = frame.contentDocument!;
  const get = (id: string) => doc.getElementById(id)!;
  await expect.poll(() => get('model')?.dataset.ready).toBeDefined();
  const select = (id: string) => get(id) as HTMLSelectElement;
  const set = (id: string, value: string) => {
    select(id).value = value;
    select(id).dispatchEvent(new Event('change'));
  };
  const state = () => [get('chart').dataset.kind, ...['field', 'start', 'end'].map((id) => select(id).value)];
  const turns = () => get('turns').querySelectorAll<HTMLButtonElement>('button[data-turn]');
  const quick = (reading: string) => get('quick').querySelector<HTMLButtonElement>(`button[data-reading="${reading}"]`)!.click();
  const paste = (value: string, additive = false) => {
    if (!(get('import') as HTMLDialogElement).open) get('paste').click();
    (get('source') as HTMLTextAreaElement).value = value;
    (get('additive') as HTMLInputElement).checked = additive;
    get('import-table').querySelector<HTMLButtonElement>('button[type=submit]')!.click();
  };
  const evidence = () => {
    get('inspect').click();
    const rows = Array.from(get('rows').querySelectorAll<HTMLElement>('tr[data-row][data-evidence]'), (tr) => Number(tr.dataset.row));
    get('close-raw').click();
    return rows;
  };
  const send = (question: string) => {
    const index = requests.length;
    (get('question') as HTMLTextAreaElement).value = question;
    get('send').click();
    expect(requests).toHaveLength(index + 1);
    const { init, reply } = requests[index];
    const finish = async (body: object) => {
      reply(Response.json(body));
      if (init.signal?.aborted) await new Promise((resolve) => requestAnimationFrame(resolve));
      else await expect.poll(() => get('cancel').hidden).toBe(true);
    };
    return { body: JSON.parse(String(init.body)), signal: init.signal!, finish };
  };
  const save = async () => {
    const index = downloads.length;
    get('save-chart').click();
    const content = await downloads[index].text();
    expect(content).not.toMatch(/NaN|Infinity/);
    const svg = new DOMParser().parseFromString(content, 'image/svg+xml');
    expect(svg.documentElement.localName).toBe('svg');
    expect(svg.querySelector('parsererror, script, test')).toBeNull();
    expect(svg.documentElement.textContent).toContain(get('headline').textContent);
    return svg;
  };
  return { frame, doc, get, select, set, state, turns, quick, paste, evidence, send, save, requests };
}

it('离线选区跨图保留，回到早先一轮还原原表行号、读法和焦点', async (context) => {
  const { get, select, set, state, turns, quick, evidence, requests } = await mount(context);
  expect(get('model-form').hidden).toBe(true);
  expect(select('dataset').value).toBe('power');
  expect(state()).toEqual(['trend', '0', '0', '27']);
  expect(turns()).toHaveLength(1);
  const initial = get('headline').textContent;
  set('start', '2');
  set('end', '6');
  expect(select('end').options[3].disabled).toBe(true);
  expect(select('start').options[5].disabled).toBe(true);
  expect(evidence()).toEqual([2, 6]);
  quick('overall');
  expect(state()).toEqual(['relation', '0', '2', '6']);
  expect(get('chart').querySelectorAll('[data-row]')).toHaveLength(5);
  const index = turns().length - 1;
  const relation = get('headline').textContent;
  quick('box');
  expect(state()).toEqual(['distribution', '0', '2', '6']);
  expect(get('chart').querySelectorAll('circle[data-row]')).toHaveLength(5);
  quick('shift');
  expect(state().slice(2)).toEqual(['2', '6']);
  expect(get('chart').dataset.kind).toBe('composition');
  expect(get('chart').querySelectorAll('[data-ring]')).toHaveLength(2);
  expect(evidence()).toEqual([2, 6]);
  get('reset-range').click();
  const size = turns().length;
  turns()[index].click();
  expect(state()).toEqual(['relation', '0', '2', '6']);
  expect(get('headline').textContent).toBe(relation);
  turns()[0].click();
  expect(state()).toEqual(['trend', '0', '0', '27']);
  expect(get('headline').textContent).toBe(initial);
  expect(evidence()).toEqual([0, 27]);
  expect(turns()).toHaveLength(size);
  // 从先前的散点图分支换轴，不应覆盖原来的图或随后生成的记录。
  turns()[index].click();
  set('field', '1');
  expect(state()).toEqual(['relation', '1', '2', '6']);
  expect(get('chart').querySelector('[data-axis="y"]')?.textContent).toContain('制冷');
  expect(turns()).toHaveLength(size + 1);
  turns()[index].click();
  expect(get('chart').querySelector('[data-axis="x"]')?.textContent).toContain('制冷');
  expect(requests).toHaveLength(0);
});

it('粘贴时保留错误前的图，只向模型发送列说明和当次选择，回指排名胜出的列并核对离群行', async (context) => {
  const { get, set, state, turns, paste, evidence, send, requests } = await mount(context, true);
  const original = get('headline').textContent;
  get('paste').click();
  expect((get('additive') as HTMLInputElement).checked).toBe(false);
  paste('期间,线上,门店\n甲,1,2\n乙,,4\n丙,3,5');
  expect(get('error').textContent).toContain('缺测');
  expect(get('headline').textContent).toBe(original);
  expect(turns()).toHaveLength(1);
  paste('期间,线上,门店,代销\n保密甲,12345,1,3\n保密乙,70,20,10\n保密丙,68,20,12\n保密丁,65,22,13\n保密戊,62,23,15\n保密己,40,20,40\n保密庚,1,3,8888', true);
  expect(state()).toEqual(['trend', '0', '0', '6']);
  set('start', '1');
  set('end', '5');
  expect(requests).toHaveLength(0);
  const schema = { fields: ['线上', '门店', '代销'], count: 7, composition: true };
  const span = { start: 1, end: 5 };
  const question = '哪项占比上升最多？';
  const gain = send(question);
  expect(gain.body).toEqual({ schema, context: { ...span, reading: 'change', focus: 0 }, question });
  await gain.finish({ plan: { reading: 'gain' } });
  expect(state()).toEqual(['composition', '2', '1', '5']);
  expect(get('headline').textContent).toMatch(/代销.*上升 30 个百分点/);
  const follow = '它的分布如何？';
  const box = send(follow);
  expect(box.body).toEqual({ schema, context: { ...span, reading: 'gain', focus: 2 }, question: follow });
  await box.finish({ plan: { reading: 'box', field: 2 } });
  expect(state()).toEqual(['distribution', '2', '1', '5']);
  expect(get('headline').textContent).toMatch(/代销.*中位数为 13.*1 个离群/);
  expect(evidence()).toEqual([5]);
  const headline = get('headline').textContent;
  const n = turns().length;
  for (const response of [{ question: '请先选择日期。' }, { plan: { reading: 'change', field: 2, start: 0, end: 6 } }, { plan: { reading: 'box', field: 2, median: 999 } }]) {
    const input = '只看上周呢？';
    const request = send(input);
    expect(request.body).toEqual({ schema, context: { ...span, reading: 'box', focus: 2 }, question: input });
    await request.finish(response);
    expect(get('feedback').textContent).not.toBe('');
    expect(get('headline').textContent).toBe(headline);
    expect(state()).toEqual(['distribution', '2', '1', '5']);
    expect(turns()).toHaveLength(n);
  }
});

it('切到极小数值列仍可查看首尾趋势和导出 SVG', async (context) => {
  const { get, paste, set, state, turns, save } = await mount(context);
  paste('期,X,Y\n甲,1,1e-310\n乙,2,2e-310\n丙,3,3e-310');
  expect(state()).toEqual(['trend', '0', '0', '2']);
  set('field', '1');
  expect(get('feedback').textContent).toBe('');
  expect(state()).toEqual(['trend', '1', '0', '2']);
  expect(turns()).toHaveLength(2);
  expect(get('headline').textContent).toContain('Y增加 2e-310');
  expect(get('chart').textContent).toContain('3e-310');
  expect(get('chart').innerHTML).not.toMatch(/NaN|Infinity/);
  const svg = await save();
  expect(svg.documentElement.textContent).toContain('3e-310');
});

it('按实际读法在屏幕和导出图中同步逐期方向，截取区间后首期没有前值', async (context) => {
  const { get, set, paste, save } = await mount(context);
  const steps = (root: ParentNode) => Array.from(root.querySelectorAll('[data-chart-step]'), (step) => [step.getAttribute('data-chart-step'), step.getAttribute('data-direction')]);
  async function check(expected: string[][]) {
    expect(steps(get('chart'))).toEqual(expected);
    expect(steps(await save())).toEqual(expected);
  }
  paste('期,产量\n一,8\n二,3\n三,4\n四,4');
  await check([
    ['2', 'up'],
    ['1', 'down'],
    ['3', 'equal'],
  ]);
  set('start', '1');
  await check([
    ['1', 'up'],
    ['2', 'equal'],
  ]);
  set('reading', 'turn');
  // 没有局部转折，实际回答回到首尾变化。
  await check([
    ['1', 'up'],
    ['2', 'equal'],
  ]);
  set('reading', 'swing');
  await check([]);
});

it('预绘失败保留旧图、字段、选区和记录，追问沿用上轮上下文', async (context) => {
  const { doc, get, state, turns, set, select, send, paste } = await mount(context, true);
  set('start', '3');
  const current = state();
  const headline = get('headline').textContent;
  const figure = get('chart').firstElementChild;
  const overview = get('strip').firstElementChild;
  const failure = () => {
    // 主图已在离线节点中生成，选区预览创建 SVG 时失败。
    vi.spyOn(doc, 'createElementNS').mockImplementationOnce(() => {
      throw new Error('预绘失败');
    });
  };
  for (const change of [() => set('field', '1'), () => set('end', '8'), () => set('reading', 'box'), () => turns()[0].click(), () => set('dataset', 'orders-weekly')]) {
    failure();
    change();
    expect(get('feedback').textContent).toContain('预绘失败');
    expect(state()).toEqual(current);
    expect(select('dataset').value).toBe('power');
    expect(select('reading').value).toBe('change');
    expect(get('headline').textContent).toBe(headline);
    expect(get('chart').firstElementChild).toBe(figure);
    expect(get('strip').firstElementChild).toBe(overview);
    expect(turns()).toHaveLength(2);
    expect(turns()[1].getAttribute('aria-pressed')).toBe('true');
  }
  failure();
  paste('期,数量\n甲,3\n乙,4\n丙,2');
  expect(get('error').textContent).toContain('预绘失败');
  expect(select('dataset').options).toHaveLength(2);
  get('discard').click();
  const failed = send('看分布');
  failure();
  await failed.finish({ plan: { reading: 'box', field: 0 } });
  expect(get('feedback').textContent).toContain('预绘失败');
  expect((get('question') as HTMLTextAreaElement).value).toBe('看分布');
  expect(turns()).toHaveLength(2);
  expect(state()).toEqual(current);
  const retry = send('看分布');
  expect(retry.body.context).toEqual({ reading: 'change', focus: 0, start: 3, end: 27 });
  await retry.finish({ plan: { reading: 'box', field: 0 } });
  expect((get('question') as HTMLTextAreaElement).value).toBe('');
  expect(state()).toEqual(['distribution', '0', '3', '27']);
  expect(turns()).toHaveLength(3);
});

it('停止、修改选区或切换数据表均取消旧请求，迟到的计划不进入记录', async (context) => {
  const { get, set, state, turns, send } = await mount(context, true);
  const stopped = send('改看除霜分布');
  get('cancel').click();
  expect(stopped.signal.aborted).toBe(true);
  const pending = send('看照明分布');
  await stopped.finish({ plan: { reading: 'box', field: 1 } });
  expect(turns()).toHaveLength(1);
  expect(pending.signal.aborted).toBe(false);
  await pending.finish({ plan: { reading: 'box', field: 2 } });
  expect(state()).toEqual(['distribution', '2', '0', '27']);
  const selected = send('哪个分项变化最大？');
  set('start', '10');
  expect(selected.signal.aborted).toBe(true);
  await selected.finish({ plan: { reading: 'shift' } });
  expect(state()).toEqual(['distribution', '2', '10', '27']);
  const switched = send('看制冷和除霜的关系');
  set('dataset', 'orders-weekly');
  expect(switched.signal.aborted).toBe(true);
  await switched.finish({ plan: { reading: 'overall', field: 0, other: 1 } });
  expect(state()).toEqual(['trend', '0', '0', '11']);
  expect(turns()).toHaveLength(1);
  expect(get('turns').textContent).not.toMatch(/制冷|照明/);
});

it('窄屏四种读法都可导出完整 SVG，表头和行名按纯文本显示', async (context) => {
  const { frame, doc, get, state, quick, paste, save } = await mount(context);
  frame.width = '320';
  await expect.poll(() => doc.documentElement.clientWidth).toBeLessThanOrEqual(320);
  paste('时期,到店<test>&,配送\n第一周,1,5\n第二周,2,4\n第三周,3,3\n第四周,4,2\n</text><script>末周,20,1', true);
  const chart = get('chart');
  for (const [reading, kind] of [
    ['', 'trend'],
    ['overall', 'relation'],
    ['box', 'distribution'],
    ['shift', 'composition'],
  ]) {
    if (reading) quick(reading);
    expect(state()[0]).toBe(kind);
    await expect.poll(() => chart.querySelector('svg')?.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(320);
    expect(chart.scrollWidth).toBeLessThanOrEqual(chart.clientWidth + 1);
    expect(chart.querySelector('test, script')).toBeNull();
    const svg = await save();
    expect(svg.documentElement.textContent).toContain('到店<test>&');
    if (kind === 'relation') expect(svg.querySelector('[data-fit="overall"]')).not.toBeNull();
    if (kind === 'distribution') expect(svg.querySelector('circle[data-row="4"]')?.textContent).toContain('</text><script>末周');
    if (kind === 'composition') expect(svg.querySelectorAll('[data-ring]')).toHaveLength(2);
  }
});

it('未声明可加的表禁止计算构成，散点标注和 SVG 指向选区内同一条原始记录', async (context) => {
  const { get, set, paste, state, evidence, send, save, turns } = await mount(context, true);
  paste('标本\t厚度\t耗时\n未选首行\t100\t3\n未选次行\t150\t2\n甲\t1\t1\n乙\t2\t2\n丙\t3\t8\n丁\t4\t2\n戊\t5\t1\n未选末行\t200\t8');
  set('start', '2');
  set('end', '6');
  expect(get('quick').querySelector('button[data-reading="shift"]')).toBeNull();
  const ask = send('以厚度为横轴，耗时为纵轴，哪个点偏差最大？');
  expect(ask.body.schema).toEqual({ fields: ['厚度', '耗时'], count: 8, composition: false });
  await ask.finish({ plan: { reading: 'deviation', field: 0, other: 1 } });
  expect(state()).toEqual(['relation', '0', '2', '6']);
  expect(get('headline').textContent).toContain('丙');
  expect(get('detail').textContent).toMatch(/8.*2\.8.*5\.2/);
  expect(evidence()).toEqual([4]);
  const svg = await save();
  expect(svg.documentElement.textContent).not.toContain('未选');
  for (const root of [get('chart'), svg]) {
    expect(root.querySelector('[data-focus="3"]')).not.toBeNull();
    expect(root.querySelector('[data-deviation="3"]')).not.toBeNull();
  }
  const before = turns().length;
  const blocked = send('看看占比');
  expect(blocked.body.context).toEqual({ reading: 'deviation', focus: 0, other: 1, start: 2, end: 6 });
  await blocked.finish({ plan: { reading: 'shift' } });
  expect(get('feedback').textContent).toContain('同单位');
  expect(turns()).toHaveLength(before);
  expect(evidence()).toEqual([4]);
});
