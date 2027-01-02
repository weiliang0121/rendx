import { hourLabel } from './hourly-format';
import { isPatternIntent } from './hourly-transport';
import { patternFigure } from './pattern-figure';

import type { HourlyAnswer } from './hourly-answer';
import type { HourlyPattern } from './hourly-pattern';
import type { HourlyPlan } from './hourly-transport';
import type { PatternMark } from './pattern-figure';

const get = (id: string) => document.getElementById(id)!;
const modes = document.querySelectorAll<HTMLButtonElement>('[data-pattern]');
const marks = document.querySelectorAll<HTMLButtonElement>('[data-mark]');
const direction = get('pattern-side') as HTMLSelectElement;
const scope = get('pattern-hour') as HTMLSelectElement;

export interface HourlyTurn {
  request: HourlyPlan;
  answer: HourlyAnswer;
  question: string;
  trace: number;
}

export function mountReview(current: () => HourlyTurn, local: (plan: HourlyPlan) => void, browse: (index: number) => void) {
  for (let h = 0; h < 24; h++) scope.add(new Option(hourLabel(h), String(h)));
  const change = (intent: HourlyPlan['intent']) => local({ intent, ...(scope.value && { hour: Number(scope.value) }), mark: current().request.mark, ...(direction.value && { side: direction.value as HourlyPlan['side'] }) });
  get('discover').onclick = () => local({ intent: 'patterns' });
  get('analyze').onclick = () => local({ intent: 'patterns', hour: current().answer.plan.hour });
  direction.onchange = scope.onchange = () => change(current().request.intent);
  for (const b of modes) b.onclick = () => change(b.dataset.pattern as HourlyPlan['intent']);
  for (const b of marks)
    b.onclick = () => {
      const { plan } = current().answer;
      if (plan.mark !== b.dataset.mark) local({ ...plan, mark: b.dataset.mark as PatternMark });
    };
  get('earlier').onclick = () => browse(current().trace - 1);
  get('later').onclick = () => browse(current().trace + 1);
  return (dark: boolean) => {
    const { answer, request, trace } = current();
    const { pattern, plan } = answer;
    const active = isPatternIntent(request.intent);
    get('discover').setAttribute('aria-pressed', String(active));
    get('pattern-modes').hidden = !active;
    get('review').hidden = !pattern;
    if (!pattern) {
      get('trace').replaceChildren();
      get('dates').replaceChildren();
    }
    get('priority').hidden = request.intent !== 'patterns';
    if (!active) return;
    direction.value = request.side ?? '';
    for (const button of modes) button.setAttribute('aria-pressed', String(button.dataset.pattern === request.intent));
    scope.value = request.hour === undefined ? '' : String(request.hour);
    if (!pattern) return;
    for (const button of marks) button.setAttribute('aria-pressed', String(plan.mark === button.dataset.mark));
    const item = pattern.traces[trace];
    get('trace-title').textContent = item.title;
    get('trace-note').textContent = item.note;
    const total = pattern.traces.length;
    get('position').textContent = trace + 1 + ' / ' + total;
    (get('earlier') as HTMLButtonElement).disabled = trace === 0;
    (get('later') as HTMLButtonElement).disabled = trace === total - 1;
    calendar(pattern, trace, browse);
    const frame = get('trace-scroll');
    const width = Math.max(frame.clientWidth, 560);
    get('trace').innerHTML = patternFigure(item.plot, plan.mark!, width, dark);
    frame.scrollLeft = (width * (item.plot.start + item.plot.end + 1)) / (2 * item.plot.labels.length) - frame.clientWidth / 2;
  };
}

// 每行对应一个日期，着色格只表示被当前结论引用的测量。多段落在同一天时可依次查看。
function calendar(pattern: HourlyPattern, index: number, browse: (index: number) => void) {
  const { traces, dates } = pattern;
  const selected = traces[index].span;
  get('calendar').hidden = dates.length === 1;
  const days = get('dates');
  const retain = days.contains(document.activeElement);
  days.replaceChildren(
    ...dates.map((date) => {
      const segments = traces.filter((t) => t.span.cycle === date);
      const button = document.createElement('button');
      button.disabled = !segments.length;
      const active = date === selected.cycle;
      button.setAttribute('aria-pressed', String(active));
      button.setAttribute('aria-label', segments.length ? segments.map((s) => s.title).join('、') : date + ' 无匹配时段');
      button.title = button.getAttribute('aria-label')!;
      button.textContent = date.slice(5);
      for (const [i, time] of traces[0].plot.labels.entries()) {
        const cell = document.createElement('i');
        const hit = segments.find((t) => t.span.start <= i && t.span.end >= i);
        cell.title = date + ' ' + time;
        if (hit) {
          cell.dataset.match = hit === traces[index] ? 'selected' : 'other';
          cell.onclick = (event) => {
            event.stopPropagation();
            browse(traces.indexOf(hit));
          };
        }
        button.append(cell);
      }
      button.onclick = () => browse(traces.indexOf(segments[(segments.indexOf(traces[index]) + 1) % segments.length]));
      return button;
    }),
  );
  if (retain) days.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
}

export function highlightRows(turn: HourlyTurn) {
  const trace = turn.answer.pattern?.traces[turn.trace];
  for (const cell of get('rows').querySelectorAll<HTMLTableCellElement>('td')) {
    const date = cell.parentElement?.firstElementChild?.textContent;
    const slot = cell.cellIndex - 1;
    cell.toggleAttribute('data-trace', !!trace && date === trace.span.cycle && slot >= trace.span.start && slot <= trace.span.end);
  }
}
