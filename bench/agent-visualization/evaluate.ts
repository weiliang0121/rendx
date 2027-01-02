// 在根目录执行 node bench/agent-visualization/evaluate.ts 查看计划。只有追加 --live 才会调用模型。
import { parseArgs } from 'node:util';

import { API_PATH } from '../../playground/agent/src/protocol.ts';

import type { ChatRequest, ModelTrace } from '../../playground/agent/src/protocol.ts';
import type { Page } from 'playwright';

// 独立固定 12 月 7 日至 13 日的快照，不调用受测的 orderChart 或使用页面返回的总量推算。
const WEEK = [
  ['周一', '40', '38'],
  ['周二', '68', '44'],
  ['周三', '50', '46'],
  ['周四', '70', '65'],
  ['周五', '90', '21'],
  ['周六', '71', '52'],
  ['周日', '54', '55'],
];
const SELECTED = WEEK.slice(2, 5);
const QUESTIONS = ['这几天按渠道拆开看', '把范围恢复到整周，保持渠道对比'];
const VIEWPORT = { width: 1080, height: 900 };

export function matchesRequest(body: ChatRequest, turn: number, skill: boolean) {
  if (body.repair === true || body.view?.source === 'diagram' || (body.skill ?? true) !== skill || body.messages.at(-1)?.content !== QUESTIONS[turn - 1]) return false;
  if (turn === 2) return true;
  const selection = body.view?.selection;
  return turn === 1 && body.view?.source === 'daily' && selection?.length === SELECTED.length && selection.every((day, i) => day === SELECTED[i][0]);
}

export function localAgentURL(value: string) {
  if (!/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/agent\/$/.test(value)) throw new Error('--url 只接受本机 Playground 的 /agent/ 地址');
  return new URL(value).href;
}

export function plan(args: string[]) {
  const { values } = parseArgs({
    args,
    options: { live: { type: 'boolean', default: false }, repeat: { type: 'string', default: '1' }, url: { type: 'string', default: 'http://localhost:5174/agent/' } },
  });
  if (!/^[1-5]$/.test(values.repeat)) throw new Error('--repeat 取值 1 到 5，每次重复最多 4 次模型调用');
  const pairs = Array.from({ length: Number(values.repeat) }, (_, i) => (i % 2 ? [true, false] : [false, true]));
  return { live: values.live, url: localAgentURL(values.url), pairs, maxRequests: pairs.length * 2 * QUESTIONS.length, questions: QUESTIONS, viewport: VIEWPORT };
}

export function checkTable(table: string[][], turn: number) {
  const [header, ...rows] = table;
  if (!header) return 'no-chart';
  const app = header.indexOf('App');
  const web = header.indexOf('Web');
  if (header.length !== 3 || app < 1 || web < 1) return 'channels';
  const expected = turn === 1 ? SELECTED : WEEK;
  if (rows.length !== expected.length || rows.some(([day], i) => day !== expected[i][0])) return 'days';
  if (rows.some((row, i) => row.length !== 3 || row[app] !== expected[i][1] || row[web] !== expected[i][2])) return 'values';
  return null;
}

interface Turn {
  turn: number;
  failure: ReturnType<typeof checkTable> | 'not-visible' | 'error' | 'timeout';
  visibleMs: number | null;
  usage: ModelTrace['usage'] | null;
}
interface Sample {
  pair: number;
  skill: boolean;
  turns: Turn[];
}

export function summarize(samples: Sample[], skill: boolean) {
  const chains = samples.filter((sample) => sample.skill === skill);
  const turns = chains.flatMap((sample) => sample.turns);
  const successful = turns.filter((turn) => !turn.failure);
  const times = successful.flatMap(({ visibleMs }) => (visibleMs === null ? [] : [visibleMs])).sort((a, b) => a - b);
  const reported = turns.flatMap(({ usage }) => (usage ? [usage] : []));
  return {
    skill,
    chains: chains.length,
    passedChains: chains.filter(({ turns }) => turns.length === QUESTIONS.length && turns.every((turn) => !turn.failure)).length,
    attemptedTurns: turns.length,
    passedTurns: successful.length,
    p50ValidChartMs: times[Math.ceil(times.length / 2) - 1] ?? null,
    usageReports: reported.length,
    tokens: reported.length ? reported.reduce((sum, u) => ({ input: sum.input + u.input, output: sum.output + u.output, total: sum.total + u.total })) : null,
  };
}

