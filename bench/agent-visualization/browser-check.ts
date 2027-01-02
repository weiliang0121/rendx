// node bench/agent-visualization/browser-check.ts [--url http://127.0.0.1:5174/agent/]
// 在临时 Chromium 上下文中只加载本机开发站的静态资源。模型探测和对话都由固定事件回答。
import { isDeepStrictEqual, parseArgs } from 'node:util';

import { chromium } from 'playwright';

import { DATASET_ID, resolveQuery } from '../../playground/agent/src/dataset.ts';
import { resolveDiagram } from '../../playground/agent/src/diagram-spec.ts';
import { API_PATH } from '../../playground/agent/src/protocol.ts';
import { encodeReferences } from '../../playground/agent/src/references.ts';
import { resolveChart } from '../../playground/agent/src/resolve-chart.ts';
import { resolveTransform } from '../../playground/agent/src/transform.ts';
import { complexCharts } from './complex-charts.ts';
import { complexDiagrams } from './complex-diagrams.ts';
import { localAgentURL } from './evaluate.ts';

import type { ChatEvent, ChatRequest } from '../../playground/agent/src/protocol.ts';
import type { ChallengeTurn } from './challenges.ts';
import type { Locator, Page, Request } from 'playwright';

// 独立快照，不能由模拟工具参数、表格函数或 SVG 内容反推答案。
const TEMPERATURES = [
  ['分类', '早班', '晚班'],
  ['3号柜', '-1.25', '0'],
  ['1号柜', '0', '-2.75'],
  ['4号柜', '2.5', '1.25'],
  ['2号柜', '-0.5', '0.5'],
];
const NONNEGATIVE_MORNINGS = [
  ['分类', '早班', '晚班'],
  ['1号柜', '0', '-2.75'],
  ['4号柜', '2.5', '1.25'],
];
const MESSAGES = [
  ['顺序', '发送方', '接收方', '消息'],
  ['1', '快递柜', '入柜服务', '确认入柜'],
  ['2', '入柜服务', '包裹库', '登记包裹'],
  ['3', '包裹库', '入柜服务', '登记成功'],
  ['4', '入柜服务', '短信平台', '发送取件码'],
  ['5', '短信平台', '入柜服务', '平台繁忙'],
  ['6', '入柜服务', '备用平台', '发送取件码'],
  ['7', '备用平台', '入柜服务', '已受理'],
  ['8', '入柜服务', '快递柜', '入柜成功'],
];
const TRACE = { model: 'offline', skill: true };
const FALSE_CLAIM = '已改为折线图。';

function drawing(turn: ChallengeTurn): ChatEvent[] {
  if (turn.tool === 'text') throw new Error();
  const tool = { name: turn.tool, arguments: JSON.stringify(turn.args) };
  const result = turn.tool === 'draw_chart' ? resolveChart(turn.args) : resolveDiagram(turn.args);
  return [{ type: 'trace', trace: { ...TRACE, tool } }, { type: 'chart', ...result }, { type: 'done' }];
}

function matches(request: Request, question: string, events: ChatEvent[]) {
  try {
    const body: ChatRequest = request.postDataJSON();
    const last = body.messages.at(-1);
    const trace = events.find((event) => event.type === 'trace')?.trace;
    if (body.dataset !== trace?.dataset || (body.dataset && (body.view !== undefined || body.feedback !== undefined || body.messages.length !== 1))) return false;
    return body.repair === undefined && body.calculate === trace?.calculate && body.transform === trace?.transform && body.references === trace?.references && last?.role === 'user' && last.content === question;
  } catch {
    return false;
  }
}

