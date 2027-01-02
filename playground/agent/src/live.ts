import { App } from '@weiliang0121/rendx-engine';

import { mountThemeToggle, onThemeChange, themeState } from '../../shared/src/theme';
import { createLivePlayer } from './live-player';
import { orders } from './protocol';

import type { ChartSession, ChartThemeSpec } from '@weiliang0121/rendx-chart-plugin';
import type { Phase } from './live-player';
import type { LiveFrame } from './live-source';

const get = (id: string) => document.getElementById(id)!;
const button = (id: string) => get(id) as HTMLButtonElement;
const plot = get('plot');
const events = get('events');
const state = get('state');
const connection = button('connection');
const cancel = button('cancel');
const restart = button('restart');
const states: Record<Phase, string> = { opening: '连接中', running: '接收中', retrying: '重连中', paused: '已断开', done: '已完成', cancelled: '已取消', failed: '未完成' };

function theme(): ChartThemeSpec {
  const style = getComputedStyle(document.documentElement);
  return { base: themeState().dark ? 'dark' : 'light', fontFamily: 'system-ui, sans-serif', palette: ['--bar', '--partial'].map((name) => style.getPropertyValue(name).trim()), colorDomain: ['已到齐', '待补报'] };
}

const measure = () => ({ width: Math.max(160, plot.clientWidth), height: Math.max(120, plot.clientHeight) });
let app: App | undefined;
let session: ChartSession | undefined;
let animation: number | undefined;
let received = 0;

// 补发的多条事件逐条提交，画布在下一帧统一绘制。
function draw() {
  if (animation !== undefined) return;
  animation = requestAnimationFrame(() => {
    animation = undefined;
    app?.render();
  });
}

function record(frame: LiveFrame, label: string, value: string) {
  const li = document.createElement('li');
  const title = document.createElement('strong');
  title.textContent = label;
  li.append(String(frame.seq).padStart(2, '0'), title, value);
  events.append(li);
  get('seq').textContent = String(frame.seq);
  get('revision').textContent = String(frame.baseRevision + Number(frame.payload.op !== 'done'));
  get('raw').textContent = JSON.stringify(frame, null, 2);
}

function commit(frame: LiveFrame, next: ChartSession) {
  const { payload } = frame;
  if (payload.op === 'create') {
    const size = measure();
    next.update({ theme: theme() }, { size });
    app?.dispose();
    session = next;
    app = new App({ ...size, lazyLayers: true, touchAction: 'pan-y' }).mount(plot);
    app.use(session.chart);
    events.replaceChildren();
    received = 0;
  }
  const rows = next.current.spec.data;
  const total = rows.reduce((sum, row) => sum + Number(row.count), 0);
  if (payload.op === 'done') {
    const complete = rows.length === orders.length && orders.every(({ day, total }) => rows.some((row) => row.day === day && row.count === total && row.status === '已到齐'));
    if (!complete) throw new Error('已收到结束事件，但订单尚未核对通过。');
    record(frame, '逐日核对完成', total + ' 单');
    return;
  }
  const row = payload.op === 'patch' ? payload.patch.upsert?.[0] : rows[0];
  if (!row) throw new Error('订单事件缺少数据。');
  const name = String(row.day);
  const label = rows.length === received ? name + ' · 补报' : row.status === '待补报' ? name + ' · 仅 App' : name;
  record(frame, label, row.count + ' 单');
  received = rows.length;
  get('total').textContent = String(total);
  draw();
}

const player = createLivePlayer({
  measure,
  onCommit: commit,
  onStatus(phase, message, source) {
    state.dataset.phase = phase;
    state.textContent = states[phase];
    get('message').textContent = message;
    if (phase === 'opening') get('source').textContent = '';
    if (source) get('source').textContent = source;
    const paused = phase === 'paused';
    connection.textContent = paused ? '继续接收' : '暂时断开';
    connection.disabled = !paused && phase !== 'running' && phase !== 'retrying';
    cancel.disabled = connection.disabled;
    restart.disabled = phase === 'opening';
  },
});
connection.onclick = () => (state.dataset.phase === 'paused' ? void player.resume() : player.pause());
cancel.onclick = player.cancel;
restart.onclick = () => void player.start();
mountThemeToggle(document.querySelector('.topbar-end'));
const off = onThemeChange(() => {
  session?.update({ theme: theme() });
  draw();
});
const observer = new ResizeObserver(() => {
  if (!app || !session) return;
  const size = measure();
  if (size.width === app.cfg.width && size.height === app.cfg.height) return;
  session.update({}, { size });
  app.resize(size.width, size.height);
  draw();
});
observer.observe(plot);
window.addEventListener('pagehide', (event) => {
  if (event.persisted) return;
  observer.disconnect();
  off();
  if (animation !== undefined) cancelAnimationFrame(animation);
  player.dispose();
  app?.dispose();
});
void player.restore();
