// 气泡图：x / y 之外再挂一个 size 通道，半径由 sqrt 标度给，面积才正比于数值
import {App, Node} from 'rendx-engine';
import {cartesian, chartPlugin, createPointMark, domainRange, linearScale, sqrtScale} from 'rendx-chart-plugin';

const WIDTH = 640;
const HEIGHT = 300;

// 12 个城市：gdp 万亿元、pop 万人、parcel 快递业务量（亿件）
const rows = [
  {city: '上海', gdp: 4.7, pop: 2487, parcel: 42},
  {city: '北京', gdp: 4.4, pop: 2189, parcel: 29},
  {city: '深圳', gdp: 3.5, pop: 1768, parcel: 56},
  {city: '广州', gdp: 3.0, pop: 1881, parcel: 48},
  {city: '重庆', gdp: 2.9, pop: 3213, parcel: 12},
  {city: '苏州', gdp: 2.4, pop: 1291, parcel: 25},
  {city: '成都', gdp: 2.2, pop: 2140, parcel: 18},
  {city: '杭州', gdp: 2.0, pop: 1240, parcel: 34},
  {city: '武汉', gdp: 1.9, pop: 1374, parcel: 16},
  {city: '南京', gdp: 1.7, pop: 950, parcel: 13},
  {city: '西安', gdp: 1.2, pop: 1316, parcel: 9},
  {city: '合肥', gdp: 1.2, pop: 963, parcel: 11},
];

const plot = {x: 56, y: 20, width: WIDTH - 92, height: HEIGHT - 70};

const app = new App({width: WIDTH, height: HEIGHT});
app.mount(container);

const backdrop = Node.create('rect', {fill: '#f7f9fc', stroke: '#e3e8ef'});
backdrop.shape.from(plot.x, plot.y, plot.width, plot.height);
app.scene.add(backdrop);

const chart = chartPlugin({
  data: rows,
  key: row => row.city,
  channels: {
    x: {field: 'gdp', scale: domain => linearScale({domain: domainRange(domain), range: [0, plot.width]})},
    y: {field: 'pop', scale: domain => linearScale({domain: domainRange(domain), range: [plot.height, 0]})},
    // 尺寸通道：域从数据聚合，range 是半径像素（3–16）——范围由调用方给定，不去看别的点有多大再算
    size: {field: 'parcel', scale: domain => sqrtScale({domain: [0, domainRange(domain)[1]], range: [3, 16]})},
  },
  coord: cartesian(plot),
  // 圆有半径，压在图边时该整个看见，所以这一层不裁
  children: [{type: 'point', clip: false}],
  marks: [createPointMark({fill: '#5b8ff9', stroke: '#2b5fd9', strokeWidth: 1})],
  guides: [
    {type: 'grid', axis: 'y', tick: {count: 5}},
    // 轴带宽度是给定的：4 位数标签约 28px，加上竖排标题要 60 才放得下（给少了标题会压到标签上）
    {type: 'axis', axis: 'x', size: 28, tick: {interval: 1}},
    {type: 'axis', axis: 'y', size: 60, tick: {count: 5}, title: {text: '人口'}},
  ],
});
app.use(chart);

app.render();

return app;
