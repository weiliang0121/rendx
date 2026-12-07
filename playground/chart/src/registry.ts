import areaCode from './charts/area.js?raw';
import areaStackedCode from './charts/area-stacked.js?raw';
import barCode from './charts/bar.js?raw';
import barStackedCode from './charts/bar-stacked.js?raw';
import horizontalBarCode from './charts/bar-horizontal.js?raw';
import boxCode from './charts/box.js?raw';
import brushCode from './charts/brush.js?raw';
import bubbleCode from './charts/bubble.js?raw';
import clipCode from './charts/clip.js?raw';
import composeCode from './charts/compose.js?raw';
import customCode from './charts/custom.js?raw';
import errorbarCode from './charts/errorbar.js?raw';
import facetCode from './charts/facet.js?raw';
import guidesCode from './charts/guides.js?raw';
import lineCode from './charts/line.js?raw';
import lineFlowCode from './charts/line-flow.js?raw';
import lineMultiCode from './charts/line-multi.js?raw';
import logCode from './charts/log.js?raw';
import pointCode from './charts/point.js?raw';
import pieCode from './charts/pie.js?raw';
import radarCode from './charts/radar.js?raw';
import reflowCode from './charts/reflow.js?raw';
import roseCode from './charts/rose.js?raw';
import tooltipCode from './charts/tooltip.js?raw';
import transitionCode from './charts/transition.js?raw';
import violinCode from './charts/violin.js?raw';
import windowCode from './charts/window.js?raw';

import type {Example} from '../../shared/src/example/types';

/**
 * 图表示例的注册表：一条记录 = 一页。
 *
 * `code` 用 `?raw` 导入，所以 `charts/*.js` 那份源码就是页面上跑的那份。
 * 加一张图：写一个 `charts/<id>.js`，在这里加一条。
 */
