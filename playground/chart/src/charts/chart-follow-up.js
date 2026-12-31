import { App, isSecondaryTouch } from '@weiliang0121/rendx-engine';
import { createChartStream } from '@weiliang0121/rendx-chart-plugin';

// 宿主保存日汇总与同一周的渠道明细。首次绘图只发送汇总。
const daily = [78, 112, 96, 135, 111, 123, 109].map((n, i) => {
  const date = '2026-12-' + String(7 + i).padStart(2, '0');
  return { rid: date, date, day: '周' + '一二三四五六日'[i], n };
});
const orders = { App: [40, 68, 50, 70, 90, 71, 54], Web: [38, 44, 46, 65, 21, 52, 55] };
const sum = (rows) => rows.reduce((total, row) => total + row.n, 0);

function byChannel(days) {
  return days.flatMap(({ date, day }) => {
    const i = daily.findIndex((row) => row.date === date);
    return Object.entries(orders).map(([channel, counts]) => ({ rid: date + '|' + channel, date, day, channel, n: counts[i] }));
  });
}

// 日订单可加。逐日核对，不能用整段合计掩盖某两天一多一少的差错。
function mismatch(days, rows) {
  for (const { date, day, n } of days) {
    const actual = sum(rows.filter((row) => row.date === date));
    if (actual !== n) return `${day}渠道合计 ${actual} 单，应为 ${n} 单`;
  }
}

const theme = chartTheme();
const palette = [theme.ink, theme.dark ? '#79bdc0' : '#157d83'];
function view(days, split) {
  return {
    channels: {
      x: { field: 'day', scale: { type: 'point', domain: days.map((row) => row.day), padding: 0.5 } },
      y: { field: 'n', scale: { type: 'linear', domain: [0, 160] } },
      ...(split && { color: 'channel' }),
    },
    children: [
      { type: 'line', options: { strokeWidth: 2.2 } },
      { type: 'point', options: { r: 4, stroke: theme.paper, strokeWidth: 1.5, ...(!split && { fill: theme.ink }) } },
    ],
  };
}

const spec = {
  key: 'rid',
  data: daily.slice(0, 2),
  ...view(daily, false),
  theme: { base: theme.dark ? 'dark' : 'light', palette, colorDomain: Object.keys(orders) },
  guides: [
    { type: 'grid', axis: 'y', tick: { interval: 40 } },
    { type: 'axis', axis: 'y', tick: { interval: 40 } },
    { type: 'axis', axis: 'x', tickLength: 0 },
  ],
  brush: { axes: 'x', fill: theme.dark ? 'rgba(128,198,201,.11)' : 'rgba(21,125,131,.07)', stroke: palette[1] },
  tooltip: { width: 136, lineHeight: 18 },
  accessibility: { label: '每日订单，单位为单', keyboard: true },
};

container.innerHTML = `
  <div class="chart-demo chart-follow-up">
    <div class="chart-demo-head">
      <strong data-summary></strong>
      <div class="stream-controls">
        <button class="btn" data-replay>回放</button>
        <button class="btn" data-next>下一步</button>
      </div>
    </div>
    <div class="chart-stage"><div class="chart-plot"></div></div>
    <div class="follow-tools">
      <div class="follow-range">
        <select data-start aria-label="开始日期"></select>至<select data-end aria-label="结束日期"></select>
        <strong data-selection></strong>
        <button class="btn" data-zoom aria-pressed="false">放大选区</button>
      </div>
      <div class="follow-actions">
        <button class="btn btn-primary" data-split>按渠道拆分</button>
        <button class="btn" data-week>每日总量</button>
        <button class="btn" data-field>错误字段</button>
        <button class="btn" data-invalid>合计不符</button>
      </div>
      <output aria-live="polite"></output>
    </div>
  </div>`;

