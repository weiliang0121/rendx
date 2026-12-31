import areaCode from './charts/area.js?raw';
import areaStackedCode from './charts/area-stacked.js?raw';
import barCode from './charts/bar.js?raw';
import horizontalBarCode from './charts/bar-horizontal.js?raw';
import barStackedCode from './charts/bar-stacked.js?raw';
import boxCode from './charts/box.js?raw';
import brushCode from './charts/brush.js?raw';
import bubbleCode from './charts/bubble.js?raw';
import channelSalesCode from './charts/channel-sales.js?raw';
import chartFollowUpCode from './charts/chart-follow-up.js?raw';
import chartSessionCode from './charts/chart-session.js?raw';
import chartStreamCode from './charts/chart-stream.js?raw';
import clipCode from './charts/clip.js?raw';
import composeCode from './charts/compose.js?raw';
import customCode from './charts/custom.js?raw';
import errorbarCode from './charts/errorbar.js?raw';
import facetCode from './charts/facet.js?raw';
import groupedBarCode from './charts/grouped-bar.js?raw';
import guidesCode from './charts/guides.js?raw';
import heatmapCode from './charts/heatmap.js?raw';
import histogramCode from './charts/histogram.js?raw';
import lineCode from './charts/line.js?raw';
import lineFlowCode from './charts/line-flow.js?raw';
import lineMultiCode from './charts/line-multi.js?raw';
import logCode from './charts/log.js?raw';
import movingAverageCode from './charts/moving-average.js?raw';
import periodComparisonCode from './charts/period-comparison.js?raw';
import pieCode from './charts/pie.js?raw';
import pointCode from './charts/point.js?raw';
import radarCode from './charts/radar.js?raw';
import reflowCode from './charts/reflow.js?raw';
import roseCode from './charts/rose.js?raw';
import storeRankingCode from './charts/store-ranking.js?raw';
import tooltipCode from './charts/tooltip.js?raw';
import transitionCode from './charts/transition.js?raw';
import violinCode from './charts/violin.js?raw';
import waterfallCode from './charts/waterfall.js?raw';
import windowCode from './charts/window.js?raw';

