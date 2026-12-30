import { App } from '@weiliang0121/rendx-engine';
import { createChartStream } from '@weiliang0121/rendx-chart-plugin';

// 首条消息带两天的数据。固定坐标轴，让每一天的柱子留在原位。
const spec = {
  key: '星期',
  data: [
    { 星期: '周一', 订单: 76 },
    { 星期: '周二', 订单: 118 },
  ],
  mark: 'bar',
  channels: {
    x: { field: '星期', scale: { type: 'band', domain: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'], paddingInner: 0.32, paddingOuter: 0.16 } },
    y: { field: '订单', baseline: 0, scale: { type: 'linear', domain: [0, 160] } },
  },
  guides: [
    { type: 'grid', axis: 'y', tick: { interval: 40 } },
    { type: 'axis', axis: 'y', tick: { interval: 40 } },
    { type: 'axis', axis: 'x', tickLength: 0 },
  ],
  theme: chartTheme().dark ? 'dark' : 'light',
  tooltip: { width: 112, lineHeight: 18 },
  accessibility: { label: '本周每日订单量', keyboard: true },
};

const id = 'orders';
const patch = (row) => ({ op: 'patch', id, patch: { upsert: [row] } });
const events = [
  { op: 'create', id, spec },
  patch({ 星期: '周三', 订单: 54 }),
  patch({ 星期: '周四', 订单: 102 }),
  patch({ 订单: 130 }), // 缺少行键，跳过这一行
  patch({ 星期: '周五', 订单: 130 }),
  patch({ 星期: '周三', 订单: 94 }), // 更正已有记录
  patch({ 星期: '周六', 订单: 148 }),
  patch({ 星期: '周日', 订单: 112 }),
  { op: 'done', id },
];

// 模拟 Agent 的 NDJSON 响应。在中文字符内部拆包，最后一行不带换行符。
const encoder = new TextEncoder();
const lines = events.map((event, index) => {
  const json = JSON.stringify(event);
  const bytes = encoder.encode(index === events.length - 1 ? json : json + '\n');
  const firstChineseByte = bytes.findIndex((byte) => byte >= 128);
  const split = firstChineseByte < 0 ? Math.floor(bytes.length / 2) : firstChineseByte + 1;
  return { json, head: bytes.subarray(0, split), tail: bytes.subarray(split) };
});

container.innerHTML = `
  <div class="chart-demo chart-stream">
    <div class="chart-demo-head">
      <strong>本周订单 · — 单</strong>
      <div class="stream-controls">
        <button class="btn" data-pause>暂停</button>
        <button class="btn" data-step>下一条</button>
        <button class="btn" data-replay>重播</button>
      </div>
    </div>
    <div class="chart-stage"><div class="chart-plot"></div></div>
    <div class="chart-demo-foot">
      <output>等待接收</output>
      <div data-skipped aria-live="polite"></div>
      <code tabindex="0" aria-label="最近一条 NDJSON 消息"></code>
    </div>
  </div>`;

const plot = container.querySelector('.chart-plot');
const measure = () => ({ width: plot.clientWidth, height: plot.clientHeight });
const app = new App({ ...measure(), lazyLayers: true }).mount(plot);
const pause = container.querySelector('[data-pause]');
const step = container.querySelector('[data-step]');
const skipped = container.querySelector('[data-skipped]');
const message = container.querySelector('code');
let stream, index, paused, timer, frame;

function render() {
  // 同一帧内可能收到多条消息，只绘制一次。
  if (frame !== undefined) return;
  frame = requestAnimationFrame(() => {
    frame = undefined;
    app.render();
  });
}

function updateStatus() {
  const done = stream.status === 'done' || stream.status === 'failed';
  let state = paused ? '已暂停' : '接收中';
  if (done) state = stream.status === 'done' ? '已完成' : '未完成';
  container.querySelector('output').textContent = `${state} · 第 ${index} / ${lines.length} 条`;
  pause.textContent = paused && !done ? '继续' : '暂停';
  pause.disabled = step.disabled = done;
  if (!paused && !done) timer = setTimeout(next, 1100);
}

function next() {
  // 补齐上一包留下的半行，再送入下一条消息的开头。
  const line = lines[index++];
  stream.write(line.tail);
  if (index === lines.length) stream.end();
  else stream.write(lines[index].head);
  message.textContent = line.json;
  message.scrollTop = 0;
  updateStatus();
}

function stop() {
  clearTimeout(timer);
  if (frame !== undefined) cancelAnimationFrame(frame);
  frame = undefined;
  stream?.cancel();
}

function replay() {
  stop();
  if (stream?.session) app.unuse(stream.session.chart);
  index = 0;
  paused = false;
  skipped.textContent = skipped.title = '';
  stream = createChartStream({
    size: measure(),
    onChange(session, op) {
      if (op === 'create') app.use(session.chart);
      const total = session.current.spec.data.reduce((sum, row) => sum + row.订单, 0);
      container.querySelector('strong').textContent = `本周订单 · ${total} 单`;
      render();
    },
    onError({ line, path, message }) {
      skipped.textContent = `已跳过第 ${line} 行 · ${path}`;
      skipped.title = message;
    },
  });
  stream.write(lines[0].head);
  next();
}

pause.onclick = () => {
  clearTimeout(timer);
  paused = !paused;
  updateStatus();
};
step.onclick = () => {
  clearTimeout(timer);
  paused = true;
  next();
};
container.querySelector('[data-replay]').onclick = replay;
replay();

const observer = new ResizeObserver(() => {
  const size = measure();
  if (!size.width || !size.height) return;
  if (size.width === app.cfg.width && size.height === app.cfg.height) return;
  stream.session?.update({}, { size });
  app.resize(size.width, size.height);
  render();
  reportSize?.(size.width, size.height);
});
observer.observe(plot);

// Playground 统一释放 App。重播只替换图表插件，复用同一个宿主和观察器。
return {
  dispose() {
    stop();
    observer.disconnect();
  },
};