async function mockChat(page: Page, url: string) {
  const origin = new URL(url).origin;
  const context = page.context();
  let replies = 0;
  let blocked = 0;
  let pending: { question: string; events: ChatEvent[] } | undefined;
  // 禁用开发站热更新，避免复核时重载。只放行同源静态资源，不跟随重定向。
  await context.routeWebSocket('**/*', () => {});
  await context.route('**/*', async (route) => {
    const request = route.request();
    const address = new URL(request.url());
    if (request.url() === origin + API_PATH) {
      if (request.method() === 'GET') return route.fulfill({ json: { model: TRACE.model } });
      if (request.method() === 'POST' && pending && matches(request, pending.question, pending.events)) {
        const response = pending.events.map((event) => JSON.stringify(event) + '\n').join('');
        pending = undefined;
        replies++;
        return route.fulfill({ contentType: 'application/x-ndjson', body: response });
      }
    } else if (request.method() === 'GET' && address.origin === origin && !address.pathname.startsWith('/api/') && ['document', 'script', 'stylesheet', 'font', 'image'].includes(request.resourceType())) {
      const response = await route.fetch({ maxRedirects: 0, timeout: 15000 }).catch(() => null);
      if (response?.ok()) return route.fulfill({ response });
    }
    blocked++;
    return route.abort();
  });
  return {
    async ask(question: string, events: ChatEvent[]) {
      pending = { question, events };
      const details = page.locator('#messages .turn-details').nth(replies);
      await page.locator('#prompt').fill(question);
      await page.locator('#prompt').press('Enter');
      await details.waitFor();
      if (pending) throw new Error();
    },
    counts: () => ({ replies, blocked }),
  };
}

async function table(card: Locator, expected: string[][]) {
  const rows = await card.locator('.data:visible tr').evaluateAll((trs) => trs.map((tr) => Array.from(tr.children, (cell) => cell.textContent)));
  return { rows: Math.max(rows.length - 1, 0), exact: isDeepStrictEqual(rows, expected) };
}

async function pixels(card: Locator) {
  return card.locator('.plot canvas:visible').evaluateAll((nodes) => {
    let teal = 0,
      orange = 0;
    const layers = nodes
      .filter((node) => node.checkVisibility({ checkOpacity: true }))
      .map((node) => {
        const canvas = node as HTMLCanvasElement;
        const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue;
          if (data[i + 1] - data[i] > 60) teal++;
          if (data[i] - data[i + 2] > 100) orange++;
        }
        return canvas.toDataURL();
      });
    return { teal, orange, layers };
  });
}

async function sequence(card: Locator) {
  const svg = card.locator('.diagram-host svg');
  await svg.waitFor();
  // 按纵坐标读取消息。以每条横线的真实起终点匹配参与者，避免两个同名消息连错人仍通过。
  const rows = await svg.evaluate(
    (node, participants) => {
      const labels = Array.from(node.querySelectorAll('text'))
        .filter((t) => t.checkVisibility({ checkOpacity: true }))
        .map((t) => {
          const box = t.getBBox();
          return { name: t.textContent!, x: box.x + box.width / 2, y: box.y };
        });
      const people = labels.filter((t) => participants.includes(t.name));
      const messages = labels.filter((t) => !participants.includes(t.name)).sort((a, b) => a.y - b.y);
      const actor = (x: number) => people.find((t) => Math.abs(t.x - x) < 15)?.name;
      return Array.from(node.querySelectorAll('path'))
        .filter((path) => path.checkVisibility({ checkOpacity: true }) && path.getBBox().width > 0 && path.getBBox().height === 0 && getComputedStyle(path).stroke !== 'none')
        .sort((a, b) => a.getBBox().y - b.getBBox().y)
        .map((path, i) => [String(i + 1), actor(path.getPointAtLength(0).x), actor(path.getPointAtLength(path.getTotalLength()).x), messages[i]?.name]);
    },
    [...new Set(MESSAGES.slice(1).flatMap((row) => row.slice(1, 3)))],
  );
  return { arrows: rows.length, exact: isDeepStrictEqual(rows, MESSAGES.slice(1)) };
}

interface Check {
  id: string;
  dimension: 'rendering' | 'ux';
  passed: boolean;
  evidence: Record<string, number | boolean>;
}

