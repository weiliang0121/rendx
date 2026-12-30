import { App } from '@weiliang0121/rendx-engine';
import { createChartSession, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';

// 星期是行键。更正订单和补录新的一天都用 upsert。
const request = {
  key: '星期',
  data: [
    { 星期: '周一', 订单: 76 },
    { 星期: '周二', 订单: 118 },
    { 星期: '周三', 订单: 54 },
    { 星期: '周四', 订单: 102 },
    { 星期: '周五', 订单: 130 },
  ],
  mark: 'bar',
  channels: {
    x: '星期',
    y: { field: '订单', baseline: 0, scale: { type: 'linear', nice: 5 } },
  },
  guides: [
    { type: 'grid', axis: 'y' },
    { type: 'axis', axis: 'y', tick: { format: { type: 'number', suffix: '单' } } },
    { type: 'axis', axis: 'x', tickLength: 0 },
  ],
  theme: chartTheme().dark ? 'dark' : 'light',
  tooltip: { width: 112, lineHeight: 18 },
  accessibility: { label: '本周每日订单量', keyboard: true },
};

container.innerHTML = `
  <div class="chart-demo chart-session">
    <div class="chart-demo-head">
      <strong aria-live="polite"></strong>
      <div class="chart-modes" role="group" aria-label="图形">
        <button data-mark="bar">柱状图</button>
        <button data-mark="line">折线图</button>
      </div>
    </div>
    <div class="chart-stage"><div class="chart-plot"></div></div>
    <div class="chart-demo-foot">
      <button class="btn" data-edit>周三 +40 单</button>
      <button class="btn" data-weekend></button>
      <button class="btn" data-invalid>无效更新</button>
      <button class="btn" data-download>导出 SVG</button>
      <output class="chart-patch">点击上方按钮，查看本次更新的 JSON。</output>
    </div>
  </div>`;

const plot = container.querySelector('.chart-plot');
const measure = () => ({ width: plot.clientWidth, height: plot.clientHeight });
const session = createChartSession(request, { size: measure() });
const app = new App({ ...session.current.size, lazyLayers: true }).mount(plot);
app.use(session.chart).render();

const marks = container.querySelectorAll('[data-mark]');
const weekend = container.querySelector('[data-weekend]');
const status = container.querySelector('output');
const findDay = (day) => session.current.spec.data.find((row) => row.星期 === day);

function showCurrent() {
  const { data, mark } = session.current.spec;
  const total = data.reduce((sum, row) => sum + row.订单, 0);
  container.querySelector('strong').textContent = `本周订单 · ${total} 单`;
  weekend.textContent = findDay('周六') ? '移除周六' : '补录周六';
  for (const button of marks) button.setAttribute('aria-pressed', String(mark === button.dataset.mark));
}
showCurrent();

// 只提交本次变化。校验失败时保留画布和上一次成功的请求。
function apply(patch) {
  const result = session.safeUpdate(patch);
  status.dataset.error = String(!result.success);
  const json = document.createElement('code');
  json.textContent = JSON.stringify(patch);
  if (!result.success) {
    status.replaceChildren(`已拒绝 · ${result.error.path}`, json);
    status.title = result.error.message;
    return;
  }
  app.render();
  showCurrent();
  status.replaceChildren('已应用', json);
  status.title = '';
}

container.querySelector('[data-edit]').onclick = () => {
  apply({ upsert: [{ 星期: '周三', 订单: findDay('周三').订单 + 40 }] });
};
weekend.onclick = () => {
  apply(findDay('周六') ? { remove: ['周六'] } : { upsert: [{ 星期: '周六', 订单: 140 }] });
};
for (const button of marks) button.onclick = () => apply({ mark: button.dataset.mark });
container.querySelector('[data-invalid]').onclick = () => {
  // 这批数据只有订单数，没有金额列。
  apply({ channels: { x: '星期', y: '金额' } });
};
container.querySelector('[data-download]').onclick = () => {
  const { spec, size } = session.current;
  const link = document.createElement('a');
  link.download = '本周订单.svg';
  link.href = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(renderChartSVG(spec, size));
  link.click();
};

// 拖动分栏只改变宿主尺寸，继续使用同一张图。
const observer = new ResizeObserver(() => {
  const size = measure();
  if (!size.width || !size.height) return;
  if (size.width === app.cfg.width && size.height === app.cfg.height) return;
  session.update({}, { size });
  app.resize(size.width, size.height);
  app.render();
  reportSize?.(size.width, size.height);
});
observer.observe(plot);

// Playground 会统一释放 new App() 创建的实例。
return { dispose: () => observer.disconnect() };
