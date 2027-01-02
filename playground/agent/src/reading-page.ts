import { mountThemeToggle, onThemeChange, themeState } from '../../shared/src/theme';
import { mountReadingFigure } from './reading-figure';
import { studyOrder } from './reading-order';
import { READING_VERSION, summarizeReading } from './reading-results';
import { PRACTICE_TASK, READING_TASKS, taskPresentation } from './reading-tasks';
import { createReadingTimer } from './reading-timer';

import type { ReadingMode } from './reading-order';
import type { ReadingReport, ReadingTrial } from './reading-results';
import type { ReadingTask } from './reading-tasks';

const MODES = { plain: '普通图', annotated: '标注图', adaptive: '按需回答' };
const get = (id: string) => document.getElementById(id)!;
const theme = mountThemeToggle(document.querySelector('.topbar-end'))!;
const viewer = get('review-question') as HTMLSelectElement;
const url = new URL(document.baseURI);
const trials: ReadingTrial[] = [];
let group: number;
let order: ReturnType<typeof studyOrder>;
let state: 'preparing' | 'active' | 'between' | 'complete' = 'preparing';
let timer: ReturnType<typeof createReadingTimer> | undefined;
let current: { task: ReadingTask; mode: ReadingMode } = { task: PRACTICE_TASK, mode: 'annotated' };
let dispose: (() => void) | undefined;
let reviewing: ReadingMode;
let frame = 0;

function clearFigure() {
  cancelAnimationFrame(frame);
  dispose?.();
  dispose = undefined;
}

function updateProgress() {
  get('progress').setAttribute('aria-valuenow', String(trials.length));
  Array.from(get('progress').children).forEach((el, i) => el.toggleAttribute('data-done', i < trials.length));
}

function renderTrial() {
  const { task, mode } = current;
  const practice = task === PRACTICE_TASK;
  const trial = get('trial');
  state = 'preparing';
  clearFigure();
  get('break').hidden = true;
  get('intro').hidden = !practice;
  get('policy').hidden = !practice;
  get('pause').hidden = practice;
  get('skip').hidden = practice;
  theme.disabled = !practice;
  get('step').textContent = practice ? '练习题 · 不计时' : '第 ' + (trials.length + 1) + ' 题 / 共 ' + order.length + ' 题';
  get('question').textContent = task.question;
  get('choices').replaceChildren(
    ...task.options.map((option, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      const key = document.createElement('kbd');
      key.textContent = String(i + 1);
      key.setAttribute('aria-hidden', 'true');
      button.setAttribute('aria-keyshortcuts', String(i + 1));
      button.append(key, option);
      button.onclick = () => submit(i);
      return button;
    }),
  );
  // 先按实际宽度完成布局。题目、图与选项在同一帧可见，准备时间不进记录。
  trial.style.visibility = 'hidden';
  trial.hidden = false;
  dispose = mountReadingFigure(get('figure'), taskPresentation(task, mode), mode, themeState().dark);
  window.scrollTo(0, 0);
  frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      if (!practice && document.hidden) return pause();
      trial.style.visibility = 'visible';
      if (!practice) get('question').focus({ preventScroll: true });
      state = 'active';
      timer?.start();
    });
  });
}

function rest(status: string, notice: string, guidance: string, action: string, next: () => void) {
  state = 'between';
  clearFigure();
  get('trial').hidden = true;
  get('intro').hidden = true;
  get('status').textContent = status;
  get('notice').textContent = notice;
  get('guidance').textContent = guidance;
  get('continue').textContent = action;
  get('continue').onclick = () => {
    if (state === 'between') next();
  };
  get('break').hidden = false;
  window.scrollTo(0, 0);
  get('continue').focus({ preventScroll: true });
}

function nextTrial() {
  current = order[trials.length];
  timer = createReadingTimer();
  renderTrial();
}

function pause() {
  if (!timer || (state !== 'active' && state !== 'preparing')) return;
  const guidance = state === 'preparing' ? '题目显示后开始计时。' : '继续作答后仍会判分。本题用时不计入中位数。';
  timer.pause();
  rest('第 ' + (trials.length + 1) + ' 题', '已暂停', guidance, '继续本题', renderTrial);
}

function submit(choice: number | null) {
  if (state !== 'active') return;
  const { task, mode } = current;
  if (!timer) {
    const feedback = choice === task.correct ? '练习答对了' : '练习答案为 ' + task.options[task.correct];
    return rest(feedback, task.explanation, '正式题显示后开始计时，选定答案后停表。题间可以休息，全部完成后再看答案。', '开始第 1 题', nextTrial);
  }
  const timing = timer.finish();
  trials.push({ id: task.id, mode, choice, ...timing });
  timer = undefined;
  updateProgress();
  if (trials.length === order.length) return complete();
  rest('已完成 ' + trials.length + ' / ' + order.length, choice === null ? '本题已跳过' : '答案已记录', '现在不计时。准备好了再继续。', '开始第 ' + (trials.length + 1) + ' 题', nextTrial);
}

function save(report: ReadingReport) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' }));
  link.download = 'rendx-reading-v' + report.version + '-' + report.group + '-' + report.session.slice(0, 8) + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function seconds(ms: number | null) {
  return ms === null ? '—' : (ms / 1000).toFixed(2) + ' 秒';
}

