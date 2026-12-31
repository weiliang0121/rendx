import { mountThemeToggle, onThemeChange } from '../../shared/src/theme';
import { addChart, cloneTemplate } from './card';
import { MAX_PROMPT, orderChart, orders, relatedChart } from './protocol';
import { createSession } from './session';
import { createSessionPanel, turnDetails } from './session-panel';
import { ChatError, chat, getModel, nextRequest } from './transport';

import type { Answer, Question, Session, SessionEvent } from './session';
import type { ChatMessage, ChatRequest, View } from './protocol';

const thread = document.querySelector<HTMLElement>('#thread')!;
const messages = document.querySelector<HTMLElement>('#messages')!;
const form = document.querySelector<HTMLFormElement>('#composer')!;
const prompt = document.querySelector<HTMLTextAreaElement>('#prompt')!;
const send = document.querySelector<HTMLButtonElement>('#send')!;
const stop = document.querySelector<HTMLButtonElement>('#stop')!;
const context = document.querySelector<HTMLButtonElement>('#context')!;
const suggestions = document.querySelector<HTMLElement>('#suggestions')!;
const status = document.querySelector<HTMLElement>('#model')!;
const disclosure = document.querySelector<HTMLElement>('#disclosure')!;
const skill = document.querySelector<HTMLInputElement>('#skill')!;
const historyButton = document.querySelector<HTMLButtonElement>('#history')!;
const week = orders.map((row) => row.day);

interface Figure {
  view: View;
  card: ReturnType<typeof addChart>;
}
const figures: Figure[] = [];
let current: Figure | undefined;
let history: ChatMessage[] = [];
let generating: { ctl: AbortController; answer: Answer; started: number } | undefined;
let session: Session;
let pending: { question: Question; article: HTMLElement; answer: HTMLElement } | undefined;
let feedback: ChatRequest['feedback'];
let previewing = false;
let previewStep = 0;
const panel = createSessionPanel({
  current: () => session,
  switchTo: replaceSession,
  preview: renderUntil,
});
let model: string | null = null;
let follow = true;
mountThemeToggle(document.querySelector('.topbar-end'));
onThemeChange(({ dark }) => figures.forEach((figure) => figure.card.setTheme(dark)));

function bottom() {
  if (follow) thread.scrollTop = thread.scrollHeight;
}
thread.onscroll = () => {
  follow = thread.scrollHeight - thread.clientHeight - thread.scrollTop < 48;
};

function assistant() {
  const article = cloneTemplate('assistant');
  messages.append(article);
  return article;
}

function viewLabel(view: View) {
  const { selection, detail } = view;
  const range = selection.length > 3 ? selection[0] + ' 至 ' + selection[selection.length - 1] : selection.join('、');
  const title = detail?.type === 'dispatch' ? '一号仓 ' + detail.percent + '%' : detail?.focus === 'related' ? relatedChart(view).title : view.chart.title;
  return [detail?.type === 'linked' ? '双图联动' : detail ? '分流模拟' : '', title, range].filter(Boolean).join(' · ');
}

function active(figure: Figure) {
  current = figure;
  const { view } = figure;
  context.hidden = !view.selection.length && !view.detail;
  context.textContent = viewLabel(view);
  context.title = view.selection.length ? '清除选区' : '返回单图';
  context.setAttribute('aria-label', context.title + ' ' + context.textContent);
  choices();
}

function attach(article: HTMLElement, view: View, activate = true) {
  const figure = figures.length;
  const card = addChart(article, view, (action) => record({ ...action, figure, at: Date.now() }));
  const item = { view, card };
  figures.push(item);
  if (activate) active(item);
}

function promptsFor(view?: View) {
  if (!view) return ['画出本周订单趋势', '对比 App 和 Web 订单', '用柱图比较春季 32、夏季 45、秋季 38、冬季 22'];
  const selected = view.selection.length > 0;
  const change = view.chart.mark === 'bar' ? '改成折线图' : '改成柱状图';
  if (view.source === 'custom') return [selected ? '只画选中的数据' : '分析这组数据', change, '回到本周订单'];
  if (view.detail?.type === 'dispatch') return ['两个仓各分到多少单？', view.detail.percent === 70 ? '把一号仓调整到 50%' : '把一号仓调整到 70%', '恢复双图联动'];
  if (view.detail?.type === 'linked') return ['比较两渠道的订单量', '打开分流模拟', selected ? '只看选中日期' : '改成单图'];
  const split = selected ? '选中这几天按渠道拆分' : '按渠道拆分订单';
  const compare = view.chart.labels.length < week.length ? '恢复整周数据' : '哪天增长最多？';
  return [view.source === 'daily' ? split : '查看每日总量', selected ? '分析选中部分' : compare, change];
}