async function main() {
  const checks: Check[] = [];
  let stage = 'arguments';
  try {
    const { values } = parseArgs({ options: { url: { type: 'string', default: 'http://127.0.0.1:5174/agent/' } } });
    const url = localAgentURL(values.url);
    stage = 'chromium';
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1080, height: 900 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      page.setDefaultTimeout(15000);
      const mock = await mockChat(page, url);
      const ready = page.locator('#model[data-ready="true"]');
      stage = 'playground';
      await page.goto(url);
      await ready.waitFor();
      await page.locator('.new-chat').click();

      stage = 'custom-order';
      const [bar, update] = complexCharts.find((s) => s.id === stage)!.turns;
      await mock.ask(bar.question, drawing(bar));
      const card = page.locator('.visual[data-figure="0"]');
      const toggle = card.locator('.table-toggle');
      await toggle.click();
      const data = await table(card, TEMPERATURES);
      await toggle.click();
      const { teal, orange, layers } = await pixels(card);
      const painted = teal > 100 && orange > 100;
      checks.push({ id: stage, dimension: 'rendering', passed: data.exact && painted, evidence: { rows: data.rows, table: data.exact, tealPixels: teal, orangePixels: orange } });

      stage = 'no-tool-update';
      await page.locator('#target').selectOption('0');
      await mock.ask(update.question, [{ type: 'text', text: FALSE_CLAIM }, { type: 'trace', trace: TRACE }, { type: 'done' }]);
      const reply = page.locator('#messages .assistant:last-child');
      const summary = reply.locator('.turn-details summary');
      const warning = await summary.filter({ hasText: '仅文字，未改图' }).isVisible();
      const claimed = (await reply.locator('.answer').innerText()) === FALSE_CLAIM;
      const preserved = painted && (await page.locator('.visual').count()) === 1 && isDeepStrictEqual(layers, (await pixels(card)).layers);
      await summary.click();
      const manualRetry = await reply.locator('#request-drawing').isVisible();
      checks.push({ id: stage, dimension: 'ux', passed: claimed && warning && preserved && manualRetry, evidence: { claimed, warning, preserved, manualRetry } });

      stage = 'pickup-sequence';
      await page.locator('#target').selectOption('new');
      const retry = complexDiagrams.find((s) => s.id === stage)!.turns[2];
      await mock.ask('画快递入柜时序图，首次发送取件码到短信平台，重试发到备用平台。', drawing(retry));
      const diagram = page.locator('.visual[data-figure="1"]');
      const svg = await sequence(diagram);
      await diagram.locator('.table-toggle').click();
      const relations = await table(diagram, MESSAGES);
      checks.push({ id: stage, dimension: 'rendering', passed: svg.exact && relations.exact, evidence: { arrows: svg.arrows, svg: svg.exact, rows: relations.rows, table: relations.exact } });

      stage = 'calculate-chart';
      const calculate = page.locator('#calculate');
      const transform = page.locator('#transform');
      const transformDisabled = await transform.isDisabled();
      const diagramDisabled = await calculate.isDisabled();
      await page.locator('#target').selectOption('0');
      const defaultOff = !(await calculate.isChecked());
      await calculate.check();
      const args = { operation: 'sum', scope: 'visible', series: '早班', format: 'value' };
      await mock.ask('把图上早班的四个读数相加，只回复数字。', [{ type: 'text', text: '估计是 1' }, { type: 'trace', trace: { ...TRACE, calculate: true, tool: { name: 'calculate_chart', arguments: JSON.stringify(args) } } }, { type: 'text', text: '0.75' }, { type: 'done' }]);
      const exact = (await reply.locator('.answer').innerText()) === '0.75' && !(await reply.textContent())?.includes('估计是');
      const cue = await summary.filter({ hasText: '图表计算，未改图' }).isVisible();
      const noRetry = (await reply.locator('#request-drawing, .notice').count()) === 0;
      const unchanged = (await page.locator('.visual').count()) === 2 && isDeepStrictEqual(layers, (await pixels(card)).layers);
      checks.push({ id: stage, dimension: 'ux', passed: diagramDisabled && defaultOff && exact && cue && noRetry && unchanged, evidence: { diagramDisabled, defaultOff, exact, cue, noRetry, unchanged } });

      stage = 'restore-table';
      await page.reload();
      await ready.waitFor();
      const restored = await table(diagram, MESSAGES);
      const calculation = (await reply.locator('.answer').innerText()) === '0.75' && (await summary.filter({ hasText: '图表计算，未改图' }).isVisible()) && !(await calculate.isChecked());
      const { replies, blocked } = mock.counts();
      checks.push({ id: stage, dimension: 'ux', passed: restored.exact && calculation && replies === 4 && blocked === 0, evidence: { ...restored, calculation, replies, blocked } });

      stage = 'transform-chart';
      if (bar.tool !== 'draw_chart') throw new Error();
      const source = resolveChart(bar.args).view;
      // 保留标题、系列及原顺序，普通更新本可原位覆盖。变换时即便指定“更新图 1”也须另存。
      const filter = { scope: 'visible', title: source.chart.title, filter: { series: '早班', op: 'gte', value: 0 } };
      const tool = { name: 'transform_chart', arguments: JSON.stringify(filter) } as const;
      const repair = page.locator('#repair');
      const target = page.locator('#target');
      await target.selectOption('0');
      const off = !(await transform.isChecked());
      await calculate.check();
      await repair.check();
      await transform.check();
      const exclusive = !(await calculate.isChecked()) && (await repair.isDisabled());
      const contextual = (await target.locator('option:checked').innerText()).startsWith('基于图 1') && (await page.locator('#suggestions button').filter({ hasText: '早班' }).first().isVisible());
      await mock.ask('只保留早班温度不低于 0 的柜子，保留原顺序、标题和两个班次。', [{ type: 'text', text: '估计有三项' }, { type: 'trace', trace: { ...TRACE, transform: true, tool } }, { type: 'chart', ...resolveTransform(filter, source) }, { type: 'done' }]);
      const appended = (await page.locator('.visual').count()) === 3 && (await target.inputValue()) === '2';
      const clean = (await summary.filter({ hasText: '数据变换' }).isVisible()) && !(await reply.textContent())?.includes('估计有三项') && !(await reply.locator('.notice').count());
      const derived = page.locator('.visual[data-figure="2"]');
      await derived.locator('.table-toggle').click();
      await toggle.click();
      const tables = async () => (await table(card, TEMPERATURES)).exact && (await table(derived, NONNEGATIVE_MORNINGS)).exact;
      const filtered = await tables();
      await page.reload();
      await ready.waitFor();
      const reloaded = (await tables()) && !(await transform.isChecked()) && (await summary.filter({ hasText: '数据变换' }).isVisible());
      const offline = mock.counts().replies === 5 && mock.counts().blocked === 0;
      const evidence = { transformDisabled, off, exclusive, contextual, appended, clean, filtered, reloaded, offline };
      checks.push({ id: stage, dimension: 'ux', passed: Object.values(evidence).every(Boolean), evidence });
      stage = 'reference-chart';
      const references = page.locator('#references');
      await target.selectOption('0');
      const hidden = !(await references.isVisible());
      await transform.check();
      const inactive = (await references.isVisible()) && !(await references.isChecked());
      await references.check();
      const plan = { scope: 'visible', labels: ['1号柜', '4号柜'], series: ['晚班'], mark: 'bar' };
      const byId = encodeReferences('transform_chart', plan, source);
      const idTool = { name: 'transform_chart', arguments: JSON.stringify(byId) } as const;
      await mock.ask('另画柱状图，只保留 1号柜和 4号柜的晚班读数。', [{ type: 'trace', trace: { ...TRACE, transform: true, references: true, tool: idTool } }, { type: 'chart', ...resolveTransform(byId, source, true) }, { type: 'done' }]);
      const byIdCard = page.locator('.visual[data-figure="3"]');
      await byIdCard.locator('.table-toggle').click();
      const referenceRows = [
        ['分类', '晚班'],
        ['1号柜', '-2.75'],
        ['4号柜', '1.25'],
      ];
      const referenceDetails = async () => {
        const detail = reply.locator('.turn-details');
        const detailsText = await detail.innerText();
        await detail.locator('summary').click();
        const body = detail.locator('pre');
        const raw = await body.innerText();
        return detailsText.includes('ID 引用') && raw.startsWith('对应的原名与操作\n' + JSON.stringify(plan)) && raw.includes(String(byId.datasetId)) && (await body.evaluate((element) => element.scrollWidth <= element.clientWidth));
      };
      const resolved = (await table(byIdCard, referenceRows)).exact && (await referenceDetails());
      await page.reload();
      await ready.waitFor();
      const recovered = (await table(byIdCard, referenceRows)).exact && (await referenceDetails()) && !(await references.isChecked()) && (await tables());
      const refEvidence = { hidden, inactive, resolved, recovered, offline: mock.counts().replies === 6 && mock.counts().blocked === 0 };
      checks.push({ id: stage, dimension: 'ux', passed: Object.values(refEvidence).every(Boolean), evidence: refEvidence });
      stage = 'dataset';
      await target.selectOption('dataset');
      const isolated = (await page.locator('#dataset-hint').isVisible()) && (await transform.isDisabled()) && (await calculate.isDisabled()) && (await repair.isDisabled());
      const queryEvents = (params: object): ChatEvent[] => {
        const args = { datasetId: DATASET_ID, ...params };
        const result = resolveQuery(args);
        return [{ type: 'trace', trace: { ...TRACE, dataset: 'schema', tool: { name: 'query_dataset', arguments: JSON.stringify(args) } } }, 'view' in result ? { type: 'chart', ...result } : { type: 'text', text: result.text }, { type: 'done' }];
      };
      await mock.ask('按实收列出前三名城市，画柱状图。', queryEvents({ metric: '实收', groupBy: '城市', order: 'desc', limit: 3, mark: 'bar' }));
      const cities = page.locator('.visual[data-figure="4"]');
      await cities.locator('.table-toggle').click();
      const ranked = async () =>
        (
          await table(cities, [
            ['分类', '实收'],
            ['深圳', '3,563,737'],
            ['西安', '3,528,018'],
            ['南京', '3,310,810'],
          ])
        ).exact;
      const topThree = (await ranked()) && (await target.inputValue()) === 'dataset';
      await mock.ask('全年订单量合计多少单？', queryEvents({ metric: '订单量' }));
      const total = async () => (await page.locator('.visual').count()) === 5 && (await reply.locator('.answer').innerText()) === '211248单' && (await summary.filter({ hasText: '数据集合计' }).isVisible());
      const readOnly = await total();
      await page.reload();
      await ready.waitFor();
      const queryEvidence = { isolated, topThree, readOnly, restored: (await total()) && (await ranked()) && (await tables()), offline: mock.counts().replies === 8 && mock.counts().blocked === 0 };
      checks.push({ id: stage, dimension: 'ux', passed: Object.values(queryEvidence).every(Boolean), evidence: queryEvidence });
      return { offline: true, chromium: browser.version(), passed: checks.every((c) => c.passed), checks };
    } finally {
      await browser.close();
    }
  } catch {
    // 不回显命令行、地址、页面文本或浏览器异常。
    return { offline: true, passed: false, error: stage, checks };
  }
}

if (import.meta.main) {
  const result = await main();
  console.log(JSON.stringify(result, null, 2));
  if (!result.passed) process.exitCode = 1;
}
