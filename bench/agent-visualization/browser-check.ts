// node bench/agent-visualization/browser-check.ts [--url http://127.0.0.1:5174/agent/]
// 在临时 Chromium 上下文中只加载本机开发站的静态资源。模型探测和对话都由固定事件回答。
import { isDeepStrictEqual, parseArgs } from 'node:util';

import { chromium } from 'playwright';

import { resolveDiagram } from '../../playground/agent/src/diagram-spec.ts';
import { API_PATH } from '../../playground/agent/src/protocol.ts';
import { resolveChart } from '../../playground/agent/src/resolve-chart.ts';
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

function matches(request: Request, question: string) {
  try {
    const body: ChatRequest = request.postDataJSON();
    const last = body.messages.at(-1);
    return !body.repair && last?.role === 'user' && last.content === question;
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
      if (request.method() === 'POST' && pending && matches(request, pending.question)) {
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

      stage = 'restore-table';
      await page.reload();
      await ready.waitFor();
      const restored = await table(diagram, MESSAGES);
      const { replies, blocked } = mock.counts();
      checks.push({ id: stage, dimension: 'ux', passed: restored.exact && replies === 3 && blocked === 0, evidence: { ...restored, replies, blocked } });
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
