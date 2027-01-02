import { createArchive } from './archive';
import { totalUsage } from './protocol';
import { decodeReferences } from './references';
import { describeStep, sessionTitle } from './session';
import type { FigureView, ModelUsage } from './protocol';
import type { Answer, Session } from './session';

function node<T extends HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
function button(text: string, run: () => void) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.onclick = run;
  return b;
}
function download(session: Session) {
  const href = URL.createObjectURL(new Blob([JSON.stringify(session, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = 'rendx-session-' + session.id + '.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export function turnDetails(event: Answer, source?: FigureView) {
  const details = document.createElement('details');
  details.className = 'turn-details';
  const { trace, elapsedMs, firstTextMs } = event;
  const calculated = trace.tool?.name === 'calculate_chart';
  const usage = totalUsage(trace);
  const { repair } = trace;
  const summary = document.createElement('summary');
  const time = (ms: number) => (ms / 1000).toFixed(2) + ' 秒';
  const tokens = ({ input, output }: ModelUsage) => '输入 ' + input + ' · 输出 ' + output + ' tokens';
  const labels = [time(elapsedMs)];
  if (usage) {
    const { input, output, total } = usage;
    Object.assign(details.dataset, { input: String(input), output: String(output), total: String(total) });
    labels.push(total + ' tokens');
  }
  if (repair) labels.push('自动纠错');
  // 只有宿主实际接收到图，文字里的“已修改”才有对应操作。
  if (calculated) labels.push('图表计算，未改图');
  else if (trace.tool?.name === 'query_dataset') labels.push(event.status !== 'ok' ? '数据集查询，未完成' : event.view ? '数据集查询，已新增图表' : '数据集合计');
  else if (trace.tool?.name === 'transform_chart') labels.push(event.view ? '数据变换，已新增图表' : '数据变换，未改图');
  else if (trace.tool?.name === 'ask_clarification') labels.push('澄清详情');
  else if (event.status === 'ok' && !event.view) labels.push('仅文字，未改图', '回复详情');
  else labels.push(event.view || trace.tool || repair ? '绘图详情' : '回复详情');
  if (trace.references) labels.push('ID 引用');
  summary.textContent = labels.join(' · ');
  const body = document.createElement('pre');
  const lines = [trace.model + ' · Skill ' + (trace.skill ? '开启' : '关闭') + (trace.calculate ? ' · 读图计算开启' : '')];
  if (trace.transform) lines.push('数据变换开启');
  if (trace.dataset) lines.push('门店经营 · ' + (trace.dataset === 'schema' ? '模型仅接收本轮问题与数据说明' : '全量明细对照'));
  if (trace.references) lines.push('按 ID 引用数据');
  if (event.replace) lines.push('更新图 ' + (event.replace.figure + 1) + ' · 版本 ' + event.replace.revision + ' → ' + (event.replace.revision + 1));
  if (firstTextMs !== undefined) lines.push('首段文字 ' + time(firstTextMs));
  if (usage) lines.push((repair ? '合计 ' : '') + tokens(usage));
  if (repair) {
    lines.push('首次调用 ' + repair.tool.name + '\n' + repair.tool.arguments, '纠错原因\n' + repair.reason);
    if (repair.usage) lines.push('首次调用 ' + tokens(repair.usage));
    if (trace.usage) lines.push('纠错调用 ' + tokens(trace.usage));
  }
  if (event.modelText) lines.push((calculated || trace.tool?.name === 'query_dataset' ? '宿主计算结果\n' : '模型原文\n') + event.modelText);
  if (trace.tool) {
    const call = (repair ? '纠错调用 ' : '') + trace.tool.name + '\n' + trace.tool.arguments;
    if (trace.references && source && (trace.tool.name === 'transform_chart' || trace.tool.name === 'calculate_chart')) {
      // 将原名和原始参数放在详情开头，避免长调用把核对信息挤出可见区。
      try {
        const resolved = decodeReferences(trace.tool.name, JSON.parse(trace.tool.arguments), source);
        lines.unshift('对应的原名与操作\n' + JSON.stringify(resolved), call);
      } catch {
        lines.unshift('未能在提问时的图中解析这些引用。', call);
      }
    } else lines.push(call);
  }
  if (event.feedback) lines.push('校验反馈\n' + event.feedback);
  if (event.view?.source === 'diagram') lines.push('配图数据\n' + JSON.stringify(event.view.diagram, null, 2));
  else if (event.view) {
    if (event.view.detail) lines.push('生成时的视图\n' + JSON.stringify(event.view.detail, null, 2));
    lines.push('图表数据\n' + JSON.stringify(event.view.chart, null, 2));
  }
  body.textContent = lines.join('\n\n');
  details.append(summary, body);
  return details;
}

interface Controls {
  current: () => Session;
  switchTo: (next?: Session) => void;
  preview: (count?: number) => void;
}

export function createSessionPanel(controls: Controls) {
  const archive = createArchive();
  const notice = node('archive-notice');
  const dialog = node<HTMLDialogElement>('sessions');
  const list = node('session-list');
  const historyButton = node<HTMLButtonElement>('history');
  const replay = node('replay');
  const step = node<HTMLInputElement>('step');
  const previous = node<HTMLButtonElement>('previous-step');
  const next = node<HTMLButtonElement>('next-step');
  const play = node<HTMLButtonElement>('play-pause');
  let timer: number | undefined;

  function access<T>(action: () => T) {
    try {
      return action();
    } catch (error) {
      notice.hidden = false;
      notice.textContent = error instanceof Error && !(error instanceof DOMException) ? error.message : '无法读写浏览器存储。请从历史中导出当前会话。';
      return undefined;
    }
  }
  function pause() {
    clearInterval(timer);
    timer = undefined;
    play.textContent = '播放';
  }
  function seek(index: number) {
    const events = controls.current().events;
    step.value = String(index);
    previous.disabled = index === 0;
    next.disabled = index === events.length;
    node('step-count').textContent = index + ' / ' + events.length;
    node('step-name').textContent = describeStep(events[index - 1]) ?? '生成中断';
    controls.preview(index);
    if (next.disabled) pause();
  }
  function playback(open: boolean) {
    pause();
    replay.hidden = !open;
    node('input-area').hidden = open;
    node('messages').inert = open;
    historyButton.disabled = open;
    if (open) {
      step.max = String(controls.current().events.length);
      seek(0);
      play.focus();
    } else {
      controls.preview();
      node('prompt').focus();
    }
  }
  play.onclick = () => {
    if (timer !== undefined) return pause();
    if (next.disabled) seek(0);
    play.textContent = '暂停';
    timer = window.setInterval(() => seek(step.valueAsNumber + 1), 1200);
  };
  step.oninput = () => {
    pause();
    seek(step.valueAsNumber);
  };
  previous.onclick = () => {
    pause();
    seek(step.valueAsNumber - 1);
  };
  next.onclick = () => {
    pause();
    seek(step.valueAsNumber + 1);
  };
  node('exit-replay').onclick = () => playback(false);
  node('close-sessions').onclick = () => dialog.close();

  function showList() {
    list.replaceChildren();
    const current = controls.current();
    const stored = access(() => archive.list()) ?? [];
    const saved = stored.find((item) => item.id === current.id);
    const sessions = stored.filter((item) => item.id !== current.id);
    if (current.events.length) sessions.unshift(current);
    if (!sessions.length) list.textContent = '发送第一条消息或在图上操作后，会话会自动保存在这里。';
    for (const item of sessions) {
      const active = item.id === current.id;
      const row = document.createElement('section');
      const title = document.createElement('h3');
      title.textContent = sessionTitle(item);
      const counts = item.events.filter((step) => step.type === 'ask' && !step.retry).length;
      const sub = document.createElement('p');
      sub.textContent = [active ? '当前会话' : '', new Date(item.updatedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }), counts + ' 轮', item.events.length + ' 步'].filter(Boolean).join(' · ');
      function enter(replay: boolean) {
        dialog.close();
        if (!active) {
          const target = access(() => archive.open(item.id));
          if (!target) return;
          controls.switchTo(target);
          notice.hidden = true;
        }
        if (replay) playback(true);
      }
      const actions = document.createElement('div');
      actions.className = 'session-actions';
      const remove = button('删除', () => {
        if (!window.confirm('删除这条本地会话和所有图表？')) return;
        dialog.close();
        const removed = access(() => {
          archive.remove(item.id);
          return true;
        });
        if (removed && active) controls.switchTo();
      });
      remove.className = 'remove-session';
      actions.append(
        button(active ? '继续' : '打开', () => enter(false)),
        button('回放', () => enter(true)),
        button('导出 JSON', () => download(item)),
        remove,
      );
      if (active && saved && JSON.stringify(current) !== JSON.stringify(saved)) {
        const conflict = button('重新载入已保存的版本', () => {
          if (!window.confirm('载入本地版本会替换当前页面的未保存内容。继续？')) return;
          const latest = access(() => archive.open(item.id));
          if (!latest) return;
          dialog.close();
          notice.hidden = true;
          controls.switchTo(latest);
        });
        row.append(conflict);
      }
      row.append(title, sub, actions);
      list.append(row);
    }
  }

  historyButton.onclick = () => {
    showList();
    dialog.showModal();
  };

  return {
    restore: () => access(() => archive.current()),
    reset() {
      if (!replay.hidden) playback(false);
      access(() => archive.reset());
    },
    save(session: Session) {
      access(() => {
        archive.save(session);
        notice.hidden = true;
      });
    },
  };
}