function choices() {
  suggestions.replaceChildren();
  if (generating || previewing) return;
  const prompts = model ? promptsFor(current?.view) : ['整周趋势', '分渠道对比', '周末订单'];
  for (const [index, text] of prompts.entries()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.onclick = () => {
      if (model) void submit(text);
      else {
        const source = index === 1 ? 'channel' : 'daily';
        const chart = orderChart(source, index === 2 ? week.slice(5) : week, index === 1 ? 'bar' : 'area');
        panel.reset();
        replaceSession(createSession({ answer: '本地示例 · ' + text, view: { chart, source, selection: [] } }, skill.checked));
      }
    };
    suggestions.append(button);
  }
}

function syncInput() {
  prompt.style.height = 'auto';
  prompt.style.height = Math.min(154, prompt.scrollHeight) + 'px';
  send.disabled = !model || !prompt.value.trim();
  send.hidden = !!generating;
  stop.hidden = !generating;
  historyButton.disabled = !!generating || previewing;
  skill.disabled = !!generating || !model;
}

function addQuestion(text: string, view?: View) {
  const bubble = document.createElement('div');
  bubble.className = 'question';
  if (view && (view.selection.length || view.detail)) {
    const badge = document.createElement('small');
    badge.textContent = viewLabel(view);
    bubble.append(badge);
  }
  bubble.append(text);
  messages.append(bubble);
}

function startQuestion(question: Question) {
  if (question.retry) messages.lastElementChild?.remove();
  else {
    messages.querySelector('.notice button')?.remove();
    addQuestion(question.text, question.view);
  }
  const article = assistant();
  const answer = article.querySelector<HTMLElement>('.answer')!;
  answer.classList.add('loading');
  answer.textContent = previewing ? '等待回复' : '正在思考…';
  pending = { question, article, answer };
}

function finishAnswer(result: Answer) {
  const { article, answer, question } = pending!;
  pending = undefined;
  answer.classList.remove('loading');
  answer.textContent = result.text;
  if (result.status === 'ok') {
    if (result.view) attach(article, result.view, result.activate);
    // 回放与实时回复共用相同的历史截断规则，只向模型发送成功轮次。
    const request = nextRequest(history, question.text, question.view, { skill: question.skill, feedback });
    history = [...request.messages, { role: 'assistant', content: result.text.trim().slice(0, 6000) }];
    feedback = undefined;
  } else {
    feedback = result.feedback ? { question: question.text, reason: result.feedback } : undefined;
    const notice = document.createElement('div');
    notice.className = 'notice';
    notice.textContent = result.error ?? '回复中断。';
    if (!previewing && model) {
      const retryButton = document.createElement('button');
      retryButton.type = 'button';
      retryButton.textContent = '重试';
      retryButton.onclick = () => void submit(question.text, question);
      notice.append(retryButton);
    }
    article.append(notice);
  }
  article.append(turnDetails(result));
}

// 回复、选区和表格切换按实际发生顺序应用。回放只更新界面，不发请求或执行下载。
function apply(event: SessionEvent, restoring: boolean) {
  switch (event.type) {
    case 'ask':
      startQuestion(event);
      break;
    case 'answer':
      finishAnswer(event);
      break;
    case 'select': {
      const target = figures[event.figure];
      const { detail } = target.view;
      target.view = { ...target.view, selection: event.labels, detail: detail?.type === 'linked' ? { ...detail, focus: event.panel ?? 'main' } : detail };
      target.card.update(target.view, restoring ? undefined : event.panel);
      active(target);
      break;
    }
    case 'detail': {
      const target = figures[event.figure];
      target.view = { ...target.view, detail: event.detail };
      target.card.update(target.view);
      active(target);
      break;
    }
    case 'table':
      figures[event.figure].card.showTable(event.open, event.panel);
      break;
    case 'skill':
      skill.checked = event.enabled;
      break;
    case 'export':
      break;
  }
}
function record(event: SessionEvent) {
  if (previewing) return;
  apply(event, false);
  session.events.push(event);
  session.updatedAt = event.at;
  panel.save(session);
}

function renderUntil(count?: number) {
  // 正向播放只应用新增步骤。向后跳转或切换会话才重新挂载图表。
  const advance = previewing && count !== undefined && count >= previewStep;
  previewing = count !== undefined;
  if (!advance) {
    for (const { card } of figures.splice(0)) card.dispose();
    messages.replaceChildren();
    history = [];
    current = undefined;
    pending = undefined;
    feedback = undefined;
    context.hidden = true;
    skill.checked = session.skill;
    const first = assistant();
    first.querySelector('.answer')!.textContent = session.initial.answer;
    if (session.initial.view) attach(first, session.initial.view);
  }
  const end = count ?? session.events.length;
  for (let i = advance ? previewStep : 0; i < end; i++) apply(session.events[i], true);
  previewStep = end;
  follow = true;
  choices();
  syncInput();
  bottom();
}
function replaceSession(next?: Session) {
  const answer = model ? '想比较什么？把数据贴在这里，或从本周订单开始。' : '选择下方的本地示例，试试框选、读数和导出。';
  session = next ?? createSession({ answer }, skill.checked);
  prompt.value = '';
  renderUntil();
  // 即便在收到最终事件前刷新，也只恢复问题和手动重试按钮。
  if (pending) {
    record({ type: 'answer', status: 'stopped', text: '', modelText: '', error: '上次回复中断，可手动重试。', trace: { model: model ?? '未连接', skill: pending.question.skill }, at: Date.now(), elapsedMs: 0 });
    bottom();
  }
}