const find = (selector) => container.querySelector(selector);
const plot = find('.chart-plot');
const start = find('[data-start]');
const end = find('[data-end]');
const zoom = find('[data-zoom]');
const replay = find('[data-replay]');
const next = find('[data-next]');
const status = find('output');
const measure = () => ({ width: plot.clientWidth, height: plot.clientHeight });
const app = new App({ ...measure(), lazyLayers: true }).mount(plot);
for (const { date, day } of daily) {
  start.add(new Option(day, date));
  end.add(new Option(day, date));
}

let stream, session, press;
let selected = [];
let split = false;
let focused = false;

function report(text, error = false) {
  status.dataset.error = String(error);
  status.textContent = text;
}

function summary() {
  const rows = session.current.spec.data;
  const title = find('[data-summary]');
  if (!split) {
    title.textContent = rows.length < daily.length ? `已到 ${rows.length} / ${daily.length} 天 · ${sum(rows)} 单` : `本周订单 · ${sum(rows)} 单`;
    if (focused) title.textContent = `选区订单 · ${sum(rows)} 单`;
    return;
  }
  title.replaceChildren();
  for (const [i, channel] of Object.keys(orders).entries()) {
    const item = document.createElement('span');
    item.style.color = palette[i];
    item.textContent = `${channel} ${sum(rows.filter((row) => row.channel === channel))} 单`;
    title.append(item);
  }
}

// 日期是宿主保存的条件。按当前标度还原选框，不复用旧的像素位置或旧的行键。
function restoreSelection() {
  const chart = session.chart;
  const { x, y, height } = session.current.spec.plot;
  const scale = chart.scales.x;
  const first = selected[0];
  const last = selected.at(-1);
  const margin = scale.step() * 0.44;
  const mid = y + height / 2;
  if (chart.startBrush(x + scale.map(first.day) - margin, mid)) {
    chart.brushTo(x + scale.map(last.day) + margin, mid);
    chart.endBrush();
  }
  start.value = first.date;
  end.value = last.date;
  const date = (row) => row.date.slice(5).replace('-', '/');
  find('[data-selection]').textContent = `${date(first)}${first === last ? '' : ' – ' + date(last)} · ${sum(selected)} 单`;
  zoom.setAttribute('aria-pressed', String(focused));
  zoom.textContent = focused ? '整周横轴' : '放大选区';
  app.render();
}

const line = (op, body = {}) => JSON.stringify({ op, id: 'orders', ...body }) + '\n';
function receive(previous, onPatch) {
  return createChartStream({
    size: measure(),
    session: previous,
    onChange(current, op) {
      if (op === 'create') {
        session = current;
        app.use(session.chart);
      }
      if (op === 'patch') onPatch?.();
      if (!previous && op !== 'done') app.render();
    },
    onError({ path, message }) {
      const reason = path === 'patch.channels.y' ? '引用了不存在的字段' : message;
      report(`已拒绝 · ${path} ${reason}。原图保留。`, true);
    },
  });
}

// 每次追问只在校验成功后提交显示状态。数据和通道必须在同一条补丁中切换。
function update(days, detail, focus, fault) {
  const visible = focus ? days : daily;
  const data = detail ? byChannel(days) : visible;
  if (fault === 'total') data[0].n += 1;
  if (detail) {
    const reason = mismatch(days, data);
    if (reason) return report(`已拒绝 · ${reason}。原图保留。`, true);
  }

  const patch = { data, ...view(visible, detail) };
  if (fault === 'field') patch.channels.y = 'missing';
  const turn = receive(session, () => {
    split = detail;
    focused = focus;
    summary();
    selectDays(days);
  });
  turn.write(line('patch', { patch }) + line('done'));
}

function controls(ready) {
  for (const control of container.querySelectorAll('.follow-tools button, .follow-tools select')) control.disabled = !ready;
  plot.inert = !ready;
}

function begin() {
  stream?.cancel();
  if (session) app.unuse(session.chart);
  selected = [];
  split = focused = false;
  press = undefined;
  controls(false);
  start.value = end.value = '';
  find('[data-selection]').textContent = '';
  zoom.setAttribute('aria-pressed', 'false');
  zoom.textContent = '放大选区';
  stream = receive();
  stream.write(line('create', { spec }));
  summary();
  report('先画周一、周二的订单。');
}

