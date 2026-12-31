import { mountThemeToggle, onThemeChange, themeState } from '../../shared/src/theme';
import { addChart } from './card';
import { addDiagram } from './diagram-card';
import { diagramNames, resolveDiagram } from './diagram-spec';
import { MAX_PROMPT, figureTitle, orderChart, orders, relatedChart } from './protocol';
import { createAgentFigures } from './replay';
import { createSession } from './session';
import { createSessionPanel, turnDetails } from './session-panel';
import { examples, promptsFor } from './suggestions';
import { ChatError, chat, getModel, nextRequest } from './transport';

import type { ExampleAction } from './suggestions';
import type { Answer, ChartAction, Question, Session, SessionEvent } from './session';
import type { ChatMessage, ChatRequest, FigureView, View } from './protocol';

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
const repair = document.querySelector<HTMLInputElement>('#repair')!;
const target = document.querySelector<HTMLSelectElement>('#target')!;
const historyButton = document.querySelector<HTMLButtonElement>('#history')!;
const week = orders.map((row) => row.day);

interface Card {
  card: ReturnType<typeof addChart | typeof addDiagram>;
  option: HTMLOptionElement;
}
const cards: Card[] = [];
let figures = createAgentFigures();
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
onThemeChange(({ dark }) => cards.forEach(({ card }) => card.setTheme(dark)));

function bottom() {
  if (follow) thread.scrollTop = thread.scrollHeight;
}
// 按需加载的配图稍后才有实际高度。用户向上阅读历史时不要抢回滚动位置。
new ResizeObserver(bottom).observe(messages);
thread.onscroll = () => {
  follow = thread.scrollHeight - thread.clientHeight - thread.scrollTop < 48;
};

function assistant() {
  const article = document.querySelector<HTMLTemplateElement>('#assistant')!.content.firstElementChild!.cloneNode(true) as HTMLElement;
  messages.append(article);
  return article;
}

function viewLabel(view: FigureView) {
  if (view.source === 'diagram') return diagramNames[view.diagram.kind] + ' · ' + view.diagram.title;
  const { selection, detail } = view;
  const range = selection.length > 3 ? selection[0] + ' 至 ' + selection[selection.length - 1] : selection.join('、');
  const title = detail?.type === 'dispatch' ? '一号仓 ' + detail.percent + '%' : detail?.focus === 'related' ? relatedChart(view).title : view.chart.title;
  return [detail?.type === 'linked' ? '双图联动' : detail ? '分流模拟' : '', title, range].filter(Boolean).join(' · ');
}

function reflectActive() {
  const {
    target: { figure },
    state: { view },
  } = figures.active!;
  if (target.value !== 'new') target.value = String(figure);
  context.hidden = view.source === 'diagram' || (!view.selection.length && !view.detail);
  context.textContent = viewLabel(view);
  context.title = view.source !== 'diagram' && view.selection.length ? '清除选区' : '返回单图';
  context.setAttribute('aria-label', context.title + ' ' + context.textContent);
  choices();
}

function showChart(article: HTMLElement, view: FigureView, result?: Answer, question?: Question) {
  if (question?.target && !result?.replace) {
    const outcome = figures.preview(question.target, view);
    const incompatible = !outcome.ok && outcome.reason === 'incompatible';
    const note = document.createElement('div');
    note.className = 'notice';
    note.textContent = (incompatible ? '数据来源或内容已变化' : '等待期间图表状态已变化') + '，保留图 ' + (question.target.figure + 1) + '，结果另存为图 ' + (cards.length + 1) + '。';
    article.append(note);
  }
  const {
    target: { figure },
    state,
  } = figures.draw(view, result?.activate, result?.replace);
  const name = '图 ' + (figure + 1);
  const label = document.createElement('span');
  label.className = 'figure-label';
  label.textContent = name;
  article.querySelector('.byline')!.append(label);
  if (result?.replace) {
    // 移动同一张卡片。旧回复保留当时的说明和数据快照。
    const { card } = cards[figure];
    const link = document.createElement('button');
    link.type = 'button';
    link.className = 'figure-link';
    link.textContent = name + ' 已更新，查看最新图 ↓';
    link.onclick = () => card.element.scrollIntoView({ block: 'center' });
    card.element.replaceWith(link);
    article.append(card.element);
    if ('update' in card && state.view.source !== 'diagram') card.replace(state.view);
    else if (!('update' in card) && state.view.source === 'diagram') card.replace(state.view);
    else throw new Error('图号与视图类型不匹配。');
  } else {
    const emit = (action: ChartAction) => record({ ...action, figure, at: Date.now() });
    const dark = themeState().dark;
    const card = state.view.source === 'diagram' ? addDiagram(article, state.view, emit, dark) : addChart(article, state.view, emit, dark);
    card.element.dataset.figure = String(figure);
    const option = new Option('', String(figure));
    cards.push({ card, option });
    target.add(option);
    target.hidden = false;
  }
  cards[figure].option.textContent = '更新' + name + ' · ' + figureTitle(state.view);
  if (result?.activate !== false) reflectActive();
}

