import arcGauge from './demos/arc-gauge.js?raw';
import areaChart from './demos/area-chart.js?raw';
import attributeAnimation from './demos/attribute-animation.js?raw';
import basicShapes from './demos/basic-shapes.js?raw';
import clipboxAnimation from './demos/clipbox-animation.js?raw';
import connectBasicDemo from './demos/connect-basic.js?raw';
import connectGraphDemo from './demos/connect-graph.js?raw';
import customData from './demos/custom-data.js?raw';
import dashPatterns from './demos/dash-patterns.js?raw';
import dragBasicDemo from './demos/drag-basic.js?raw';
import dragDrop from './demos/drag-drop.js?raw';
import dragGraphDemo from './demos/drag-graph.js?raw';
import easingShowcase from './demos/easing-showcase.js?raw';
import eventBubbling from './demos/event-bubbling.js?raw';
import gradient from './demos/gradient.js?raw';
import graphHistoryDemo from './demos/graph-history.js?raw';
import graphLifecycleDemo from './demos/graph-lifecycle.js?raw';
import graphPluginDemo from './demos/graph-plugin.js?raw';
import image from './demos/image.js?raw';
import interactionCoordinatorDemo from './demos/interaction-coordinator.js?raw';
import interactiveHover from './demos/interactive-hover.js?raw';
import multiLayer from './demos/multi-layer.js?raw';
import pathShape from './demos/path-shape.js?raw';
import plugin from './demos/plugin.js?raw';
import pointerEvents from './demos/pointer-events.js?raw';
import polygonCurve from './demos/polygon-curve.js?raw';
import randomCircles from './demos/random-circles.js?raw';
import rotateAnimation from './demos/rotate-animation.js?raw';
import roundRect from './demos/round-rect.js?raw';
import sceneTree from './demos/scene-tree.js?raw';
import sectorAnimation from './demos/sector-animation.js?raw';
import sectorArc from './demos/sector-arc.js?raw';
import selectionBasicDemo from './demos/selection-basic.js?raw';
import selectionGraphDemo from './demos/selection-graph.js?raw';
import serialization from './demos/serialization.js?raw';
import solarSystem from './demos/solar-system.js?raw';
import staticClip from './demos/static-clip.js?raw';
import symbol from './demos/symbol.js?raw';
import transform from './demos/transform.js?raw';
import translateAnimation from './demos/translate-animation.js?raw';
import visibilityToggle from './demos/visibility-toggle.js?raw';
import zIndex from './demos/z-index.js?raw';
import zoomBasicDemo from './demos/zoom-basic.js?raw';

import type {Example} from '../../shared/src/example/types';

/**
 * 基础示例的注册表：一条记录 = 一页。
 *
 * `code` 用 `?raw` 导入，于是 `demos/*.js` 那份源码就是页面上跑的那份，
 * 不存在「编辑器里显示的副本和真正执行的实现不一致」这种事。
 * 这里只排顺序和写说明，页面骨架由 `shared/src/example/` 统一渲染。
 *
 * 加一条示例：把源码放进 `demos/`，在下面加一条，再补一个 `?raw` 导入。
 * 目录页按 group 首次出现的顺序分节，卡片序号连续编号，用例页的上一/下一也照这个顺序。
 */