async function ask(page: Page, turn: number): Promise<Turn> {
  const prompt = page.locator('#prompt');
  await prompt.fill(QUESTIONS[turn - 1]);
  // 用页面时钟从提交计时。页面在本轮同步挂图后隐藏停止按钮，再等两帧，避免计入 Playwright 轮询时间。
  await page.locator('#composer').evaluate((form) => {
    form.addEventListener(
      'submit',
      () => {
        const start = performance.now();
        const stop = document.querySelector<HTMLElement>('#stop')!;
        const observer = new MutationObserver(() => {
          if (!stop.hidden) return;
          observer.disconnect();
          const article = document.querySelector<HTMLElement>('#messages .assistant:last-child')!;
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              article.dataset.benchMs = String(Math.round(performance.now() - start));
            }),
          );
        });
        observer.observe(stop, { attributes: true, attributeFilter: ['hidden'] });
      },
      { capture: true, once: true },
    );
  });
  await prompt.press('Enter');
  // 只取本轮回复，即使只回答文本或报错，也绝不能沿用示例或上一张图。
  const article = page.locator('#messages .assistant[data-bench-ms]').nth(turn - 1);
  await article.waitFor({ timeout: 80000 });
  const result = await article.evaluate((node) => {
    const data = node.querySelector<HTMLElement>('.turn-details')?.dataset;
    const input = Number(data?.input),
      output = Number(data?.output),
      total = Number(data?.total);
    const usage = [input, output, total].every((n) => Number.isSafeInteger(n) && n >= 0) ? { input, output, total } : null;
    const table = [...node.querySelectorAll<HTMLTableRowElement>('.visual .data tr')].map((row) => [...row.cells].map((cell) => cell.textContent ?? ''));
    const thread = document.querySelector('#thread')!.getBoundingClientRect();
    const visible = [...node.querySelectorAll<HTMLCanvasElement>('.plot canvas')].some((canvas) => {
      const rect = canvas.getBoundingClientRect();
      if (!canvas.checkVisibility() || !rect.width || !rect.height || rect.top >= thread.bottom || rect.bottom <= thread.top) return false;
      // 只认有彩色标记的画布，排除空图层和灰色坐标轴。
      const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < pixels.length; i += 4) if (Math.abs(pixels[i] - pixels[i + 1]) > 40 && pixels[i + 3] > 100) return true;
      return false;
    });
    return { table, usage, visibleMs: visible ? Number(node.dataset.benchMs) : null, error: !!node.querySelector('.notice') };
  });
  const failure = result.error ? 'error' : (checkTable(result.table, turn) ?? (result.visibleMs === null ? 'not-visible' : null));
  return { turn, failure, visibleMs: result.visibleMs, usage: result.usage };
}

async function run(page: Page, url: string, skill: boolean) {
  const origin = new URL(url).origin;
  let sent = 0;
  const turns: Turn[] = [];
  await page.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).origin !== origin) return route.abort();
    if (request.method() === 'GET') return route.continue();
    if (request.method() !== 'POST' || request.url() !== origin + API_PATH || sent !== turns.length || sent >= QUESTIONS.length) return route.abort();
    if (!matchesRequest(request.postDataJSON(), sent + 1, skill)) return route.abort();
    sent++;
    return route.continue();
  });
  await page.goto(url);
  await page.locator('#model[data-ready="true"]').waitFor();
  await page.locator('#skill').setChecked(skill);
  const plot = page.getByRole('listbox').first();
  for (const key of ['Home', 'ArrowRight', 'ArrowRight', 'Enter', 'Shift+ArrowRight', 'Shift+ArrowRight']) await plot.press(key);
  for (let turn = 1; turn <= QUESTIONS.length; turn++) {
    try {
      turns.push(await ask(page, turn));
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error;
      turns.push({ turn, failure: 'timeout', visibleMs: null, usage: null });
      break;
    }
    if (sent !== turn) throw new Error('未发送预期的请求，请检查选区、Skill 开关和问题');
  }
  return turns;
}

async function main() {
  const config = plan(process.argv.slice(2));
  if (!config.live) return { ...config, hint: '未发请求。仅在确认模型调用费用后追加 --live。' };
  const { chromium } = await import('playwright');
  const samples: Sample[] = [];
  let version = '';
  for (const [index, pair] of config.pairs.entries()) {
    for (const skill of pair) {
      const browser = await chromium.launch();
      try {
        version = browser.version();
        const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1, serviceWorkers: 'block' });
        page.setDefaultTimeout(15000);
        samples.push({ pair: index + 1, skill, turns: await run(page, config.url, skill) });
      } finally {
        await browser.close();
      }
    }
  }
  return { ...config, chromium: version, samples, summary: [false, true].map((skill) => summarize(samples, skill)) };
}

if (import.meta.main) {
  try {
    console.log(JSON.stringify(await main(), null, 2));
  } catch {
    console.error('评估未完成。检查 --repeat 1..5、本机 --url、Chromium、Playground 对话服务和页面控件。');
    process.exitCode = 1;
  }
}