// 仅文字也可能是正常的读图回复。让用户决定要不要再问一次，不能自动重试。
function canRequestDrawing() {
  const events = session.events;
  let index = events.length - 1;
  while (index >= 0 && (events[index].type === 'skill' || events[index].type === 'export')) index--;
  const turn = events[index];
  const ask = events[index - 1];
  const current = figures.active?.target;
  if (turn?.type !== 'answer' || turn.status !== 'ok' || turn.view || turn.trace.tool) return false;
  if (ask?.type !== 'ask' || !ask.target || !current || target.value === 'new') return false;
  return current.figure === ask.target.figure && current.revision === ask.target.revision;
}

function choices() {
  suggestions.replaceChildren();
  messages.querySelector('#request-drawing')?.remove();
  if (generating || previewing) return;
  if (model && canRequestDrawing()) {
    const text = '请调用绘图工具，按上一条要求改图';
    const draw = document.createElement('button');
    draw.type = 'button';
    draw.id = 'request-drawing';
    draw.textContent = text;
    draw.onclick = () => {
      if (canRequestDrawing()) void submit(text);
    };
    messages.querySelector('.assistant:last-child .turn-details summary')?.after(draw);
  }
  const view = figures.active?.state.view;
  const prompts = model ? promptsFor(view).map((text) => ({ text, action: undefined })) : examples(target.value === 'new' ? undefined : view);
  for (const { text, action } of prompts) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.onclick = () => void submit(text, undefined, action);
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
  skill.disabled = repair.disabled = !!generating || !model;
  target.disabled = !!generating || previewing;
}

function addQuestion({ text, view, target: requested }: Question) {
  const bubble = document.createElement('div');
  bubble.className = 'question';
  if (view && (requested || view.source === 'diagram' || view.selection.length || view.detail)) {
    const badge = document.createElement('small');
    badge.textContent = (requested ? '更新图 ' + (requested.figure + 1) + ' · ' : '') + viewLabel(view);
    bubble.append(badge);
  }
  bubble.append(text);
  messages.append(bubble);
}

function startQuestion(question: Question) {
  if (question.retry) messages.lastElementChild?.remove();
  else {
    messages.querySelector('.notice button')?.remove();
    target.value = question.target ? String(question.target.figure) : 'new';
    if (question.target) {
      figures.focus(question.target.figure);
      reflectActive();
    }
    addQuestion(question);
  }
  const article = assistant();
  const answer = article.querySelector<HTMLElement>('.answer')!;
  answer.classList.add('loading');
  answer.textContent = previewing ? '等待回复' : '正在思考…';
  pending = { question, article, answer };
}

// 回放与实时回复共用相同的历史截断规则。
function requestFor(question: Question) {
  return nextRequest(history, question.text, question.view, { skill: question.skill, repair: question.repair, feedback });
}