export const basicExamples: readonly Example[] = [
  // ── 基础渲染 ──
  {
    id: 'basic-shapes',
    title: '基础图形',
    subtitle: 'Basic Shapes',
    group: '基础渲染',
    summary: '一次建出圆、矩形、直线、文字四种基础图元：样式在创建时给全，几何交给 shape.from。',
    notes: [
      '四种图元都用 Node.create 按类型名创建，样式走创建时的 options、几何走 shape.from；两件事分开，换颜色不必碰坐标。',
      '参数个数与含义随类型变化：圆心先位置后半径、矩形给左上角与宽高、直线给两个端点、文字把字符串放在坐标之前，照抄别的图元就会画到别处。',
    ],
    code: basicShapes,
  },
  {
    id: 'round-rect',
    title: '圆角矩形',
    subtitle: 'Round Rect',
    group: '基础渲染',
    summary: '圆角矩形：外框由 shape.from 定，圆角单独走 options，统一半径与逐角半径是两种写法。',
    notes: ['圆角半径不塞进几何参数：改尺寸时不会顺手改掉圆角，反过来也一样，代价是这两处要各自同步。', '逐角半径按左上、右上、右下、左下排；顺序写错就是对角错位，两个互为镜像的数组正好能看出这一点。'],
    code: roundRect,
  },
  {
    id: 'dash-patterns',
    title: '虚线样式',
    subtitle: 'Dash Patterns',
    group: '基础渲染',
    summary: 'strokeDasharray 用一串数字控制描边节奏，同一套图案既能画虚线，也能画闭合轮廓的点线。',
    notes: ['图案是实线段与空隙的长度序列，观感取决于实线段长度和线宽的比例；改线宽会连带改变疏密感觉。', '闭合图形要先把 fill 关掉：留着填充色，虚线在圆和矩形上几乎看不出节奏。'],
    code: dashPatterns,
  },
  {
    id: 'path-shape',
    title: '自由路径',
    subtitle: 'Path Shape',
    group: '基础渲染',
    summary: '把 SVG 路径字符串直接当图形数据用：手写贝塞尔画心形，循环拼 L 指令画螺旋。',
    notes: ['路径只认一个 d 字符串，闭合靠末尾的 Z；控制点改一个就牵动整条曲线，适合工具生成后贴进来。', '螺旋是几百个采样点拼成的 L 指令序列，点越多越平滑，代价是字符串变长、每次重建都要重新解析。'],
    code: pathShape,
  },

  // ── 定位与变换 ──
  {
    id: 'transform',
    title: '变换分组',
    subtitle: 'Transform',
    group: '定位与变换',
    summary: '一组图形放进 Group，整组位置由 group 的一次 translate 决定，子图形只写相对原点的坐标。',
    notes: ['六个小圆的坐标由 cos、sin 在半径 100 的圆周上算出，全是相对 group 原点的局部值；挪整组只改 translate 一处。', '子节点坐标始终是局部值，屏幕位置由父级变换逐层叠加；把局部坐标当画布坐标用，位置和命中区域都会算错。'],
    code: transform,
  },
  {
    id: 'z-index',
    title: '层叠顺序',
    subtitle: 'Z-Index',
    group: '定位与变换',
    summary: '绘制层级由 z 单独控制，与加入场景的先后无关：重叠区域里谁压在上面看 z 的大小。',
    notes: ['六个矩形都把 setZ(i) 与递增的添加顺序对齐，看着像后加的在上；要确认 z 真的生效，得把两者改成相反方向再看。', '调层级只改 z，不必把节点移出场景再加回来：增删会牵动父子关系与节点顺序，改属性轻得多。'],
    code: zIndex,
  },
  {
    id: 'symbol',
    title: '符号图元',
    subtitle: 'Symbol',
    group: '定位与变换',
    summary: '同一个 symbol 图元切换多种预设形状，尺寸只给一个数，形状名走 options。',
    notes: ['尺寸与形状名分开传，所以能在不改尺寸的前提下换符号类型；网格位置由下标换算，新加一个名字自动往下排一格。', '标签文本直接复用符号类型字符串，省掉第二份名字表；类型名改了标签自动跟着变，不会图文对不上。'],
    code: symbol,
  },
  {
    id: 'image',
    title: '图片节点',
    subtitle: 'Image',
    group: '定位与变换',
    summary: '用 URL 建图片节点：shape.from 一次给地址与目标矩形，解码完成后自动补上像素。',
    notes: ['宽高必须显式给，图片会拉伸去填满这个框；宽高比与原图不一致时不会自动留白。', '示例只调一次 app.requestRender()：加载完成由引擎自己补帧。换成只画一帧，图还没到就是空白。'],
    code: image,
  },

  // ── 场景图 ──
  {
    id: 'scene-tree',
    title: '场景树',
    subtitle: 'Scene Tree',
    group: '场景图',
    summary: 'Group 套出三层结构：find 做深度查找、path 打印层级链，屏幕坐标由整条链累加。',
    notes: ['find 的第二个参数决定要不要进子树：关掉只查直接子级，层级一深就会漏掉目标。', 'Group.translate 只相对父级生效，子节点沿用自己那层的坐标；把叶子坐标直接当画布坐标就会偏。'],
    code: sceneTree,
  },
  {
    id: 'multi-layer',
    title: '多图层',
    subtitle: 'Multi-Layer',
    group: '场景图',
    summary: 'App 构造时用 layers 声明 background 与 content，再按 getLayer 取回两条画布分别挂内容。',
    notes: ['图层名在构造时一次定死，之后全靠 getLayer 取；两边名字必须一致，写错会拿到非预期图层。', '数组顺序就是叠放顺序：background 在前，所以被压在 content 下面；要置顶，改图层顺序比调 z 更直接。'],
    code: multiLayer,
  },
  {
    id: 'visibility-toggle',
    title: '显示开关',
    subtitle: 'Visibility',
    group: '场景图',
    summary: '用 display 读状态、setDisplay 翻转显隐，节点状态改完即生效，不经场景增删。',
    notes: ['显隐交给 setDisplay，不是把 opacity 调到 0：透明度只是画得淡，节点仍在绘制与命中里。', '点的是自己、切的是下一个：被隐掉的方块收不到 click，只能靠前一个把它切回来，链条不能乱。'],
    code: visibilityToggle,
  },
  {
    id: 'pointer-events',
    title: '指针事件',
    subtitle: 'Pointer Events',
    group: '场景图',
    summary: 'setPointerEvents(false) 把节点从命中测试里摘出去：点击穿透到下层，节点照样绘制。',
    notes: ['关掉指针事件只影响命中，不影响绘制：它还在画面上，只是点不中。', 'pointerenter、pointerleave 回调里改完 attrs 必须再调 app.render()，否则画面停上一帧。'],
    code: pointerEvents,
  },
  {
    id: 'solar-system',
    title: '太阳系',
    subtitle: 'Solar System',
    group: '场景图',
    summary: '公转拆成两级 Group：旋转层管角度、平移臂管半径，屏幕坐标由世界矩阵层层合成。',
    notes: ['rotate 与 translate 分成两层：改半径不用动角度；压成一条 transform，就会绕错圆心。', '轨迹不另存世界坐标，而是从节点世界矩阵里读平移分量拼 path；它比当前帧晚一拍，所以第一帧要跳过。'],
    code: solarSystem,
  },

  // ── 事件与交互 ──
  {
    id: 'interactive-hover',
    title: '交互悬停',
    subtitle: 'Hover',
    group: '事件与交互',
    summary: '六个矩形各绑 pointerenter、pointerleave、click：回调只改渲染属性再显式重绘。',
    notes: ['悬停反馈只改 opacity、strokeWidth、stroke 再调 app.render()，节点没有增删，反复移入移出不会积累对象。', 'pointerleave 里的恢复值和创建时的初值各存一份；改初始样式要两处同改，否则移出后会跳回旧样式。'],
    code: interactiveHover,
  },
  {
    id: 'drag-drop',
    title: '拖拽交互',
    subtitle: 'Drag & Drop',
    group: '事件与交互',
    summary: '拖拽拆成按下记偏移、移动改 translate、松开收尾三段，移动与松开挂在 scene 上而不是节点上。',
    notes: ['按下时用 offsetX 减去当前 translate 得到偏移，移动时再减回去，位移按增量算，按下的瞬间不会跳到指针中心。', 'move 与 up 挂在 app.scene：指针划出节点范围仍然有效；只挂节点会在边缘丢掉后续事件。'],
    code: dragDrop,
  },
  {
    id: 'event-bubbling',
    title: '事件冒泡',
    subtitle: 'Event Bubbling',
    group: '事件与交互',
    summary: '嵌套 Group 上同时注册捕获与冒泡监听，点击内层圆时事件按捕获、目标、冒泡穿过父子链。',
    notes: ['同一节点用 capture 选项注册捕获阶段监听，外层与内层各注册两次，日志顺序直接体现两个阶段的先后。', 'composedPath() 的结果要靠 name 才可读：没命名的节点在日志里只剩占位符。'],
    code: eventBubbling,
  },

  // ── 图形与数据 ──
  {
    id: 'sector-arc',
    title: '扇形与弧',
    subtitle: 'Sector & Arc',
    group: '图形与数据',
    summary: '扇区按占比累加角度拼成整圆，同一个 sector 靠 innerRadius 在饼图与环形图之间切换。',
    notes: ['每块扇区的起始角承接上一块的结束角，占比之和应当是 1；不足或超出会立刻在拼接处露出缺口或重叠。', '饼图与环形图共用同一份数据与角度循环，唯一差别是 innerRadius 传 0 还是 60。'],
    code: sectorArc,
  },
  {
    id: 'polygon-curve',
    title: '多边形与曲线',
    subtitle: 'Polygon & Curve',
    group: '图形与数据',
    summary: '多边形与曲线都从点集生成：顶点由角度和半径算出，平滑与否交给 options。',
    notes: ['多边形按外接圆等分角度算顶点；星形复用同一圈点、半径大小交替，凹形不需要特殊处理。', '曲线的点按段组织，单段也要再包一层数组，写法与多边形的扁平点数组不同。'],
    code: polygonCurve,
  },
  {
    id: 'area-chart',
    title: '面积图',
    subtitle: 'Area Chart',
    group: '图形与数据',
    summary: 'area 接收上下两条边界线并填充两者之间，两条边界另有 curve 节点单独描边。',
    notes: ['上下界各作为一段传入，围成闭合区域要求两条线的点数与 x 序列一致。', '两条边界分别用 curve 描边：上界实线、下界虚线；样式与填充分开，改一边不会牵动另一边。'],
    code: areaChart,
  },

  // ── 视觉属性 ──
  {
    id: 'gradient',
    title: '渐变',
    subtitle: 'Gradient',
    group: '视觉属性',
    summary: 'attrs.gradient() 把线性或径向渐变挂到节点上，用 type、direction 与 stops 描述。',
    notes: ['stops 每项是偏移与颜色，偏移取 0 到 1；两档是两端直接插值，三档才有中间的过渡色。', '线性渐变的 direction 是四个数、径向是六个，切类型时参数个数不同，要整组替换。'],
    code: gradient,
  },
  {
    id: 'static-clip',
    title: '静态裁剪',
    subtitle: 'Clip Path',
    group: '视觉属性',
    summary: 'attrs.clip() 用一段路径数据裁剪节点：路径之外的绘制被丢弃，裁剪路径本身不显示。',
    notes: ['裁剪路径不负责显示，所以示例另加了虚线参照图形，否则看不出裁剪形状落在哪。', '两个矩形的 shape.from 尺寸完全一致，差异全部来自 clip：裁剪作用在渲染阶段，几何数据不受影响。'],
    code: staticClip,
  },
  {
    id: 'custom-data',
    title: '自定义数据',
    subtitle: 'Custom Data',
    group: '视觉属性',
    summary: '业务字段挂在节点的 data 上：柱子存产品名、销量与增长率，点击时从节点读回这些字段。',
    notes: ['data 是旁挂载荷，引擎不会因它变化而重绘；视觉改动仍要走 attrs 或形状参数。', '悬停改完 opacity 要手动调 app.render()：引擎不自动刷新，忘了这一句画面就停在上一帧。'],
    code: customData,
  },

  // ── 动画 ──
  {
    id: 'translate-animation',
    title: '平移与缩放',
    subtitle: 'Translate',
    group: '动画',
    summary: '先 useTransform 开变换通道，再用 transform.translate 与 scale 挂上时长、缓动与 repeat。',
    notes: ['useTransform() 先开启变换通道，之后才能链式调用 transform.translate；每个动画节点都要先调它。', '计时只在末尾调一次 app.requestRender()：动画由 App 的渲染循环自驱，不必逐帧手写。'],
    code: translateAnimation,
  },
  {
    id: 'rotate-animation',
    title: '旋转动画',
    subtitle: 'Rotate',
    group: '动画',
    summary: '整组图形放进 Group 统一旋转：rotate 从 0 到 2π，linear 加 repeat 让转动匀速不停。',
    notes: ['子圆点用 cos、sin 以局部原点为圆心算坐标，Group 再 translate 到画布中心，旋转中心于是就是原点。', '0 到 2π 配 linear：整数圈首尾同姿态，循环接缝看不出来；换成缓动会在每圈交界处一顿。'],
    code: rotateAnimation,
  },
  {
    id: 'attribute-animation',
    title: '属性动画',
    subtitle: 'Attribute',
    group: '动画',
    summary: '样式属性也能补间：attrs.transform.attr 把 opacity、fill、stroke 指向目标值再串时长。',
    notes: ['attr 可以连着写几次再统一给 duration 与 easing：同一条时间轴上，各属性不必分别配置。', '五个圆点用递增的 delay 错开启动，而 duration 更短：看到的是接力而不是同时闪，节奏就靠这两个参数。'],
    code: attributeAnimation,
  },
  {
    id: 'easing-showcase',
    title: '缓动对比',
    subtitle: 'Easing Showcase',
    group: '动画',
    summary: '十种缓动排成十条轨道：同样的距离、同样的时长、同一个 translate 动画，只换 easing 名字。',
    notes: ['只有距离、时长、repeat 全部一致，缓动才可比；任何一个变了，看到的差异就混了两种原因。', '圆点位移与轨道线终点靠手算的同一个数对齐，轨道长度改了这两处要一起改。'],
    code: easingShowcase,
  },
  {
    id: 'sector-animation',
    title: '扇形生长',
    subtitle: 'Sector Animation',
    group: '动画',
    summary: '饼图与环图的入场动画：扇形先建成零张角，再把 endAngle 补间到目标角，delay 递增依次展开。',
    notes: ['补间挂在 shape.transform 上而不是节点 transform：节点 translate 只负责定位圆心。', '起始角累加必须同步：每画完一个扇形就把起始角推成结束角，否则后一片会错位或重叠。'],
    code: sectorAnimation,
  },
  {
    id: 'arc-gauge',
    title: '仪表盘',
    subtitle: 'Arc Gauge',
    group: '动画',
    summary: '用 arc 拼刻度仪表：底层三段低透明度弧当区间，上层粗弧从零张角补间到目标比例。',
    notes: ['指针的起始角与结束角初值都写成同一个角，等于零张角，endAngle 才有起点可补。', '中心读数是另写的静态文字，与指针的目标比例各存一份；改数值必须两处同步，否则指针与读数不一致。'],
    code: arcGauge,
  },
  {
    id: 'clipbox-animation',
    title: '裁剪揭示',
    subtitle: 'ClipBox Animation',
    group: '动画',
    summary: '四种方向的裁剪揭示：开启裁剪框变换后用 direction 指定从左到右、从右到左、从上到下、从下到上。',
    notes: ['要先 render 一次才能读到 shape 的包围盒；文件注释写明了顺序，颠倒过来裁剪框就是空的。', '时长与递增的 delay 让四段错峰却大幅重叠；想逐段看清，把 delay 拉开到接近时长即可。'],
    code: clipboxAnimation,
  },

  // ── 引擎特性 ──
  {
    id: 'serialization',
    title: '场景序列化',
    subtitle: 'Serialization',
    group: '引擎特性',
    summary: '把挂载后的场景交给 app.toJSON() 导出成普通对象，按图层数组看结构。',
    notes: ['toJSON() 返回的是对象而不是字符串，日志里能读的文本是示例自己序列化出来的。', '顺序是建图形、命名、入场景、render，最后才导出：快照反映的就是当时那棵树。'],
    code: serialization,
  },
  {
    id: 'plugin',
    title: '插件系统',
    subtitle: 'Plugin',
    group: '引擎特性',
    summary: '一个只带 install 与 dispose 的普通对象就是插件：app.use 注册，安装时能操作同一个 app。',
    notes: ['插件是普通对象，install(app) 拿到的就是那个 app，注册后还能按 name 用 getPlugin 取回。', 'dispose 里必须 cancelAnimationFrame，否则卸载后循环还在跑，文字会继续被改写。'],
    code: plugin,
  },
  {
    id: 'random-circles',
    title: '随机圆',
    subtitle: 'Random Circles',
    group: '引擎特性',
    summary: '循环里批量建 circle 节点并逐个入场景，最后统一 render 一次。',
    notes: ['每个圆都是独立节点，参数创建完就固定，适合当静态批量渲染的基线。', '入场景写在循环里、render 只在循环外调一次，避免每个圆都触发一次提交。'],
    code: randomCircles,
  },

  // ── 插件 · 图 ──
  {
    id: 'graph-plugin',
    title: '图插件',
    subtitle: 'Graph Plugin',
    group: '插件 · 图',
    summary: 'createNode 与 createEdge 声明节点和边类型，交给 graphPlugin 管生命周期与依赖。',
    notes: ['节点渲染只拿 ctx.group 与 data，子树仍用引擎原生 Node.create 拼：插件不接管画法。', '边的端点由 createEdge 的 ctx.source、ctx.target 自己算；端口落在第几行属于布局约定，插件不猜。'],
    code: graphPluginDemo,
  },
  {
    id: 'graph-lifecycle',
    title: '元素生命周期',
    subtitle: 'Element Lifecycle',
    group: '插件 · 图',
    summary: '按步推进对比三种更新：只改坐标走平移、改数据触发重建、删节点要先处理挂在它上面的边。',
    notes: ['只改 x、y 时走 translate 不重建子树；连标题、颜色一起改才会重建，清理回调跟着执行。', '删节点前先删挂在它上面的边：反过来会留下指向已删节点的边。'],
    code: graphLifecycleDemo,
  },
  {
    id: 'graph-history',
    title: '撤销重做',
    subtitle: 'Element History',
    group: '插件 · 图',
    summary: 'historyPlugin 在每次改动前存一份快照，undo 与 redo 把图元素连同边一起回滚。',
    notes: ['快照存的是操作前的状态：回调一律先 push 再改图，初始场景因此不用额外存一次。', '删节点前先用 getEdgesOf 收关联边、再批量删，否则回滚出来会缺边或留悬空边。'],
    code: graphHistoryDemo,
  },

  // ── 插件 · 选框 ──
  {
    id: 'selection-basic',
    title: '选框基础',
    subtitle: 'Selection Basic',
    group: '插件 · 选框',
    summary: 'selectionPlugin 统一处理点选、Shift 多选与空白拖拽框选，业务侧只订阅事件。',
    notes: ['悬停与框选是两个独立开关，都打开时单击、框选、悬停共用同一套命中逻辑。', '结果走总线的 selection:change 与 selection:hover-change，事件里同时给新增、移除与当前全量。'],
    code: selectionBasicDemo,
  },
  {
    id: 'selection-graph',
    title: '图选框集成',
    subtitle: 'Selection Graph',
    group: '插件 · 选框',
    summary: '把选框装到图场景上：hitDelegate 把命中上抛到带 selectable 标记的分组，节点和边都能选中。',
    notes: ['hitDelegate 从命中的叶子往上找最近的 selectable 祖先，否则点卡片上的文字会选中文字本身。', '边画两层 path：透明宽描边专接事件，可见细线关掉命中，观感与点击范围就分开了。'],
    code: selectionGraphDemo,
  },

  // ── 插件 · 拖拽 ──
  {
    id: 'drag-basic',
    title: '基础拖拽',
    subtitle: 'Drag Basic',
    group: '插件 · 拖拽',
    summary: '拖拽插件挂在纯引擎场景上：threshold 决定起拖、constraint 的 bounds 把位移夹在画布内。',
    notes: ['阈值 3 像素：按下后的轻微抖动不算拖拽，点击与拖动由这一个数分开，调大调小都改变手感。', 'constraint 的 bounds 夹住拖动结果；不写约束，节点会被拖出视口再也点不到。'],
    code: dragBasicDemo,
  },
  {
    id: 'drag-graph',
    title: '图节点拖拽',
    subtitle: 'Drag Graph',
    group: '插件 · 拖拽',
    summary: '图插件建卡片与贝塞尔边，拖拽插件在其上移动节点，边按依赖自动重算。',
    notes: ['几个插件共用同一个 hitDelegate：从命中元素往上找节点边界，拖拽与框选认得同一块区域。', '边的可拖标记默认为 false，拖拽插件不必再写过滤器排除边；想拖边得显式打开。'],
    code: dragGraphDemo,
  },

  // ── 插件 · 连线 ──
  {
    id: 'connect-basic',
    title: '基础连线',
    subtitle: 'Connect Basic',
    group: '插件 · 连线',
    summary: '连线插件接管手势：把整个节点组标成可连接，从一个节点拖到另一个节点就成一条边。',
    notes: ['可连接标在整个节点组上，省去在渲染里造端口；要区分左右端口就得改成返回子元素的函数。', '标签要关掉指针事件，否则压在图形上的文字会挡住指针，端点判定落到文字而不是分组。'],
    code: connectBasicDemo,
  },
  {
    id: 'connect-graph',
    title: '端口连线',
    subtitle: 'Connect Graph',
    group: '插件 · 连线',
    summary: '卡片带左右端口，连线插件按边类型自动建边，再配合拖拽插件就成了可编辑流程。',
    notes: ['可连接写成函数、只返回带端口标记的子元素：于是只有两个小圆点能起线，卡片本体仍可拖动。', '拖拽的 hitDelegate 见到端口标记就返回 null，把按在端口上的手势让给连线插件，否则拖端口变成移节点。'],
    code: connectGraphDemo,
  },

  // ── 插件 · 缩放 ──
  {
    id: 'zoom-basic',
    title: '基础缩放',
    subtitle: 'Zoom Basic',
    group: '插件 · 缩放',
    summary: '缩放插件接管滚轮与拖拽平移，minZoom、maxZoom 限定区间，缩放方法由外部按钮调用。',
    notes: ['上下限写死：滚轮再快也缩不到 0 或放到失真，用户总能回到可读的比例。', '放大、缩小、重置、适配视图都是插件暴露的方法，和滚轮共用同一份缩放与平移状态。'],
    code: zoomBasicDemo,
  },

  // ── 插件 · 协同 ──
  {
    id: 'interaction-coordinator',
    title: '插件协同',
    subtitle: 'Interaction Coordinator',
    group: '插件 · 协同',
    summary: '五个插件同时在场：元素用 traits 声明能力，端口由函数解析，指针流靠通道锁分配。',
    notes: ['可拖、可连线、可选中都写在元素类型的 traits 上，插件读能力而不是读类名，新增一种元素不必改插件。', '同一串指针事件只能有一个插件占用：谁先拿到通道锁谁处理，其余插件在自己的入口直接让路。'],
    code: interactionCoordinatorDemo,
  },
];

export function findBasicExample(id: string | undefined): Example | undefined {
  return id === undefined ? undefined : basicExamples.find(entry => entry.id === id);
}