function append(from, to) {
  stream.write(line('patch', { patch: { upsert: daily.slice(from, to) } }));
  summary();
  if (to === daily.length) stream.write(line('done'));
  report(to === daily.length ? '整周数据已到齐。' : '补齐周三至周五。');
}

function selectDays(days) {
  controls(true);
  selected = days;
  restoreSelection();
  report(split ? `已逐日核对 ${days.length} 天，渠道合计与每日总量一致。` : '点击选一天，拖动选多天，也可以调整起止日。');
}

const steps = [begin, () => append(2, 5), () => append(5, 7), () => selectDays(daily.slice(2, 5)), () => update(selected, true, false, 'field'), () => update(selected, true, false, 'total'), () => update(selected, true, false)];
let index = 0;
let timer;

function pause() {
  clearTimeout(timer);
  timer = undefined;
  replay.textContent = index && index < steps.length ? '继续' : '回放';
}

function advance(auto) {
  clearTimeout(timer);
  if (index === steps.length) index = 0;
  steps[index++]();
  pause();
  if (auto && index < steps.length) {
    replay.textContent = '暂停';
    timer = setTimeout(() => advance(true), 1100);
  }
}

function manual(days, detail, focus, fault) {
  index = 0;
  pause();
  if (detail || focus || split || focused || fault) update(days, detail, focus, fault);
  else selectDays(days);
}

replay.onclick = () => (timer === undefined ? advance(true) : pause());
next.onclick = () => advance(false);
find('[data-split]').onclick = () => manual(selected, true, focused);
find('[data-week]').onclick = () => manual(selected, false, false);
find('[data-invalid]').onclick = () => manual(selected, true, focused, 'total');
find('[data-field]').onclick = () => manual(selected, true, focused, 'field');
zoom.onclick = () => manual(selected, split, !focused);
start.onchange = end.onchange = (event) => {
  if (start.value > end.value) {
    if (event.target === start) end.value = start.value;
    else start.value = end.value;
  }
  manual(
    daily.filter((row) => row.date >= start.value && row.date <= end.value),
    split,
    focused,
  );
};

// 插件在捕获阶段结束手势。点击取命中列，拖动取选框内的行，两者都按日期去重。
plot.onpointerdown = (event) => {
  if (event.button !== 0 || isSecondaryTouch(event) || !selected.length) return;
  pause();
  press = { id: event.pointerId, x: event.clientX, y: event.clientY, selection: session.chart.brushSelection };
};

function onRelease(event) {
  if (press?.id !== event.pointerId) return;
  const from = press;
  press = undefined;
  const chart = session.chart;
  const selection = chart.brushSelection;
  let keys = selection?.keys ?? [];
  if (selection === from.selection) {
    if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > 3) return;
    const rect = plot.getBoundingClientRect();
    keys = chart.hitTest(from.x - rect.left, from.y - rect.top)?.keys ?? [];
  }
  const dates = new Set(keys.map((key) => chart.rowOf(key).date));
  if (!dates.size) {
    restoreSelection();
    return report('选框内没有订单点，请重新框选或调整起止日。');
  }
  manual(
    daily.filter((row) => dates.has(row.date)),
    split,
    focused,
  );
}

// 打开时即可操作。回放使用同一组步骤，分别展示到达、选区、拒绝和修正。
for (const step of steps.slice(0, 4)) step();
window.addEventListener('pointerup', onRelease);
const observer = new ResizeObserver(() => {
  const size = measure();
  if (!size.width || !size.height || (size.width === app.cfg.width && size.height === app.cfg.height)) return;
  session.update({}, { size });
  app.resize(size.width, size.height);
  if (selected.length) restoreSelection();
  else app.render();
  reportSize?.(size.width, size.height);
});
observer.observe(plot);

return {
  dispose() {
    pause();
    stream.cancel();
    observer.disconnect();
    window.removeEventListener('pointerup', onRelease);
  },
};