function finishAnswer(result: Answer) {
  const { article, answer, question } = pending!;
  pending = undefined;
  answer.classList.remove('loading');
  answer.textContent = result.text;
  if (result.status === 'ok') {
    if (result.view) showChart(article, result.view, result, question);
    const request = requestFor(question);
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
    case 'select':
    case 'detail':
    case 'table': {
      const { state } = figures.interact(event);
      const { card } = cards[event.figure];
      if (event.type === 'table') {
        card.showTable(event.open, event.panel);
        break;
      }
      if (!('update' in card) || state.view.source === 'diagram') throw new Error('配图不支持选区操作。');
      card.update(state.view, !restoring && event.type === 'select' ? event.panel : undefined);
      reflectActive();
      break;
    }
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
    for (const { card } of cards.splice(0)) card.dispose();
    target.length = 1;
    target.value = 'new';
    target.hidden = true;
    messages.replaceChildren();
    history = [];
    figures = createAgentFigures();
    pending = undefined;
    feedback = undefined;
    context.hidden = true;
    skill.checked = session.skill;
    const first = assistant();
    first.querySelector('.answer')!.textContent = session.initial.answer;
    if (session.initial.view) showChart(first, session.initial.view);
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
  const answer = model ? '贴一组数据，或描述一段流程。我可以画图表、架构图和时序图。' : '选择一个本地示例，试试框选数据、查看流程或更新同一张图。';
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
async function submit(text: string, retry?: Question, example?: ExampleAction) {
  if (!text.trim() || (!model && !example) || generating || previewing) return;
  const current = figures.active;
  const requested = retry ? retry.target : target.value !== 'new' ? current?.target : undefined;
  const question: Question = {
    type: 'ask',
    text,
    at: Date.now(),
    view: retry ? retry.view : current?.state.view,
    target: requested,
    skill: !example && skill.checked,
    // 重试沿用问题与视图，额外调用始终以当前页面的勾选为准。
    repair: !example && repair.checked ? true : undefined,
    retry: retry ? true : undefined,
  };
  const request = requestFor(question);
  if (!retry) prompt.value = '';
  const ctl = new AbortController();
  const started = performance.now();
  const answer: Answer = { type: 'answer', at: question.at, status: 'ok', text: '', modelText: '', trace: { model: model ?? '本地示例', skill: question.skill }, elapsedMs: 0 };
  generating = { ctl, answer, started };
  record(question);
  follow = true;
  syncInput();
  choices();
  bottom();
  try {
    const result = example
      ? 'kind' in example
        ? resolveDiagram(example)
        : (await import('./resolve-chart')).resolveChart(example, question.view?.source === 'diagram' ? undefined : question.view)
      : await chat(
          request,
          ctl.signal,
          (delta) => {
            // 纠错中仅显示进度，直到整轮校验通过再显示最终图表和说明。
            if (ctl !== generating?.ctl || !pending || answer.trace.repair) return;
            answer.firstTextMs ??= Math.round(performance.now() - started);
            answer.modelText += delta;
            answer.text = answer.modelText;
            pending.answer.classList.remove('loading');
            pending.answer.textContent = answer.text;
            bottom();
          },
          (trace) => {
            if (ctl !== generating?.ctl || !pending) return;
            if (trace.tool?.name === 'ask_clarification' || (trace.repair && !answer.trace.repair)) {
              answer.text = answer.modelText = '';
              pending.answer.classList.add('loading');
              pending.answer.textContent = trace.repair ? '绘图参数校验失败，正在自动纠错…' : '正在确认问题…';
              bottom();
            }
            answer.trace = trace;
          },
        );
    if (ctl !== generating?.ctl) return;
    if (result) {
      answer.text = result.caption;
      answer.view = result.view;
      // 即使选区先变更再还原，也不能让旧回复覆盖等待期间的操作。
      if (requested && figures.preview(requested, result.view).ok) answer.replace = requested;
      answer.activate = requested ? !!answer.replace : figures.active === current;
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
target.onchange = () => {
  if (target.value === 'new') choices();
  else {
    figures.focus(Number(target.value));
    reflectActive();
  }
};
context.onclick = () => {
  const current = figures.active;
  if (current && current.state.view.source !== 'diagram') {
    const { figure } = current.target;
    if (current.state.view.selection.length) record({ type: 'select', figure, labels: [], at: Date.now() });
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
  newChat.disabled = historyButton.disabled = skill.disabled = repair.disabled = true;
  repair.checked = false;
  model = await getModel();
  const answer = model ? '框选几天追问订单，或描述一段业务流程，让我画出各个环节。' : '框选几天查看订单，或从下方示例切换到流程图、架构图和时序图。';
  const view: View = { source: 'daily', chart: orderChart('daily', week, 'area'), selection: [] };
  replaceSession(panel.restore() ?? createSession({ answer, view }, true));
  newChat.disabled = false;
  status.dataset.ready = String(!!model);
  status.textContent = model ? model.replace(/^deepseek-/i, 'DeepSeek ').replace('flash', 'Flash') : '本地示例';
  prompt.disabled = !model;
  if (!model) prompt.placeholder = '对话需要本地 DeepSeek 服务';
  skill.closest('label')!.hidden = !model;
  repair.closest('label')!.hidden = !model;
  document.querySelector<HTMLElement>('#repair-hint')!.hidden = !model;
  disclosure.textContent = model ? '对话保存在本浏览器。发送时，问题、近期对话、当前图表及选区会交给 DeepSeek。' : '示例保存在本浏览器。启动本地 Playground 并配置 DEEPSEEK_API_KEY 后可对话。';
  bottom();
}
void start();
