import { addChart } from '../../playground/agent/src/card';
import { figureTitle } from '../../playground/agent/src/protocol';
import { reduceFigure } from '../../playground/agent/src/replay';

import type { FigureState, ReplayFrame } from '../../playground/agent/src/replay';

const get = (id: string) => document.getElementById(id)!;
const button = (id: string) => get(id) as HTMLButtonElement;
const frames: ReplayFrame[] = JSON.parse(get('frames').textContent!);
const scheme = matchMedia('(prefers-color-scheme: dark)');
const host = get('figure');
const mode = button('mode');
const reset = button('reset');
let index = frames.length - 1;
let card: ReturnType<typeof addChart> | undefined;

const steps = frames.map((frame, i) => {
  const step = document.createElement('button');
  const number = document.createElement('span');
  number.textContent = String(i + 1).padStart(2, '0');
  step.append(number, frame.label);
  step.onclick = () => show(i);
  get('steps').append(step);
  return step;
});

function dispose() {
  card?.dispose();
  card = undefined;
  host.replaceChildren();
}

function adjusted() {
  reset.hidden = false;
  get('description').textContent = '临时调整仅在当前步骤有效';
}

function showDiagram(frame: ReplayFrame) {
  const selector = `[data-steps~="${frame.step}"]`;
  const history = document.querySelector<HTMLTemplateElement>('#history');
  const snapshot = get('static').querySelector(selector) ?? history?.content.querySelector(selector);
  const copy = snapshot!.cloneNode(true) as HTMLElement;
  const details = copy.querySelector('details')!;
  details.open = frame.table;
  details.ontoggle = () => {
    if (details.isConnected && details.open !== frame.table) adjusted();
  };
  host.append(copy);
}

function showFigure(frame: ReplayFrame) {
  let state: FigureState = frame;
  if (state.view.source === 'diagram') return showDiagram(frame);
  card = addChart(
    host,
    state.view,
    (action) => {
      if (!card || action.type === 'export') return;
      state = reduceFigure(state, action);
      if (action.type === 'table') card.showTable(action.open, action.panel);
      else if (state.view.source !== 'diagram') card.update(state.view, action.type === 'select' ? action.panel : undefined);
      adjusted();
    },
    scheme.matches,
  );
  card.showTable(state.table);
  card.showTable(state.relatedTable, 'related');
}

function show(next: number) {
  dispose();
  index = next;
  const frame = frames[index];
  get('interactive').hidden = false;
  document.documentElement.classList.toggle('dark', scheme.matches);
  try {
    showFigure(frame);
  } catch {
    readStatic();
    return;
  }

  get('static').hidden = true;
  mode.textContent = '静态阅读';
  reset.hidden = true;
  button('previous').disabled = index === 0;
  button('next').disabled = index === frames.length - 1;
  steps.forEach((step, i) => step.setAttribute('aria-current', i === index ? 'step' : 'false'));
  get('position').textContent = index + 1 + ' / ' + frames.length;
  get('description').textContent = '图 ' + (frame.figure + 1) + ' · ' + figureTitle(frame.view);
  // 只滚动步骤列表，避免切换时把页面标题移出视口。
  const list = get('steps');
  const current = steps[index];
  if (current.offsetTop < list.scrollTop || current.offsetTop + current.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = current.offsetTop;
}

function readStatic() {
  dispose();
  document.documentElement.classList.remove('dark');
  get('interactive').hidden = true;
  get('static').hidden = false;
  mode.textContent = '交互回放';
}

button('previous').onclick = () => show(index - 1);
button('next').onclick = () => show(index + 1);
reset.onclick = () => show(index);
mode.onclick = () => (get('interactive').hidden ? show(index) : readStatic());
mode.hidden = false;
scheme.addEventListener('change', () => {
  if (get('interactive').hidden) return;
  document.documentElement.classList.toggle('dark', scheme.matches);
  card?.setTheme(scheme.matches);
});
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) dispose();
});
show(index);
