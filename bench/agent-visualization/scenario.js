import { createChartSession, createChartStream } from '@weiliang0121/rendx-chart-plugin';
import { cleanup, mountApp, snapshot } from '../../pixel/helpers';

const size = { width: 760, height: 280 };
const id = 'orders';
const days = Array.from({ length: 7 }, (_, i) => '2026-12-' + String(i + 7).padStart(2, '0'));
// 模拟宿主持有的明细。首轮只发日汇总，追问时再按选中的实际日期查明细。
const channels = { app: [40, 68, 50, 70, 90, 71, 54], web: [38, 44, 46, 65, 21, 52, 55] };
const rows = days.flatMap((date, i) => Object.entries(channels).map(([channel, counts]) => ({ rid: date + '|' + channel, date, channel, n: counts[i] })));
const totals = days.map((date) => ({ rid: date, date, n: rows.filter((row) => row.date === date).reduce((sum, row) => sum + row.n, 0) }));
const x = { field: 'date', scale: { type: 'point', domain: days, padding: 0.5 } };
const spec = {
  key: 'rid',
  data: totals.slice(0, 2),
  plot: { x: 40, y: 20, width: 700, height: 220 },
  brush: { axes: 'x' },
  mark: 'line',
  theme: 'light',
  guides: [
    { type: 'axis', axis: 'x' },
    { type: 'axis', axis: 'y' },
  ],
  channels: { x, y: 'n' },
};
const line = (op, payload = {}) => JSON.stringify({ op, id, ...payload }) + '\n';

function select(app) {
  const el = app.observer.renderer.el;
  const bounds = el.getBoundingClientRect();
  // 每天 100 像素，从第三天左侧拖到第五天右侧。
  for (const [type, px] of [
    ['pointerdown', 245],
    ['pointermove', 535],
    ['pointerup', 535],
  ]) {
    el.dispatchEvent(new globalThis.PointerEvent(type, { clientX: bounds.left + px, clientY: bounds.top + 120, bubbles: true }));
  }
  app.render();
}

function selection(chart) {
  if (!chart.brushSelection) return null;
  const { keys } = chart.brushSelection;
  const sums = new Map();
  for (const key of keys) {
    const { date, n } = chart.rowOf(key);
    sums.set(date, (sums.get(date) ?? 0) + n);
  }
  return { keys, dates: [...sums.keys()], totals: [...sums.values()] };
}

// 每次在相同浏览器、后端内比较，包括刷选覆盖层。SVG 由 pixel/helpers 光栅化。
function changedPixels(a, b) {
  let changed = 0;
  for (let y = 0; y < size.height; y++) {
    for (let px = 0; px < size.width; px++) {
      const rgba = b.at(px, y);
      if (a.at(px, y).some((v, i) => v !== rgba[i])) changed++;
    }
  }
  return changed;
}

function observe(mount, split, session, fresh) {
  const auto = createChartSession({ ...spec, data: totals, channels: { x: 'date', y: 'n' } }, { size });
  const app = mount();
  app.use(auto.chart).render();
  select(app);
  const autoBefore = selection(auto.chart);
  auto.update({ ...split, channels: { ...split.channels, x: 'date' } });
  app.render();
  const dateKey = createChartSession({ ...spec, key: 'date', data: totals }, { size }).safeUpdate(split);
  const first = split.data[0];
  const acceptedWrongSum = fresh.safeUpdate({ upsert: [{ rid: first.rid, n: first.n + 1 }] }).success;
  session.update({ mark: 'area' });
  return { autoBefore, autoAfter: selection(auto.chart), dateKey, acceptedWrongSum, changedMark: selection(session.chart) };
}

globalThis.followUp = async function (renderer) {
  const mount = () => mountApp({ ...size, renderer, lazyLayers: true });
  try {
    const app = mount();
    const errors = [];
    const changes = [];
    const onError = (error) => errors.push(error);
    const onChange = (session, op) => {
      if (op === 'create') app.use(session.chart);
      if (op !== 'done') app.render();
      changes.push([op, session.current.spec.data.length]);
    };
    const stream = createChartStream({ size, onChange, onError });
    stream.write(line('create', { spec }));
    stream.write(line('patch', { patch: { upsert: totals.slice(2, 5) } }));
    stream.write(line('patch', { patch: { upsert: totals.slice(5) } }) + line('done'));
    const { session } = stream;
    const { chart, current } = session;
    select(app);
    const before = selection(chart);
    const first = await snapshot(app);

    // 第二轮先提交错误字段，再用同一会话修正。
    const next = createChartStream({ session, onChange, onError });
    next.write(line('patch', { patch: { channels: { x, y: 'missing' } } }));
    app.render();
    const invalid = { sameCurrent: current === session.current, selection: selection(chart), hit: chart.hitTest(290, 120)?.keys, changedPixels: changedPixels(first, await snapshot(app)) };
    const split = { data: rows.filter((row) => before.dates.includes(row.date)), channels: { x, y: 'n', series: 'channel' } };
    next.write(line('patch', { patch: split }) + line('done'));
    const series = {};
    for (const name of chart.seriesNodesOf('line').keys()) {
      series[name] = session.current.spec.data.filter((row) => row.channel === name).map((row) => row.n);
    }
    const after = { selection: selection(chart), series, hit: chart.hitTest(290, 120)?.keys };

    const fresh = createChartSession({ ...spec, ...split, id }, { size });
    const reference = mount();
    reference.use(fresh.chart).render();
    select(reference);
    const rebuilt = { sameSelection: JSON.stringify(chart.brushSelection) === JSON.stringify(fresh.chart.brushSelection), changedPixels: changedPixels(await snapshot(app), await snapshot(reference)) };
    fresh.update({ channels: { ...split.channels, x: { scale: x.scale, field: x.field } } });
    const reorderedX = selection(fresh.chart);
    const observations = observe(mount, split, session, fresh);
    return { changes, status: [stream.status, next.status], errors, before, invalid, after, rebuilt, reorderedX, observations };
  } finally {
    cleanup();
  }
};
