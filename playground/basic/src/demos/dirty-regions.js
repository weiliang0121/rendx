import { App, Node } from '@weiliang0121/rendx-engine';

const columns = 56;
const rows = 24;
const { grid, toggle, result } = createPreview();
const measure = () => Math.max(3, Math.floor(Math.min(grid.clientWidth / columns, grid.clientHeight / rows)));
let step = measure();
const app = new App({ width: columns * step, height: rows * step }).mount(grid);
const layer = app.getLayer('default');
layer.dirtyRect = toggle.checked;

// 先改完所有目标格的填充色，再统一绘制一帧。
function update(targets) {
  for (const { node, colors } of targets) {
    node.attrs.set('fill', node.attrs.get('fill') === colors[0] ? colors[1] : colors[0]);
  }
  render(`更新 ${targets.length} 块`);
}
container.querySelector('[data-one]').onclick = () => update([corners[0]]);
container.querySelector('[data-two]').onclick = () => update(corners);
container.querySelector('[data-all]').onclick = () => update(cells);
toggle.onchange = () => {
  layer.dirtyRect = toggle.checked;
  render('切换模式');
};

// 只在本次同步绘制时记录默认层清除的设备像素。
const ctx = layer.renderer.el.getContext('2d');
function render(action) {
  const clear = ctx.clearRect;
  let regions = 0;
  let pixels = 0;
  ctx.clearRect = (x, y, width, height) => {
    regions++;
    pixels += width * height;
    clear.call(ctx, x, y, width, height);
  };
  try {
    app.render();
  } finally {
    ctx.clearRect = clear;
  }
  result.textContent = `${action} · 清除 ${regions} 处 · ${pixels.toLocaleString()} 设备像素`;
}

const cells = [];
function addCell(x, y, colors, span = 1) {
  const node = Node.create('rect', { fill: colors[0] });
  layer.add(node);
  const cell = { node, x, y, colors, span };
  cells.push(cell);
  return cell;
}

// 两个暖色块各占 3 × 3 格，在窄屏上也能看清。
const corners = [addCell(3, 2, ['#e11d48', '#fbbf24'], 3), addCell(columns - 6, rows - 5, ['#e11d48', '#fbbf24'], 3)];
const blues = ['#e0f2fe', '#bae6fd', '#7dd3fc', '#38bdf8', '#0284c7'];
const greens = ['#ccfbf1', '#99f6e4', '#5eead4', '#2dd4bf', '#0d9488'];
for (let y = 0; y < rows; y++) {
  for (let x = 0; x < columns; x++) {
    if (corners.some((c) => x >= c.x && x < c.x + c.span && y >= c.y && y < c.y + c.span)) continue;
    const level = Math.round(2 + Math.sin(x / 5) + Math.cos(y / 3 - x / 6));
    addCell(x, y, [blues[level], greens[level]]);
  }
}

// 调整分栏时保持格子边长为整数，重新绘制整层。
function layout(action) {
  for (const { node, x, y, span } of cells) {
    const gap = span === 3 ? 3 : 1;
    const side = span * step - 2 * gap;
    node.shape.from(x * step + gap, y * step + gap, side, side);
  }
  render(action);
  reportSize?.(columns * step, rows * step);
}

function createPreview() {
  container.innerHTML = `
    <div style="width:100%; max-height:100%; min-width:0; display:flex; flex-direction:column; gap:10px; color:#334155; font-size:12px; color-scheme:light">
      <div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px">
        <button class="btn" data-one>改一处</button>
        <button class="btn" data-two>改两端</button>
        <button class="btn" data-all>改全部</button>
        <label style="display:flex; align-items:center; gap:5px; margin-left:auto">
          <input type="checkbox" checked>局部重绘
        </label>
      </div>
      <div data-grid style="display:flex; justify-content:center; align-items:center; width:100%; min-height:0; aspect-ratio:${columns}/${rows}"></div>
      <output style="min-height:20px; font-variant-numeric:tabular-nums"></output>
    </div>`;
  return {
    grid: container.querySelector('[data-grid]'),
    toggle: container.querySelector('input'),
    result: container.querySelector('output'),
  };
}

layout('首次绘制');
const observer = new ResizeObserver(() => {
  const size = measure();
  if (size === step) return;
  step = size;
  app.resize(columns * step, rows * step);
  layout('调整尺寸');
});
observer.observe(grid);
console.log(`${columns} × ${rows} 网格，共 ${cells.length} 个矩形。点击「改两端」，再关闭局部重绘，重复操作。`);
return { dispose: () => observer.disconnect() };