function complete(answer: Answer) {
  if (!generating) return;
  answer.at = Date.now();
  answer.elapsedMs = Math.round(performance.now() - generating.started);
  generating = undefined;
  record(answer);
  syncInput();
  choices();
  bottom();
}
function cancel() {
  if (!generating) return;
  const { ctl, answer } = generating;
  ctl.abort();
  complete({ ...answer, status: 'stopped', error: '已停止生成。' });
}
async function submit(text: string, retry?: Question) {
  if (!text.trim() || !model || generating || previewing) return;
  const question: Question = { type: 'ask', text, at: Date.now(), view: retry ? retry.view : current?.view, skill: skill.checked, retry: retry ? true : undefined };
  const request = nextRequest(history, text, question.view, { skill: question.skill, feedback });
  if (!retry) prompt.value = '';
  const ctl = new AbortController();
  const started = performance.now();
  const answer: Answer = { type: 'answer', at: question.at, status: 'ok', text: '', modelText: '', trace: { model, skill: question.skill }, elapsedMs: 0 };
  const initialView = current?.view;
  generating = { ctl, answer, started };
  record(question);
  follow = true;
  syncInput();
  choices();
  bottom();
  try {
    const result = await chat(
      request,
      ctl.signal,
      (delta) => {
        if (ctl !== generating?.ctl || !pending) return;
        answer.firstTextMs ??= Math.round(performance.now() - started);
        answer.modelText += delta;
        answer.text = answer.modelText;
        pending.answer.classList.remove('loading');
        pending.answer.textContent = answer.text;
        bottom();
      },
      (trace) => {
        answer.trace = trace;
      },
    );
    if (ctl !== generating?.ctl) return;
    if (result) {
      answer.text = result.caption;
      // 新图完整保留本轮快照。等待期间用户切换了图或调整参数时，下一问仍指向最后操作的卡片。
      answer.view = result.view;
      answer.activate = current?.view === initialView;
    }
    complete(answer);
  } catch (error) {
    if (ctl !== generating?.ctl) return;
    const message = error instanceof ChatError ? error.message : '对话服务连接中断，请重试。';
    complete({ ...answer, status: 'error', error: message, feedback: error instanceof ChatError ? error.feedback : undefined });
  }
}

form.onsubmit = (event) => {
  event.preventDefault();
  void submit(prompt.value.trim());
};
prompt.maxLength = MAX_PROMPT;
prompt.oninput = syncInput;
prompt.onkeydown = (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!generating) form.requestSubmit();
  }
};

stop.onclick = cancel;
window.addEventListener('pagehide', cancel);
context.onclick = () => {
  if (current) {
    const figure = figures.indexOf(current);
    if (current.view.selection.length) record({ type: 'select', figure, labels: [], at: Date.now() });
    else record({ type: 'detail', figure, at: Date.now() });
  }
  prompt.focus();
};
skill.onchange = () => record({ type: 'skill', enabled: skill.checked, at: Date.now() });
const newChat = document.querySelector<HTMLButtonElement>('.new-chat')!;
newChat.onclick = () => {
  cancel();
  panel.reset();
  replaceSession();
  prompt.focus();
};

async function start() {
  newChat.disabled = historyButton.disabled = skill.disabled = true;
  model = await getModel();
  const answer = model ? '这里有一周的示例订单。框选几天接着问，或者发一组自己的数据。' : '这里有一周的示例订单。试试框选几天，或切换到表格查看数据。';
  const view: View = { source: 'daily', chart: orderChart('daily', week, 'area'), selection: [] };
  replaceSession(panel.restore() ?? createSession({ answer, view }, true));
  newChat.disabled = false;
  status.dataset.ready = String(!!model);
  status.textContent = model ? model.replace(/^deepseek-/i, 'DeepSeek ').replace('flash', 'Flash') : '本地示例';
  prompt.disabled = !model;
  if (!model) prompt.placeholder = '对话需要本地 DeepSeek 服务';
  skill.closest('label')!.hidden = !model;
  disclosure.textContent = model ? '对话保存在本浏览器。发送时，问题、近期对话、当前图表及选区会交给 DeepSeek。' : '示例保存在本浏览器。启动本地 Playground 并配置 DEEPSEEK_API_KEY 后可对话。';
  bottom();
}
void start();