import type { Example } from '../../shared/src/example/types';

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
    summary: '按年代汇总全球月度气温距平，以零为基线绘制 14 根柱子，对比正负距平。',
    notes: ['将 1880 至 2016 年的月度记录按年代分组。最后一组只包含 2010 至 2016 年。', '横轴用 bandScale() 分配位置和柱宽。修改 paddingInner 可以调整柱间距。', '纵轴下限设为 −0.8，保留零线下方的空间。柱端标签根据距平的正负调整方向。'],
    code: barCode,
  },
  {
    id: 'line',
    title: '折线图',
    subtitle: 'Line',
    group: '基础标记',
    summary: '绘制 1880 至 2016 年的全球年均气温距平。将 1940 至 1945 年的值设为 null，观察折线如何断开。',
    notes: ['每年取各月距平的平均值，137 年的记录属于同一系列。', '示例将六年的数据设为 null 来演示缺值。两段折线共用一个路径节点。', '把缺值改为 0，折线会经过零距平参考线。', 'monotone-x 在相邻年份的取值范围内平滑插值。'],
    code: lineCode,
  },
  {
    id: 'line-multi',
    title: '多系列折线',
    subtitle: 'Multi Series',
    group: '基础标记',
    summary: '将三家公司的年均股价以 2000 年为基期换算成指数，对比 linear、monotone-x 和 step 三种插值。',
    notes: ['对 2000 至 2009 年的月收盘价分年求均值。每家公司的基期指数均为 100。', '三个子层共用年份位置和纵轴标度，各自读取不同公司的指数。', '微软用直线连接，苹果用单调样条，IBM 用阶梯线。修改 SERIES 中的 curve 可以比较同一组数据的不同连法。', '年份按类别处理，pointScale() 为每年分配一个位置。'],
    code: lineMultiCode,
  },
  {
    id: 'area',
    title: '面积图',
    subtitle: 'Area',
    group: '基础标记',
    summary: '填充年均气温距平曲线与零线之间的区域，观察缺值年份如何分隔两段面积。',
    notes: ['示例沿用折线图的月度记录，将 1940 至 1945 年的年均值设为 null。', 'y 通道的 baseline 设为 0，正负距平的填充区域分别位于零线上下。', '每段面积独立闭合，缺值区间保留空白。'],
    code: areaCode,
  },
  {
    id: 'area-stacked',
    title: '堆叠面积',
    subtitle: 'Stacked Area',
    group: '基础标记',
    summary: '按月累计直营、加盟和线上销量，用 y0 和 y 分别指定每层的下界和上界。',
    notes: ['每个月按渠道依次累加销量。第一层从零开始，后一层的下界等于前一层的上界。', '三个子层分别将累计前后的字段映射到 y0 和 y，共用同一个纵轴标度。', '沿月份轴观察最上方的边界，可以读出每个月的总销量。'],
    code: areaStackedCode,
  },
  {
    id: 'point',
    title: '点图',
    subtitle: 'Point',
    group: '基础标记',
    summary: '对照 344 只企鹅的喙长与喙深。两条记录缺少测量值，图中绘制 342 个点。',
    notes: ['横轴为喙长，纵轴为喙深，单位都是毫米。', '每条记录都有独立的节点。缺少喙部测量值的节点保持隐藏，补齐数值后可以复用。', '关闭点图层的裁剪后，中心位于绘图区边缘的圆也能完整显示。'],
    code: pointCode,
  },
  {
    id: 'bubble',
    title: '气泡图',
    subtitle: 'Bubble',
    group: '基础标记',
    summary: '用横纵坐标表示生育率和预期寿命，用平方根标度将人口映射为 3 至 18 像素的气泡半径。',
    notes: ['数据来自 Gapminder，涵盖 2005 年的 62 个国家和地区。', 'size 通道用 sqrtScale() 将人口的平方根映射为半径。', '半径下限为 3 像素，人口较少的地区也能显示。这个下限会改变气泡面积与人口的比例。'],
    code: bubbleCode,
  },
  {
    id: 'bar-horizontal',
    title: '横向条形图',
    subtitle: 'Horizontal Bar',
    group: '基础标记',
    summary: '将 x 轴设为数值轴，按部门排列六根横条，在每根横条末端标注人数。',
    notes: ['在 createBarMark() 中将 valueAxis 设为 x，横条从零延伸到该部门的人数。', 'y 通道使用 bandScale() 为每个部门分配位置和条高。', '部门名和人数分别放在横条两端，纵坐标取自同一个类别标度。'],
    code: horizontalBarCode,
  },
  {
    id: 'bar-stacked',
    title: '堆叠柱',
    subtitle: 'Stacked Bar',
    group: '基础标记',
    summary: '将产品、服务和授权收入按季度堆叠，在每根柱子下方标出该季度的总收入。',
    notes: ['按季度分别计算三个收入项目的累计值，第一段以零为起点。', '每个子层的 y0 和 y 分别读取该段的起点和终点。三段共用横轴带宽和纵轴标度。', '最后一段的终点就是该季度的合计，示例将它标在季度名称下方。'],
    code: barStackedCode,
  },
  {
    id: 'channel-sales',
    title: '分渠道销售额',
    subtitle: 'Sales mix',
    group: '数据变换',
    summary: '把线上和门店两列转成堆叠柱，切换金额与占比，缩窄画布观察长标签。',
    notes: ['fold 把每个产品展开为两行。stack 按产品累计，保存起点与终点，同时保留原始销售额。', '切换到占比后，每根柱子都达到 100%。打开数据表，比较两个渠道的销售额和各段的起止位置。', '拖动分栏或勾选 320 px，观察横轴如何斜排或减少标签。宽度变化会复用已准备的 16 行数据。'],
    code: channelSalesCode,
  },
  {
    id: 'store-ranking',
    title: '门店排行',
    subtitle: 'Top stores',
    group: '数据变换',
    summary: '按销售额、订单量或客单价选出前五家门店，对照同一批订单的三种排名。',
    notes: ['每家门店分别记录工作日和周末的销售额与订单量。先对两列分别求和，再相除得到整周的客单价。', '先按选中的指标降序排列，再由 limit 截取前五行。把 count 改成 8 可查看所有门店。', '横条用 x 表达数值。把指针移到某一行，可查看对应指标的读数。'],
    code: storeRankingCode,
  },
  {
    id: 'moving-average',
    title: '移动平均',
    subtitle: 'Moving average',
    group: '数据变换',
    summary: '切换 3、7、14 日窗口，对照每日访问量与移动平均线，观察短期波动。',
    notes: ['每个日期对应一行模拟数据，已按日期升序排列。移动窗口包含当天，月初不足一个窗口时取已有天数。', '两条折线共用纵轴。窗口较长时，单日波动对均线的影响更小，拐点通常出现得更晚。', '切换到 7 日窗口后，打开数据表，取前七行的 visits 求平均，与第七行的 avg 比较。'],
    code: movingAverageCode,
  },
  {
    id: 'histogram',
    title: '频数直方图',
    subtitle: 'Histogram',
    group: '数据变换',
    summary: '选择 1、2 或 5 mm 的组距，观察 342 只企鹅的喙长分布，保留空区间。',
    notes: ['先排除喙长缺失的两条记录，再用 bin 分箱。每个区间包含左端点，排除右端点。', '按起止边界分组计数，按起点排序，并为没有记录的区间补零，以免相邻柱之间的距离失真。', '切换组距后，柱数和峰值会变化，数据表中各组频数之和仍为 342。'],
    code: histogramCode,
  },
  {
    id: 'period-comparison',
    title: '月度订单同比',
    subtitle: 'Year over year',
    group: '数据变换',
    summary: '把两年的月度订单按月份对齐，比较同比增量与增长率，识别基数的影响。',
    notes: ['pivot 将上年和本年的订单量放到同一行。每个月份与年份的组合只能有一条记录，明细数据需要先聚合。', '增量等于本年减上年，增长率再除以上年订单量。基数为零时，除法结果为 null。', '比较 8 月和 11 月。11 月增加的订单更多，8 月的增长率却更高。'],
    code: periodComparisonCode,
  },
  {
    id: 'grouped-bar',
    title: '分组柱状图',
    subtitle: 'Grouped bar',
    group: '报表图形',
    summary: '并排比较五家门店的堂食、外卖和自提订单量，切换横竖方向查看缺报渠道的空位。',
    notes: ['每行记录一家门店在一个渠道的订单量。开启 grouped 后，color 通道决定每家门店内各根柱子的位置。', '南山店只报了堂食 680 单和自提 490 单。对照图例，观察两个方向上外卖的位置都留空。', '切换到横向时，订单量映射到 x 轴，悬停提示按 y 轴查找同一家门店的记录。'],
    code: groupedBarCode,
  },
  {
    id: 'heatmap',
    title: '热力图',
    subtitle: 'Heatmap',
    group: '报表图形',
    summary: '按星期和时段比较网店的访问量与成交数，找出两项指标各自的高峰。',
    notes: ['每格代表四小时。访问量每 100 次分一档，成交数每 10 单分一档。切换指标时，图例也随之更新。', '周五 20–24 时访问量最高，达到 672 次。成交高峰出现在周六 12–16 时，共 66 单。', '周三 00–04 时两项指标均为 0，使用最低一档颜色。周四 16–20 时缺测，格子留白。'],
    code: heatmapCode,
  },
  {
    id: 'waterfall',
    title: '瀑布图',
    subtitle: 'Waterfall',
    group: '报表图形',
    summary: '从销售额逐项扣除成本、人工和店租，对照预算与实际利润，找出利润下降的原因。',
    notes: ['金额单位为万元。waterfall 按数据顺序累计变动，用 start 和 end 记录每一步的起点与终点。', '毛利和利润是合计行，从零画到当前余额。人工从毛利开始扣减，合计行不会重复计入。', '销售额比预算高 12 万元，成本和人工却分别多出 14 万元和 3 万元。最终利润从预算的 14 万元降至 9 万元。'],
    code: waterfallCode,
  },
  {
    id: 'chart-session',
    title: '更新已有图表',
    subtitle: 'Chart session',
    group: '请求更新',
    summary: '更正周三订单、补录或移除周六，再把柱图切成折线。试一次错误更新，核对图表和合计是否保留。',
    notes: ['以星期为行键。点击「周三 +40 单」会对已有记录写入新值，点击「补录周六」则用同一个 upsert 操作追加一行。', '切换图形只提交 mark。拖动分栏只传入新的画布尺寸。两种操作都保留之前更正的订单数。', '「无效更新」把纵轴指向不存在的金额列。safeUpdate() 返回错误路径，图表和导出的 SVG 仍使用上一次成功的结果。'],
    code: chartSessionCode,
  },
  {
    id: 'chart-stream',
    title: 'Agent 流式绘图',
    subtitle: 'Chart stream',
    group: '请求更新',
    summary: '模拟 Agent 分批返回一周的订单。暂停后点击「下一条」，对照每条 NDJSON 消息和图中的变化。',
    notes: ['create 先画出周一和周二。后续 patch 按星期追加订单，或更正已有柱子的高度。', '示例在汉字的 UTF-8 字节之间拆包。createChartStream() 收到完整的一行后才更新图表，最后一行由 end() 提交。', '第 4 行缺少星期，图表保留前三条消息的结果。下一条补齐周五，再把周三从 54 单更正为 94 单。点击「重播」可从头观察。'],
    code: chartStreamCode,
  },
  {
    id: 'chart-follow-up',
    title: '选中日期后追问',
    subtitle: 'Chart follow-up',
    group: '请求更新',
    summary: '框选几天，追问「这些订单按渠道拆开看呢？」切换横轴范围，核对原来的日期和订单数。点击「回放」可从首批数据开始看。',
    notes: ['示例在本地模拟两轮对话。首轮分三批补齐一周的订单，默认选中周三至周五。也可以拖动框选，或用两个日期菜单选择起止日。', '按渠道拆分后，原来的三行变成六行。宿主按日期核对 App 和 Web 的订单总和，再将数据与通道一次提交。放大选区或调整画布尺寸后，宿主按新标度恢复选框。', '「错误字段」让图表解析器拒绝不存在的纵轴字段。「合计不符」给一天多记一单，宿主在交给图表之前拦截。两种情况下都能继续拆分或返回每日总量。'],
    code: chartFollowUpCode,
  },
  {
    id: 'compose',
    title: '组合图',
    subtitle: 'Compose',
    group: '组合与统计',
    summary: '柱和折线共用月份轴，分别用左轴读取销售额、用右轴读取占比。',
    notes: ['按 children 的声明顺序先绘制柱子，再叠加折线。', '销售额范围为 0 至 100，占比范围为 0 至 60。两个子层共用月份的位置。', '右轴的 child 指向 rate 子层。折线和右轴文字使用相同的颜色。', '本例使用固定绘图区，右侧预留空间放置占比刻度和标题。'],
    code: composeCode,
  },
  {
    id: 'box',
    title: '箱线图',
    subtitle: 'Box',
    group: '组合与统计',
    summary: '按企鹅物种用 groupBox() 汇总体重，在箱线图上叠加均值点，与中位线对照。',
    notes: ['先过滤体重缺失的记录，再按物种计算四分位数和均值。', '箱体的两端分别表示第一和第三四分位数，中间的线表示中位数。', '须的端点取界限内最远的实际观测值。', '均值由单独的 point 子层绘制，与箱线图共用体重标度。'],
    code: boxCode,
  },
  {
    id: 'violin',
    title: '小提琴图',
    subtitle: 'Violin',
    group: '组合与统计',
    summary: '用 groupViolin() 估计三种企鹅的鳍长分布，结合密度轮廓和内嵌箱线图比较各组。',
    notes: ['过滤鳍长缺失的记录，按物种分组估计核密度。调整 bandwidth 可以改变轮廓的平滑程度。', '各组共用 maxDensity。相同鳍长处，轮廓越宽表示估计密度越高。', 'violin 子层绘制密度轮廓，box 子层使用同一份统计结果标出中位数和四分位数。'],
    code: violinCode,
  },
  {
    id: 'errorbar',
    title: '误差棒',
    subtitle: 'Error Bar',
    group: '组合与统计',
    summary: '将五组光速测量结果分别汇总为均值和近似 95% 置信区间，每组有 20 个读数。',
    notes: ['数据中的 speed 是光速读数减去 299000 后的值，单位为千米每秒。', 'groupError() 使用 ci 选项，区间的上下界为均值加减 1.96 倍标准误。', '五组的样本量相同，区间宽度的差异来自组内读数的离散程度。', '误差棒和均值点共用纵轴标度。仅凭两组区间是否重叠，无法判定组间差异是否显著。'],
    code: errorbarCode,
  },
  {
    id: 'guides',
    title: '坐标轴与网格',
    subtitle: 'Guides',
    group: '组合与统计',
    summary: '为月度实测值和 70 万元目标线配置双列图例，让水平网格线与纵轴刻度对齐。',
    notes: ['柱子和目标线共用 0 至 100 的纵轴标度，单位为万元。', '网格和纵轴使用相同的刻度配置，网格绘制在柱子下方。', '图例用矩形代表实测值，用线段代表目标值。修改 columns 可以改变排列方式。'],
    code: guidesCode,
  },
  {
    id: 'clip',
    title: '越界裁剪',
    subtitle: 'Clip',
    group: '组合与统计',
    summary: '将纵轴上限固定为 80，对比开启和关闭裁剪时数值为 95 的柱子如何显示。',
    notes: ['两张图使用相同的月度数据和标度。4 月、8 月和 12 月的数值分别为 88、95 和 83。', '左图在绘图区边界裁剪柱子。右图关闭裁剪后，超过 80 的部分延伸到绘图区上方。', '切换 clip 只改变可见范围，保留原始数据与标度映射。'],
    code: clipCode,
  },
  {
    id: 'log',
    title: '对数轴',
    subtitle: 'Log Scale',
    group: '标度与窗口',
    summary: '将生育率映射到线性横轴，将人口映射到对数纵轴。人口刻度每上升一级，数值扩大到原来的十倍。',
    notes: ['数据来自 Gapminder 的 2005 年记录，横轴为总和生育率，纵轴为人口。', '用 tick.values 指定从 10 万到 10 亿的五个刻度，网格线沿用这些位置。', '从 10 万到 100 万和从 1 亿到 10 亿的纵向距离相同。', 'formatSI() 将较大的数值缩写为 100k、1M 等标签。'],
    code: logCode,
  },
  {
    id: 'window',
    title: '窗口',
    subtitle: 'Window',
    group: '标度与窗口',
    summary: '移动 x 轴的显示范围，在 4000 行数据中选取绘制折线所需的行，保留窗口两侧的邻点。',
    notes: ['数据按时间递增排列，横轴显示范围的跨度为 240，计入两端共有 241 个采样点。', 'overscan 和 pad 都设为 2。数据充足时，每侧额外保留四行，让折线延伸到裁剪边界。', '图下注明的候选行数由 windowRange 的结束索引减去起始索引得到。整个系列共用一个折线路径节点。', '每次用 setScales() 将横轴范围向后移动 40 个单位，再调用 render() 更新折线和刻度。'],
    code: windowCode,
  },
  {
    id: 'facet',
    title: '矩形网格',
    subtitle: 'Facet',
    group: '布局与组合',
    summary: '将各地区的季度数据按三列分面。地区数从六个减至三个再恢复时，观察面板和坐标轴如何调整。',
    notes: ['每个地区占一个面板，数据行用地区与季度组成的键标识。', '固定排列为三列，每个面板的标度按各自绘图区的宽高设置输出范围。', '各地区共用数据域，可以直接比较柱高。将 scales 改为 free 可查看各面板独立计算数据域的效果。', 'guides 设为 edge 后，只有第一列显示纵轴、最后一行显示横轴，每个面板仍保留网格。', '面板从两行变成一行时，剩余面板逐渐增高。恢复六个地区后，面板高度也随之恢复。'],
    code: facetCode,
  },
  {
    id: 'transition',
    title: '过渡动画',
    subtitle: 'Transition',
    group: '过渡与动画',
    summary: '固定 12 个月的刻度位置，对比柱高变化的补间动画和八根柱子移除、恢复时的淡出淡入。',
    notes: ['横轴固定为 12 个月，纵轴固定为 0 至 100。删除部分月份后，其余柱子的位置和宽度保持不变。', '更新数据时，同一个月的柱高在 600 毫秒内过渡到新值。', '移除后八个月的数据后，八根柱子逐渐淡出。重新加入这些月份时，柱子依次淡入。', '最后一次更新恢复最初的月度数值。'],
    code: transitionCode,
  },
  {
    id: 'reflow',
    title: '长度变化',
    subtitle: 'Reflow',
    group: '过渡与动画',
    summary: '在四根柱和八根柱之间切换，观察柱宽、位置、坐标轴和网格如何同步变化。',
    notes: ['数据从四项增至八项时，横轴重新分配带宽，纵轴上限根据数据更新。', '默认的 follow 模式让柱子在移动时逐渐改变宽度。刻度与网格使用同一帧的标度。', '移除四项时，离场的柱子逐渐淡出，保留的柱子逐渐变宽。', '将 reflow 改为 freeze 可以比较关闭布局补间后的效果。'],
    code: reflowCode,
  },
  {
    id: 'line-flow',
    title: '折线数据过渡',
    subtitle: 'Series Transition',
    group: '过渡与动画',
    summary: '按月份匹配折线上的点。数据从八个月增至九个月再减至六个月时，观察折线和圆点如何同步更新。',
    notes: ['月份用作行键，保留的月份从旧值过渡到新值，折线和圆点使用同一份数据。', '初始显示 1 至 8 月，随后加入 9 月。新增点直接采用当月数值。', '移除 7 至 9 月后，折线只连接剩下的六个月。', '最后一次更新保持六个月份，观察每个点如何从旧值移到新值。'],
    code: lineFlowCode,
  },
  {
    id: 'pie',
    title: '饼图 / 环形',
    subtitle: 'Pie & Donut',
    group: '极坐标',
    summary: '按地区销售额占比分配环形图的扇区角度，悬停查看各地区的金额和占比。',
    notes: ['先计算各地区的销售额占比，再用 x0 和 x 记录每个扇区的累计起点和终点。', '将内半径设为零可改为饼图。扇区间的空隙和圆角由 gap 和 cornerRadius 控制。', '悬停时按角度区间查找对应地区，圆环中心的空白处不触发提示。'],
    code: pieCode,
  },
  {
    id: 'rose',
    title: '玫瑰图',
    subtitle: 'Rose',
    group: '极坐标',
    summary: '将圆周等分为八个扇区，用半径表示各品类的订单数，借助三圈参考线比较数值。',
    notes: ['八个品类按顺序各占 45°，x0 和 x 表示各自的角度区间。', '将 radius 设为 value，纵轴标度将订单数映射为扇区的外半径。', 'padAngle 用弧度指定扇区间隔。示例另外绘制三圈参考线，并按同一标度标出订单数。'],
    code: roseCode,
  },
  {
    id: 'radar',
    title: '雷达图',
    subtitle: 'Radar',
    group: '极坐标',
    summary: '把五个维度的分数映射到半径，用闭合折线连接各维度的顶点，再叠加圆点标记。',
    notes: ['角度由维度名称决定，0 至 100 分沿半径方向展开。', '将角度范围的起点回退半个分区，让第一个维度对准正上方。', '设置 closed 连接首尾两个顶点，叠加 point 子层标记五项分数。', '参考圆、辐射线和维度标签用引擎节点绘制。'],
    code: radarCode,
  },
  {
    id: 'tooltip',
    title: '悬停提示',
    subtitle: 'Tooltip',
    group: '交互',
    summary: '将指针移到某个月份所在列，让准线对齐该月，同时查看销售额和占比。',
    notes: ['在绘图区内移动指针，图表按横坐标定位月份，准线对齐该列中心。', '提示框从命中行中读取销售额和占比，使用 formatNumber() 将占比保留一位小数。', '左右纵轴各自映射一个指标，提示框通过同一行数据将它们关联起来。'],
    code: tooltipCode,
  },
  {
    id: 'brush',
    title: '刷选',
    subtitle: 'Brush',
    group: '交互',
    summary: '沿横轴拖出选区，松开指针后查看选中的数据点数量和对应的数值区间。',
    notes: ['在绘图区内水平拖动超过 4 像素，选区沿纵向覆盖整个绘图区。', '松开指针时，onSelect 从 selection.keys 读取选中的行键，从 selection.x 读取连续轴区间。', '点击绘图区外部调用 clearBrush()，清除选区并恢复操作提示。'],
    code: brushCode,
  },
  {
    id: 'custom',
    title: '自定义 mark 与 guide',
    subtitle: 'Custom Mark & Guide',
    group: '扩展',
    summary: '用自定义 mark 与 guide 标注各渠道的平均首次响应时长和 24 小时目标线。',
    notes: ['在 marks 中注册 value-label，再把它作为独立子层叠加在柱子上方。', '标签通过 project() 和 toScreen() 取得柱端位置。遇到缺值时隐藏对应的文字节点。', '标签子层关闭裁剪，让超出绘图区的文字也能完整显示。', '自定义 guide 根据纵轴标度定位 24 小时目标线，分别返回线段和文字描述。', '同一条 guide 内的节点 id 必须唯一。这里分别使用 line 和 label。'],
    code: customCode,
  },
];

export function findChartExample(id: string | undefined): Example | undefined {
  return id === undefined ? undefined : chartExamples.find((entry) => entry.id === id);
}