function showComparison(onMode: (mode: ReadingMode) => void) {
  for (const mode of Object.keys(MODES) as ReadingMode[]) {
    const toggle = document.createElement('button');
    toggle.textContent = MODES[mode];
    toggle.dataset.mode = mode;
    toggle.onclick = () => onMode(mode);
    get('compare').append(toggle);
  }
  get('review').hidden = false;
}

function drawComparison(task: ReadingTask, mode: ReadingMode) {
  reviewing = mode;
  get('review-title').textContent = task.question;
  for (const button of get('compare').querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  clearFigure();
  dispose = mountReadingFigure(get('comparison'), taskPresentation(task, mode), mode, themeState().dark);
}

function preview() {
  get('group').textContent = '仅预览，不记录作答';
  get('progress').hidden = true;
  get('review-label').textContent = '选择题目';
  READING_TASKS.forEach((_, i) => viewer.add(new Option('第 ' + (i + 1) + ' 题', String(i + 1))));
  viewer.value = url.searchParams.get('review')!;
  if (viewer.selectedIndex < 0) viewer.selectedIndex = 0;

  const link = document.createElement('a');
  link.textContent = '试试自动布局';
  viewer.after(link);

  function show(mode: ReadingMode) {
    link.href = './annotations.html?sample=' + READING_TASKS[viewer.selectedIndex].id;
    url.searchParams.set('review', viewer.value);
    if (mode === 'annotated') url.searchParams.delete('mode');
    else url.searchParams.set('mode', mode);
    history.replaceState(history.state, '', url);
    drawComparison(READING_TASKS[viewer.selectedIndex], mode);
  }
  showComparison(show);
  viewer.onchange = () => show(reviewing);
  watchTheme(() => drawComparison(READING_TASKS[viewer.selectedIndex], reviewing));
  const mode = url.searchParams.get('mode');
  show(mode === 'plain' || mode === 'adaptive' ? mode : 'annotated');
}

function review(mode: ReadingMode) {
  const i = viewer.selectedIndex;
  const { task } = order[i];
  const trial = trials[i];
  get('original').textContent = '作答时使用' + MODES[trial.mode] + ' · ' + (trial.interrupted ? '中断，未计时' : trial.choice === null ? '已跳过' : seconds(trial.elapsedMs));
  const selection = document.createElement('span');
  selection.textContent = '你的选择　' + (trial.choice === null ? '跳过' : task.options[trial.choice]);
  const answer = document.createElement('span');
  answer.textContent = '正确答案　' + task.options[task.correct];
  get('answers').replaceChildren(selection, answer);
  get('reason').textContent = task.explanation;
  drawComparison(task, mode);
}

function complete() {
  state = 'complete';
  clearFigure();
  get('trial').hidden = true;
  const report: ReadingReport = { version: READING_VERSION, session: crypto.randomUUID(), group, trials };
  const { modes } = summarizeReading([report]);
  const total = (key: 'correct' | 'skipped' | 'interrupted') => modes.reduce((n, m) => n + m[key], 0);
  get('score').textContent = '答对 ' + total('correct') + ' / ' + order.length + ' 题';
  get('summary').textContent = '跳过 ' + total('skipped') + ' 题，' + total('interrupted') + ' 题计时中断。记录仅保留在本页，刷新前可下载。';
  const table = get('stats') as HTMLTableSectionElement;
  for (const mode of modes) {
    const row = table.insertRow();
    for (const value of [MODES[mode.mode], mode.correct + ' / ' + mode.total, String(mode.timed), seconds(mode.medianMs)]) row.insertCell().textContent = value;
  }
  get('download').onclick = () => save(report);
  get('results').hidden = false;
  trials.forEach(({ choice }, i) => {
    const status = choice === null ? '跳过' : choice === order[i].task.correct ? '答对' : '答错';
    viewer.add(new Option('第 ' + (i + 1) + ' 题 · ' + status, String(i)));
  });
  viewer.selectedIndex = Math.max(
    0,
    trials.findIndex((trial, i) => trial.choice !== order[i].task.correct),
  );
  viewer.onchange = () => review(trials[viewer.selectedIndex].mode);
  theme.disabled = false;
  showComparison(review);
  review(trials[viewer.selectedIndex].mode);
  window.scrollTo(0, 0);
  get('score').focus({ preventScroll: true });
}

function watchTheme(redraw: () => void) {
  const off = onThemeChange(redraw);
  window.addEventListener('pagehide', (event) => {
    if (event.persisted) return pause();
    off();
    clearFigure();
  });
}

function start(requested: string | null) {
  group = requested === null ? 1 + Math.floor(Math.random() * 6) : Number(requested);
  order = studyOrder(group);
  get('group').textContent = '第 ' + group + ' 组';
  get('progress').replaceChildren(...order.map(() => document.createElement('span')));
  get('skip').onclick = () => submit(null);
  get('pause').onclick = pause;
  document.addEventListener('keydown', (event) => {
    if (state !== 'active' || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !/^[1-4]$/.test(event.key)) return;
    event.preventDefault();
    submit(Number(event.key) - 1);
  });
  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  watchTheme(() => {
    if (state === 'complete') review(reviewing);
    else if (timer) pause();
    else if (state !== 'between') renderTrial();
  });
  renderTrial();
}

const requested = url.searchParams.get('group');
if (url.searchParams.has('review')) preview();
else if (requested !== null && !/^[1-6]$/.test(requested)) {
  rest('组号无效', '请使用 1 至 6 的组号', '也可以不指定组号，由浏览器随机分配。', '随机分组', () => location.replace('./reading.html'));
} else start(requested);