export const chartExamples: readonly Example[] = [
  {
    id: 'bar',
    title: '柱状图',
    subtitle: 'Bar',
    group: '基础标记',
    summary: '类别轴 + 基线 0：十五个十年的气温距平，负值柱落在 0 线以下。',
    notes: [
      '柱宽不是传数值，而是来自 band 标度的 bandwidth()：类别数一变，柱宽自己跟着变，不会溢出 plot。',
      'baseline: 0 同时管两件事——把 0 并进 y 域、让柱底画在 0 上。少了它，0 落在域外，柱底会跑到 plot 外面。',
      '这份数据有一半是负值，所以 y 域下界留到 −0.8：只留正半轴的话，1880–1930 那几根会整条消失——不是画错，是被裁掉了。',
      '类别标签压在柱心：位置由 chart.scales.x.map() 算出，不需要量文本宽度，换字体也不会错位。',
    ],
    code: barCode,
  },
  {
    id: 'line',
    title: '折线图',
    subtitle: 'Line',
    group: '基础标记',
    summary: '一个系列一个节点：1880–2023 的逐年气温距平，1940–1945 人为置空，断成两段。',
    notes: [
      '系列 mark 是「一个系列一个节点」：一百四十多个点画成一条 path，不是一百四十多个节点。点图那页是反过来的。',
      '缺值用 null 而不是 0：0 会真的画一条贴底的水平线，null 才断成两段，不会折回去连出一个假山峰。',
      '曲线用 monotone-x 而不是 cardinal：卡片样条在两个点之间会先冲出去再回来，一份逐年气温就会在缺值旁边多画一个不存在的高点。',
      '组内强制按 x 升序——这条不能交给调用方，乱序数据画折线会来回折。',
    ],
    code: lineCode,
  },
  {
    id: 'line-multi',
    title: '多系列折线',
    subtitle: 'Multi Series',
    group: '基础标记',
    summary: '三条线各自一个子层、共用一把 y 尺子；真实收盘价先换算成 2000 = 100，曲线 linear / monotone-x / step。',
    notes: [
      '一个 mark 只有一种样式：要三条颜色不同的线就分三个子层；颜色可以一样时，一个 line mark 加 series 通道也能一次画完。',
      'y 传的是标度实例而不是工厂：三条线共用一把尺子，交叉点才画在真位置上。各自按自己的数据算域，线高就不能互相比较了。',
      '子层只覆盖「y 读哪一列」，x 仍来自图级那一份：三条线的类别位置因此严格同源，不会一条线一个偏移。',
      'curve 是 mark 的选项，透传给路径生成：linear 直连、monotone-x 过点平滑不冲头、step 走水平-竖直-水平——同一份数据，连法不同。',
      "年份写成 '2000' 会被当成连续轴：x 通道必须写 type: 'ordinal'，否则 domainKeys() 拿到空数组、三条线一条都画不出来，而且不报错。",
      '三家价位差一个数量级，先换算成「2000 年 = 100」再画：不换算的话低的那条贴在底上，交叉点也谈不上。',
      '折线的 x 用 pointScale（带宽 0）：类别各自落在一个点上，band 的带宽在折线里没有意义。',
    ],
    code: lineMultiCode,
  },
  {
    id: 'area',
    title: '面积图',
    subtitle: 'Area',
    group: '基础标记',
    summary: '与折线图同一份数据、同一套通道，只换 markType：上边界沿 y、下边界沿基线 0，缺值处上下一起断。',
    notes: [
      '和折线图那页是同一份数据、同一套聚合，只有 markType 从 line 换成 area——差异全在几何。',
      '下边界由 y 通道的 baseline 决定，不是写死的 y=0：换成 baseline: 100 就是自上而下的面积。',
      '上边界断开时下边界必须一起断，否则会从缺值处折回基线，多出一块三角形。',
    ],
    code: areaCode,
  },
  {
    id: 'area-stacked',
    title: '堆叠面积',
    subtitle: 'Stacked Area',
    group: '基础标记',
    summary: '三层堆叠：行上的 y 是这一层的上界、y0 是下界，每层一个 area 子层，三层共用一个标度实例。',
    notes: [
      '堆叠不是 mark 的功能，是数据的形状：mark 只把「上界 + 下界」围成一个多边形，累计和由调用方算。',
      'area mark 读的基线通道是 `${baselineChannel}0`（默认 y0）：写在行上而不是通道配置里，所以一层一行、互不干扰。',
      '三层必须共用同一个标度实例：各算各的域，第 2 层的底会被画成它自己的最小值，层与层之间就会出现台阶或重叠。',
      '下界就是下一层的上界：堆叠对不对齐，取决于这一步累计算得对不对，不取决于 mark。',
      '缺值时上下边界一起断：只断上界会从缺值处折回基线，多出一块三角形。',
    ],
    code: areaStackedCode,
  },
  {
    id: 'point',
    title: '点图',
    subtitle: 'Point',
    group: '基础标记',
    summary: '逐行 mark：344 只企鹅 = 344 个节点（喙长 × 喙深），没量过的那两行不画但节点还在。',
    notes: [
      '和折线图同样的通道写法，但 point 是逐行 mark：一个数据行一个节点，所以能单独 hover、单独换色。',
      '缺值行保留节点身份（key 还在 join 表里），只是不可见；补上值就地恢复，不用重建。',
      '节点池按 key 复用：数据滚动时进出窗口的行只是 park / restore，建节点的成本才是这套池子真正省下的东西。',
    ],
    code: pointCode,
  },
  {
    id: 'bubble',
    title: '气泡图',
    subtitle: 'Bubble',
    group: '基础标记',
    summary: 'x / y 之外再挂 size 通道：62 个国家的生育率 × 预期寿命，sqrt 让面积正比于人口。',
    notes: [
      '尺寸是第三个编码通道，不是「点大小随数据自动变」：size 通道挂一个带 range 的标度，半径就是 range 里的像素值。',
      '用 sqrtScale 而不是 linearScale：半径线性映射会让面积按平方放大，眼睛读到的量级会翻倍地夸大数据。',
      '半径的上下限 3–18px 是给定的 range，不是从数据算的：气泡不能大到盖住邻居，也不能小到看不见——这是设计决定，不是统计量。',
      '圆有半径，压在图边时应该整个看见，所以这一层写 clip: false，和柱 / 线 / 箱的溢出处理相反。',
    ],
    code: bubbleCode,
  },
  {
    id: 'bar-horizontal',
    title: '横向条形图',
    subtitle: 'Horizontal Bar',
    group: '基础标记',
    summary: 'valueAxis: x —— 值轴走 x、类别轴走 y，同一份数据换个方向读。',
    notes: [
      'mark 的 valueAxis 决定哪根轴是「值」：设成 x，柱宽就来自 x 的线性标度，柱高来自 y 的 band 带宽。',
      '类别轴在 y 上时，band 标度管的是行高；类别名一长也不用挤，标签在 plot 左侧外面。',
      '基线依旧是通道属性：x 通道写 baseline: 0，柱子的左端才落在 0 上，而不是贴着 plot 左边框。',
    ],
    code: horizontalBarCode,
  },
  {
    id: 'bar-stacked',
    title: '堆叠柱',
    subtitle: 'Stacked Bar',
    group: '基础标记',
    summary: '一个类别叠三段：y 是这一段的顶、y0 是底，段宽仍来自同一个 band 带宽。',
    notes: [
      '柱子的底不是 0：baselineOf 先看行上的 y0，再看通道配置的 baseline，最后才退回 0——堆叠柱靠的就是第一档。',
      '三段读同一个 x 通道，宽度来自同一个 bandwidth()：段与段自动对齐，不需要给每段另调宽度。',
      '三段共用一个 y 标度实例：各自算域的话，每段会被拉成「和它自己一样高」，堆叠的总高就假了。',
      '类别下方写的是合计，它就是最上面那一段的顶：图和数字不一致时，先怀疑累计那一步。',
      '段与段的边界靠颜色区分、不描边：描边会把接缝画成一条线，看起来像三根独立的柱子。',
    ],
    code: barStackedCode,
  },
  {
    id: 'compose',
    title: '组合图',
    subtitle: 'Compose',
    group: '组合与统计',
    summary: '柱读 v 看左轴、线读 rate 看右轴：两个子层各持节点表与 join。',
    notes: [
      '线压在柱子上：绘制顺序就是 children 的声明顺序，晚进的行也会插回自己那一段，不会半路盖到线上面。',
      '线和右轴共用一支颜色（#d9480f），双轴的对应关系就不用靠猜：这根线读的是右边那把尺。',
      'children 里的每一项都有独立的节点表、join 和标度表——共用一份 Map 的话，后画的子层会拿前一个的节点当自己要复用的对象。',
      '子层只重算它真正声明过的通道：这里只有 rate 子层覆盖了 y，所以 x 仍然是图级那一份，两边才对得齐。',
      '双轴不是「两个坐标系」：两条曲线共用同一个 cartesian，只是各自的 y 域不同，所以左右刻度可以各标各的。',
      '两条轴都是 guide：右轴写 child: "rate" 去读那个子层的标度，读到的是另一个实例、另一个域，所以同一个数值在左右两边的高度不同。',
      '右轴的留白是调用方给的：库不分配 gutter，plot 矩形写定多少就是多少——这就是不测量换来显式布局的代价。',
    ],
    code: composeCode,
  },
  {
    id: 'box',
    title: '箱线图',
    subtitle: 'Box',
    group: '组合与统计',
    summary: 'groupBox 出五数概括：三个物种的体重（含异常值），一个节点一条 path 画完箱、须、中位线与异常点。',
    notes: [
      '统计与几何分开：统计那一步只算分位数与 Tukey 栅栏，不碰坐标；换坐标、换方向都不用重算统计。',
      '须端取栅栏内「最远的实际观测」，不是栅栏本身——栅栏是界，不是数据点，画在界上会凭空多出一段。',
      '一个节点一条 path 是有代价的：整箱只有一种 fill 和一种 stroke，中位线没法单独加粗。要那样就再叠一个子层。',
      '344 行里有 2 行没称过体重：进 groupBox 之前先滤掉。统计函数不吃 null，缺的行也不能混进样本量——否则 n 和分位数都会偏。',
    ],
    code: boxCode,
  },
  {
    id: 'violin',
    title: '小提琴图',
    subtitle: 'Violin',
    group: '组合与统计',
    summary: 'groupViolin 出密度轮廓 + 五数概括：三个物种的鳍长，轮廓一条闭合 path，内箱复用 box 子层。',
    notes: [
      '密度是统计量、几何只负责摊开：mark 拿到的是 (value, density) 采样点，不自己估核、不自己定带宽。',
      '带宽缺省用 Silverman 经验式（0.9 · min(σ, IQR/1.34) · n^(-1/5)）；真正的带宽选择是分析决定，传 bandwidth 就是你的判断。',
      '宽度按各组共用的 maxDensity 归一：否则“最宽的一根”只说明这组样本多，不说明分布更集中。',
      '轮廓与内箱是两个子层：整条 path 只有一种 fill，中位线要单独着色就叠 box——它吃的是同一批行，五数不用算两遍。',
      '缺测量的行先滤掉：密度的分母是样本量，混进 null 会得到一个不属于任何一只企鹅的峰。',
    ],
    code: violinCode,
  },
  {
    id: 'errorbar',
    title: '误差棒',
    subtitle: 'Error Bar',
    group: '组合与统计',
    summary: 'groupError 出中心与区间：Morley 的 5 次光速测量，95% 区间一条 path 画竖线 + 两个端帽。',
    notes: [
      '区间口径不是样式：同一份数据选 sd 还是 se 差 √n 倍，所以类型里不给默认值，只有 groupError 便捷取 se（均值的精度）。',
      '组内极差有几百、组间均值只差几十：区间一旦重叠，就说明「均值看起来不一样」并不构成「两次测量不同」。',
      '均值点不在这个 mark 里：一条 path 只有一个 fill，画点会把三条线段一起填成多边形，所以均值交给 point 子层。',
    ],
    code: errorbarCode,
  },
  {
    id: 'guides',
    title: '坐标轴与网格',
    subtitle: 'Guides',
    group: '组合与统计',
    summary: 'axis / grid / legend 三个 guide：全部显式尺寸，标签位置由锚点决定，没有一项来自文本测量。',
    notes: [
      '网格画在单独一层、位于 marks 之下：横线压在柱子上会把柱子切成条纹，这个只能靠分层解，调 z 序参数不行。',
      '轴的口径全是给定的：轴带 size、刻度线 tickLength、标签 label.offset。所以换字体、换语言、在 CI 里跑 headless，刻度坐标完全一样。',
      '标签数量由像素定而不是数据量定：maxLabels 缺省取 min(像素槽位, ⌊轴长 / minGap⌋)，2000 个类别也只画固定数量的标签。',
    ],
    code: guidesCode,
  },
  {
    id: 'clip',
    title: '越界裁剪',
    subtitle: 'Clip',
    group: '组合与统计',
    summary: '固定 y 域只到 80、数据到 95：默认把 marks 裁在 plot 内，关掉就直接盖到坐标轴上。',
    notes: [
      '裁的是溢出，不是数据：柱高仍按真实值算，超出 plot 的那截被切掉——右边不裁时它不会变矮，只会跑到轴标签身上去。',
      '裁剪框就是 plot 矩形，所有 mark 节点共用同一份：N 个节点不会变成 N 份裁剪定义，SVG 那边也只写一个 clipPath。',
      '路径按节点本地坐标解释（canvas 在 setTransform 之后才 clip，SVG 是 userSpaceOnUse）；内置 mark 都是单位矩阵，所以 plot 矩形可以直接当本地坐标用。',
    ],
    code: clipCode,
  },
  {
    id: 'log',
    title: '对数轴',
    subtitle: 'Log Scale',
    group: '标度与窗口',
    summary: '人口跨四个数量级：对数轴让 10 万与 10 亿一样宽，刻度用显式值给、网格与标签同一组。',
    notes: [
      '对数轴的域必须同号且不含 0：混号或含 0 时 map 返回 NaN 而不是抛错——数据脏了该由上层过滤，标度不替调用方决定。',
      '刻度用 tick.values 显式给：对数标度自己生成的刻度是 1000/2000/…/100000 一长串，按像素截断只会留下几个不整齐的值。',
      '网格与标签共用同一组值：网格线就画在标签那一行上，读数不用在两条线之间估算。',
      '对数轴上等距不等于等量：1M 到 10M 与 100M 到 1G 一样宽，纵向距离读的是倍率，不是差值。',
      '只把人口压到对数轴上，生育率仍是线性：它不跨数量级，压到对数轴上反而会把 2 与 3 的差别夸大。',
    ],
    code: logCode,
  },
  {
    id: 'window',
    title: '窗口',
    subtitle: 'Window',
    group: '标度与窗口',
    summary: '4000 行数据、一屏只建 240 多行：换的是 x 的域，场景矩阵始终不动。',
    notes: [
      '窗口不是抽样、也不是裁剪：窗口外的行根本不建节点（join 只看到窗口内那批 key），所以数据量涨十倍节点数不变。',
      '缩放换的是 x 标度的 domain，场景矩阵始终是单位阵：命中、tooltip、刷选读同一份标度，跟着窗口一起变。',
      'overscan / pad 是「多带几行」：折线跨过边界时两端都要有邻点，否则线会断在最外面那个点上；多带的行画在 plot 之外，靠默认裁剪切掉。',
      '窗口由 x 通道的 domain 反推，所以 x 传的是标度实例：域由调用方定死，窗口才有确定的边界。',
      '平移就是换 domain：setScales({x}) 再 render()，几何是标度现算的，不需要另一套平移逻辑。',
      '图下写着窗口与「建了几行节点」：这两个数都读得出来，不用猜。',
    ],
    code: windowCode,
  },
  {
    id: 'facet',
    title: '矩形网格',
    subtitle: 'Facet',
    group: '布局与组合',
    summary: '一张图按地区切成六格：格 rect 与标度走同一段时长，格数变化时格子自己逐帧变形。',
    notes: [
      'facet 不是坐标系：多格要各持标点、各持节点表，所以它是布局层的东西，`Coord` 仍然只管一块 plot 怎么映射。',
      '切成几列是**给定的下标**，行数是 `ceil(面板数 / 列数)`，每格宽高由外层 plot 均分——没有一项来自「画布够放几格」这种量文本的判断。',
      '每格一份 join 与节点表：同一个 key 在六格里各有自己的节点，所以 key 要带上分组字段（这里是 `地区/季度`），否则两格会抢同一个 key。',
      '位置标度的工厂拿得到**这一格的 plot**：`range: [0, plot.width]` 于是自动贴合格宽；写死像素就会溢到格间距里。',
      "默认 `scales: 'shared'`：六个地区共用一把尺子，格与格能比高矮；换成 `'free'` 每格按自己那段数据算域，形状看得清但格间不可比。",
      "`guides: 'edge'` 只画外圈——y 轴在第一列、x 轴在最后一行，网格仍然每格都有；默认 `'each'` 是每格一套完整的轴。",
      '格数变化属于**布局**变化：这次连 plot 矩形也一起插值（裁剪路径是多矩形，每帧重建），否则柱子滑动时格子会瞬切。',
      '标题带高度是给定值：`titleHeight` 只从每格顶部切一段给标题，写 0 就不画标题。标题居中、宽度不量，太长会压到邻格——和 plot 给窄了柱子放不下一样，调参数或自己截断即可，不是 facet 的缺陷。',
    ],
    code: facetCode,
  },
  {
    id: 'transition',
    title: '过渡动画',
    subtitle: 'Transition',
    group: '过渡与动画',
    summary: '四幕：换一组值 → 8 根退场 → 8 根进场 → 值换回来。进出淡 opacity，值变化插的是数据。',
    notes: [
      '数据变化插的是**值**不是几何：每帧仍走 mark 的 update，柱子新旧高度是算出来的，所以中间帧画的是真实的中间值——换成线、换成点也一样生效，mark 不需要声明「哪些属性可插值」。',
      '进出淡 opacity：内置 mark 都不写这个属性，所以它和数据过渡不会互相覆盖；canvas 与 svg 走同一条路径。',
      '退场节点先留在层上淡完再摘：park（出窗）与 remove（数据删除）都在淡完那一刻才真正收场，不会一秒前就消失。',
      '淡出没画完时同一个 key 回来会复活原节点、从当前不透明度接着淡入；换个新节点会让命中与池里的引用错位。',
      '这里的 x / y 都传标度实例（12 个槽位、0–100 固定）：域若跟着数据走，值一变其余柱子会一起变宽变矮，和「值在变」混在一起看不出来。',
      '时长、缓动、stagger 全是给定值；动画由 App.onFrame 逐帧推进，测试用 app.advance(t) 推到确定位置，不依赖真实耗时。',
    ],
    code: transitionCode,
  },
  {
    id: 'reflow',
    title: '长度变化',
    subtitle: 'Reflow',
    group: '过渡与动画',
    summary: '4 根 ⇄ 8 根来回：域跟着数据变，柱子一边变窄一边滑到新槽位，轴与网格同步走——这就是默认的 follow。',
    notes: [
      '长度一变，band 的带宽和 y 的上界会一起变：这是「重排」与「值变化」叠在一起的时刻，也是柱子会自己乱跳的地方。',
      'reflow 缺省就是 follow：柱子从旧槽位滑到新槽位，时长取 update.duration；起步帧仍是上一帧画面，收尾精确落在新布局上。',
      '轴、网格、刻度标签不是另一套动画：它们是「标度 + plot」的纯函数，每帧用同一份混合标度重算，所以刻度位置与柱高始终对得上。',
      '多出来的刻度线与标签跟着 enter / exit 一起淡入淡出；节点按 id 复用，中途回来的还是原来那个节点。',
      '插的仍是**映射**不是几何：mark 每帧重算，所以柱宽、基线、堆叠、缺值判定一起走，换 bar / box 也一样生效。',
      '另两个开关仍然在，只是这一页不演示：reflow: "freeze" 关掉重排补间（几何当场跳），exitOnReflow: "remove" 让离场柱立刻摘掉、不留渐隐。',
      '要彻底不重排还有一条路：域自己给定（标度传实例），长度变化就退回成纯粹的「行增删」。',
    ],
    code: reflowCode,
  },
  {
    id: 'line-flow',
    title: '折线数据过渡',
    subtitle: 'Series Transition',
    group: '过渡与动画',
    summary: '四幕：换值 → 多一个月 → 少两个月 → 换回来。线按点插值、点跟着一起走，新点落在目标值上。',
    notes: [
      '线是系列 mark（整条一个节点），点是逐行 mark（一个点一个节点）：两种 mark 吃的是同一条 update 过渡，所以线和点不会各动各的。',
      '系列按**行 key** 逐点插值：同一个月份从旧值走到新值，每帧重算整条路径——中间帧是「真实中间值连成的线」，不是两条路径的加权平均。',
      '新来的点直接画目标值：它没有上一次的值，借邻居的值等于画一个这行从来没出现过的数。走了的点当场离开路径，行集合不插中间态。',
      '标度一变（这里是月份从 8 个变成 9 个）系列也跟着重排：路径本来就是标度现算的，喂混合标度就是逐帧重算，不用另写一套动画。',
      '行身份要稳定：key 用月份而不是下标——按下标给的话，开头插一行会让每个下标「换人」，那是下标身份的自然后果。',
    ],
    code: lineFlowCode,
  },
  {
    id: 'pie',
    title: '饼图 / 环形',
    subtitle: 'Pie & Donut',
    group: '极坐标',
    summary: '极坐标 + 扇形：角度来自 x 通道的 [x0, x]（累计起点 → 终点），半径取 y 标度 range 的两端。',
    notes: [
      '饼图不是第二种几何，是「极坐标里的堆叠段」：角度区间来自行上的 x0 → x，与柱状图的基线 → 值是同一套口径。',
      '累计和由调用方算：框架不替谁求和，也不去数共有几个类别——它只认这一行的起点与终点。',
      '半径是给定的像素区间（polarRadiusRange 的返回值）：饼与环的区别只在内半径，不改坐标系也不改标度。',
      '调色板与图例颜色是同一份常量：颜色由调用方给，框架不生成色阶，也不会去猜哪个类别该用哪个颜色。',
      '命中按角度**区段**判，不是最近端点：一个跨 120° 的扇区，中间离两端都远，「最近」会指到隔壁去。',
      '环孔与圆形以外的四角不命中：极坐标的 kind 让命中知道另一轴是半径，那里没有墨。',
      'padAngle 是角度不是像素：同一圈上内窄外宽，用像素给会让每一片各缺一块。',
      '圆角（cornerRadius）也是给定的像素值：切点由「圆角圆同时与弧、与径向直线相切」解出来，两条边都没有被吃掉一块；窄片放不下就按几何上限收缩，超过半圈的那片圆心角不切（那是反向的角）。',
    ],
    code: pieCode,
  },
  {
    id: 'rose',
    title: '玫瑰图',
    subtitle: 'Rose',
    group: '极坐标',
    summary: '角度等分、半径由值决定：同一个 arc mark，把 radius 换成 value 就从饼图变成玫瑰图。',
    notes: [
      '饼图与玫瑰图是同一个 mark 的两种半径口径：radius: "range" 用 y 标度的两端（半径恒定），"value" 用 y 的值（半径随值变）。',
      '角度仍然来自 [x0, x]：这里每片都是 1/8，所以角度相等；要不等角度就把 x 的域按累计值分。',
      'padAngle 是弧度不是像素：同一圈上内窄外宽，用像素给会让每片各缺一块。',
      '三圈参考线与半径刻度是示例自己画的：极坐标的 guide（极轴、极网格）还没有，示意图不假装是框架画的。',
      '这里比较的是半径、不是面积：眼睛读面积会把差异放大，所以刻度要标出来。',
    ],
    code: roseCode,
  },
  {
    id: 'radar',
    title: '雷达图',
    subtitle: 'Radar',
    group: '极坐标',
    summary: '五个维度各占一段角度、半径是 0–100 的值：闭合折线 + 顶点，坐标换成极坐标就成立。',
    notes: [
      '雷达就是「极坐标里的一圈闭合折线」：角度轴是类别轴，半径轴是值轴——和柱状图同一套通道，只是坐标换了。',
      '闭合是折线的选项（closed），不是新的 mark：少于三个点时它不闭合，两个点加一条回边只是在同一条线上描一遍。',
      '顶点用 point 子层画：一个系列一个节点，路径上没法单独给顶点着色，拆开叠一层才是各自独立的节点。',
      'band 标度的「中心」在半格之后，整体回退半格后第一个维度才落在正上方——这是写法，不是框架替谁调的对齐。',
      '三圈环、五根轴、维度标签与刻度值都是示例自己画的：极坐标的 guide（极轴、极网格）还没做，示意图不假装是框架画的。',
    ],
    code: radarCode,
  },
  {
    id: 'tooltip',
    title: '悬停提示',
    subtitle: 'Tooltip',
    group: '交互',
    summary: '柱 + 线的组合图：指针停在哪一列就报那一列的两个指标，准线吸附到命中的那一列。',
    notes: [
      '命中是**逻辑命中**：像素经 invert 反解成数据，再找最近的一行。所以不用把指针精确压在柱子或线上——折线那种细路径也能命中，被上层盖住的行也一样。',
      '类别轴整列都算命中（带宽就是容差）；连续轴要给 radius 才有「点空了」这一说，它是像素常量，不是拿图形尺寸算的。',
      '盒子宽高、行高、内边距、偏移全是给定量；内容由 format 给字符串数组，框架不测量文本、也不猜字段含义。',
      '准线画在「命中行」的位置而不是指针位置：所以看得出吸附到了哪一列，而不是让提示跟着鼠标飘。',
      '悬停状态与指针事件走同一条路径（hoverAt），测试直接调它，不需要造 DOM 事件。',
      '数据换了之后提示会按新值重画：它读的是同一份通道值与标度，不是缓存下来的字符串。',
    ],
    code: tooltipCode,
  },
  {
    id: 'brush',
    title: '刷选',
    subtitle: 'Brush',
    group: '交互',
    summary: '拖出一段区间：框钳在 plot 内，松手时按数据算出选中了哪些行，并给出数值区间。',
    notes: [
      '选中是**行**不是图形：折线只有一个节点，靠图形命中根本选不出点来；这里按每行的位置是否落在框里算。',
      '连续轴上还给反解出来的数值区间 [min, max]；类别轴上恒为 null——两个 key 之间没有「区间」。',
      '拖得比 threshold（像素常量）还短就当点击，不算刷选，上一次的选择保持不动。',
      '刷选占用 pointer-exclusive 通道（优先级 25，高于 drag 的 10）：同一个 App 里装了拖拽也不会两边一起动。',
      '松手才回调一次 onSelect：拖拽过程中每帧都调上位逻辑既没必要，也容易抖。',
      '框留在画布上直到 clearBrush()：选完之后要不要保留选区、要不要联动别的图，都是调用方的事。',
    ],
    code: brushCode,
  },
  {
    id: 'custom',
    title: '自定义 mark 与 guide',
    subtitle: 'Custom Mark & Guide',
    group: '扩展',
    summary: '两个扩展点各写一个最小的真东西：柱顶的数值标签（mark），和一条不会被裁剪的目标线（guide）。',
    notes: [
      'mark 的契约只有三件事：create 建节点、update 写属性与几何、destroy 收尾。数据从哪来、什么时候重算仍归 chart——所以它自动吃到了 join、节点池、裁剪与过渡。',
      '两条通道各过一次标度（project），再把标度空间的点交给坐标（toScreen）：mark 不自己读字段、也不自己缩放，换字段名不用改 mark。',
      '几何走 shape.from()（或 options()）：形状自己标脏，重绘与包围盒都跟得上。缺值要 node.setVisible(false)：少写这一个不会报错，缺值会停在旧位置上冒充读数。',
      '类型注册错（拼错、或用了内置的八个之外的名字却没注册）**不会报错**，那个子层就什么都不画：页面上是一片空白，控制台却是干净的。先 register 再写 children。',
      '标签子层写了 clip: false：柱顶那行字本来就压在 plot 边缘，裁一半就不像标签了。',
      'guide 是纯函数：位置全来自 ctx（标度 + 坐标 + plot），没有一处读 DOM 尺寸，所以同一份输入永远得到同样的坐标。',
      '样式（颜色、线宽、字号）不在 ctx 里，而是跟着闭包进来：与网格的 stroke、轴的 line.color 同一个惯例。切主题时示例整页重建一次，闭包里读到的就是新颜色。',
      '自定义 guide 的节点 id 由你自己起，但必须在本条 guide 内唯一：插件按 id + 图形类型复用节点，两个不同形状共用一个 id 会每帧互相覆盖（这里重复就直接抛错）。',
      '目标线不画成 mark：它不属于任何一行数据，也就没有任何 join 语义；阈值来自业务而不来自数据。',
    ],
    code: customCode,
  },
];

export function findChartExample(id: string | undefined): Example | undefined {
  return id === undefined ? undefined : chartExamples.find(entry => entry.id === id);
}
