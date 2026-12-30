import arcGauge from './demos/arc-gauge.js?raw';
import areaChart from './demos/area-chart.js?raw';
import attributeAnimation from './demos/attribute-animation.js?raw';
import basicShapes from './demos/basic-shapes.js?raw';
import clipboxAnimation from './demos/clipbox-animation.js?raw';
import connectBasicDemo from './demos/connect-basic.js?raw';
import connectGraphDemo from './demos/connect-graph.js?raw';
import customData from './demos/custom-data.js?raw';
import dashPatterns from './demos/dash-patterns.js?raw';
import dirtyRegions from './demos/dirty-regions.js?raw';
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

import type { Example } from '../../shared/src/example/types';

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
    summary: '用 Node.create() 设置圆、矩形、直线和文字的样式，再用 shape.from() 指定各自的几何参数。',
    notes: ['给 Node.create() 传入类型名和样式，修改 fill 或 stroke 可以改变填充色或描边色。', '圆需要圆心和半径，矩形需要左上角坐标和宽高，直线需要两个端点。文字的第一个参数是字符串，随后是位置坐标。'],
    code: basicShapes,
  },
  {
    id: 'round-rect',
    title: '圆角矩形',
    subtitle: 'Round Rect',
    group: '基础渲染',
    summary: '给矩形设置统一半径或分别指定四个角的半径，比较胶囊形和对角圆角的效果。',
    notes: ['用 shape.from() 定位矩形并设置宽高，用 shape.options() 单独调整圆角半径。', '按左上、右上、右下、左下的顺序传入四个半径。交换两个对角的半径，观察下方两组圆角的差别。'],
    code: roundRect,
  },
  {
    id: 'dash-patterns',
    title: '虚线样式',
    subtitle: 'Dash Patterns',
    group: '基础渲染',
    summary: '调整 strokeDasharray 中的线段长度和间隔，对比五种虚线及圆和矩形的虚线轮廓。',
    notes: ['strokeDasharray 交替指定实线段和空隙的长度。改变其中一项，可以对照相邻线条查看变化。', '圆和矩形用相同的描边属性控制虚线。示例取消填充，便于观察闭合轮廓。'],
    code: dashPatterns,
  },
  {
    id: 'path-shape',
    title: '自由路径',
    subtitle: 'Path Shape',
    group: '基础渲染',
    summary: '用 SVG 贝塞尔曲线指令描出心形，再用循环生成一系列直线段，连成螺旋线。',
    notes: ['心形由三次贝塞尔曲线组成。修改控制点可以改变轮廓，末尾的 Z 闭合路径。', '螺旋线由 200 条线段连接而成。修改角度步长，观察螺旋线的圈数如何变化。'],
    code: pathShape,
  },

  // ── 定位与变换 ──
  {
    id: 'transform',
    title: '变换分组',
    subtitle: 'Transform',
    group: '定位与变换',
    summary: '在局部坐标系中沿圆周排列六个小圆，再用 Group.translate() 平移整组图形。',
    notes: ['用正弦和余弦计算六个小圆相对分组原点的位置。', '修改分组的平移量可以移动全部图形，同时保留小圆之间的相对位置。'],
    code: transform,
  },
  {
    id: 'z-index',
    title: '层叠顺序',
    subtitle: 'Z-Index',
    group: '定位与变换',
    summary: '将 setZ(i) 改成 setZ(-i)，观察六个半透明矩形的遮挡顺序如何变化。',
    notes: ['示例按顺序添加矩形，z 值从 0 依次递增。', '保留节点的添加顺序，只修改 z 值，就能观察到重叠区域的绘制顺序改变。'],
    code: zIndex,
  },
  {
    id: 'symbol',
    title: '符号图元',
    subtitle: 'Symbol',
    group: '定位与变换',
    summary: '用相同的尺寸绘制十种预设符号，按名称对照每种符号的形状。',
    notes: ['通过 shape.from() 指定尺寸，用 shape.options() 选择符号类型。', '每行排列五个符号，下方的标签直接使用对应的类型名。'],
    code: symbol,
  },
  {
    id: 'image',
    title: '图片节点',
    subtitle: 'Image',
    group: '定位与变换',
    summary: '为两张远程图片指定位置和显示尺寸，观察图片加载后画布如何更新。',
    notes: ['图片地址和目标矩形都由 shape.from() 指定。修改宽高比可以观察图片如何缩放。', '示例从远程地址加载图片。首次绘制时图片可能仍在加载，加载完成后引擎会安排重绘。'],
    code: image,
  },

  // ── 场景图 ──
  {
    id: 'scene-tree',
    title: '场景树',
    subtitle: 'Scene Tree',
    group: '场景图',
    summary: '用 find() 递归查找嵌套分组中的节点，再用 path() 查看它在场景树中的路径。',
    notes: ['root 下有两个分支。调用 find() 时将第二个参数设为 true，便可查找分支内名为 a-1 的圆。', '控制台分别输出该圆的路径和另一个分支的子节点数量。'],
    code: sceneTree,
  },
  {
    id: 'multi-layer',
    title: '多图层',
    subtitle: 'Multi-Layer',
    group: '场景图',
    summary: '用 getLayer() 分别取得背景层和内容层，将网格放在图形下方。',
    notes: ['初始化 App 时用 layers 声明 background 和 content 两层。', '背景层每隔 30 像素绘制一条网格线。内容层单独绘制两个圆和一个矩形。'],
    code: multiLayer,
  },
  {
    id: 'visibility-toggle',
    title: '显示开关',
    subtitle: 'Visibility',
    group: '场景图',
    summary: '点击任一可见方块，用 setDisplay() 隐藏或显示下一个方块。',
    notes: ['四个方块依次控制下一个方块的显示状态，最后一个控制第一个。', '示例读取目标节点的 display 值，再将相反的值传给 setDisplay()。隐藏的方块仍留在场景树中。'],
    code: visibilityToggle,
  },
  {
    id: 'pointer-events',
    title: '指针事件',
    subtitle: 'Pointer Events',
    group: '场景图',
    summary: '用 setPointerEvents(false) 让蓝色矩形忽略指针事件，点击重叠处可触发下方红色矩形的事件。',
    notes: ['蓝色矩形位于上层，关闭指针事件后仍然可见。', '将鼠标移入重叠区域，再点击，观察下层矩形的悬停和点击反馈。'],
    code: pointerEvents,
  },
  {
    id: 'solar-system',
    title: '太阳系',
    subtitle: 'Solar System',
    group: '场景图',
    summary: '用嵌套分组模拟地球和月球公转，从月球的世界矩阵读取位置并绘制轨迹。',
    notes: ['每一级分组分别用旋转控制公转角度，用平移控制轨道半径。', '从月球的 worldMatrix 中读取平移分量，依次连接采样点得到轨迹。'],
    code: solarSystem,
  },

  // ── 事件与交互 ──
  {
    id: 'interactive-hover',
    title: '交互悬停',
    subtitle: 'Hover',
    group: '事件与交互',
    summary: '移入矩形时改变描边和透明度，移出时恢复样式，点击后在控制台查看矩形编号。',
    notes: ['pointerenter 将透明度从 0.8 调至 1，并加粗描边。pointerleave 恢复原有样式。', '设置 attrs 后调用 app.render()，让画布显示最新样式。'],
    code: interactiveHover,
  },
  {
    id: 'drag-drop',
    title: '拖拽交互',
    subtitle: 'Drag & Drop',
    group: '事件与交互',
    summary: '按下时记录指针与节点的偏移量，在场景上监听移动和松开事件，让拖动保持原有的抓取位置。',
    notes: ['按下时用指针坐标减去节点的当前平移量。移动时减去这段偏移，得到新的平移量。', '在 app.scene 上监听 pointermove 和 pointerup，指针移出矩形后仍能在画布内继续拖动。'],
    code: dragDrop,
  },
  {
    id: 'event-bubbling',
    title: '事件冒泡',
    subtitle: 'Event Bubbling',
    group: '事件与交互',
    summary: '点击内层红圆，在控制台查看事件路径和捕获、目标、冒泡三个阶段的执行顺序。',
    notes: ['外层和内层分组均注册捕获与冒泡监听器。捕获从外向内执行，冒泡从内向外执行。', '目标节点用 composedPath() 取出事件路径，再将沿途的节点名称打印到控制台。'],
    code: eventBubbling,
  },

  // ── 图形与数据 ──
  {
    id: 'sector-arc',
    title: '扇形与弧',
    subtitle: 'Sector & Arc',
    group: '图形与数据',
    summary: '按占比累加五个扇区的角度，调整内半径，用同一组数据绘制饼图和环形图。',
    notes: ['将每项占比乘以 2π 得到对应的圆心角。后一块扇区从前一块的结束角开始。', '两张图的外半径都是 120 像素，内半径分别为 0 和 60 像素。'],
    code: sectorArc,
  },
  {
    id: 'polygon-curve',
    title: '多边形与曲线',
    subtitle: 'Polygon & Curve',
    group: '图形与数据',
    summary: '根据角度和半径计算正五边形与星形的顶点，再用自然样条连接一组正弦曲线采样点。',
    notes: ['正五边形的五个顶点位于同一个圆上。星形有十个顶点，半径在 70 和 35 像素之间交替。', '多边形接收一组顶点。曲线的采样点按段组织，本例只传一段。'],
    code: polygonCurve,
  },
  {
    id: 'area-chart',
    title: '面积图',
    subtitle: 'Area Chart',
    group: '图形与数据',
    summary: '用 area 填充两条曲线之间的区域，再用实线和虚线分别描出上下边界。',
    notes: ['上下两条曲线在相同的横坐标处取样，填充区域随两条边界的起伏变化。', '两条边界分别用 curve 描边，可以单独修改线宽、颜色和虚线间隔。'],
    code: areaChart,
  },

  // ── 视觉属性 ──
  {
    id: 'gradient',
    title: '渐变',
    subtitle: 'Gradient',
    group: '视觉属性',
    summary: '调整渐变方向和色标，对比矩形的水平、垂直渐变与圆形的径向渐变。',
    notes: ['stops 中的每一项包含位置和颜色，位置从 0 到 1。修改中间色标的位置可以移动颜色分界。', '线性渐变用两端的坐标指定方向，径向渐变用两个圆的圆心和半径指定范围。'],
    code: gradient,
  },
  {
    id: 'static-clip',
    title: '静态裁剪',
    subtitle: 'Clip Path',
    group: '视觉属性',
    summary: '分别用圆形和三角形路径裁剪矩形，对照虚线轮廓查看保留的区域。',
    notes: ['两个矩形的宽高相同，分别用 attrs.clip() 设置圆形和三角形裁剪路径。', '虚线轮廓由独立的圆和多边形节点绘制，可以对照裁剪后的图形查看边界。'],
    code: staticClip,
  },
  {
    id: 'custom-data',
    title: '自定义数据',
    subtitle: 'Custom Data',
    group: '视觉属性',
    summary: '将产品名、销量和增长率存入 node.data，点击柱子时在控制台读取这些字段。',
    notes: ['柱高表示销量，颜色由增长率的正负决定。', '点击时从 data 读取产品信息。悬停时调整 opacity，再调用 app.render() 更新画面。'],
    code: customData,
  },

  // ── 动画 ──
  {
    id: 'translate-animation',
    title: '平移与缩放',
    subtitle: 'Translate',
    group: '动画',
    summary: '给圆的平移设置三次缓入缓出，给矩形的缩放设置弹性缓动，对比两种运动效果。',
    notes: ['圆在两秒内向右平移 440 像素。矩形用 1.5 秒缩放到原来的两倍。', '调用 useTransform() 配置节点动画，用 repeat(true) 循环播放。'],
    code: translateAnimation,
  },
  {
    id: 'rotate-animation',
    title: '旋转动画',
    subtitle: 'Rotate',
    group: '动画',
    summary: '让六个圆点组成的分组围绕中心匀速旋转，每三秒转一圈。',
    notes: ['六个圆点围绕分组的局部原点排列，分组的原点平移到画布中心。', '从 0 旋转到 2π 正好完成一圈。linear 让转速保持恒定，repeat(true) 让动画循环播放。'],
    code: rotateAnimation,
  },
  {
    id: 'attribute-animation',
    title: '属性动画',
    subtitle: 'Attribute',
    group: '动画',
    summary: '为填充色、描边色和透明度设置补间动画，用 delay 错开五个圆点的启动时间。',
    notes: ['在同一条动画上连续调用 attr()，可以让填充色和透明度共用时长与缓动函数。', '五个圆点使用相同的动画时长，逐个增加 delay 可以让颜色变化依次开始。'],
    code: attributeAnimation,
  },
  {
    id: 'easing-showcase',
    title: '缓动对比',
    subtitle: 'Easing Showcase',
    group: '动画',
    summary: '让十个圆点在两秒内移动相同距离，比较不同缓动函数的加速、减速和回弹效果。',
    notes: ['每个圆点的目标位移都是 430 像素，持续时间均为 2000 毫秒。', '先对比 linear 和 inOutCubic，再观察 outBounce 和 outElastic 在接近终点时的运动轨迹。'],
    code: easingShowcase,
  },
  {
    id: 'sector-animation',
    title: '扇形生长',
    subtitle: 'Sector Animation',
    group: '动画',
    summary: '逐步增大扇区的 endAngle，让饼图和环形图的各个扇区依次展开。',
    notes: ['每个扇区的初始结束角等于起始角，随后通过 shape.transform 将结束角增大到目标值。', '每段动画持续一秒，相邻扇区依次延迟 200 毫秒开始。'],
    code: sectorAnimation,
  },
  {
    id: 'arc-gauge',
    title: '仪表盘',
    subtitle: 'Arc Gauge',
    group: '动画',
    summary: '用三段彩色圆弧标出数值区间，让进度弧从起点延伸到 72% 的位置。',
    notes: ['进度弧从零张角开始，在 1.8 秒内覆盖总角度的 72%。', '中心读数由独立的文字节点显示。改变进度弧的目标比例时，也要更新这段文字。'],
    code: arcGauge,
  },
  {
    id: 'clipbox-animation',
    title: '裁剪揭示',
    subtitle: 'ClipBox Animation',
    group: '动画',
    summary: '以矩形的包围盒为裁剪范围，对比从左、右、上、下四个方向逐步显示图形的效果。',
    notes: ['先调用 useClipBoxTransform()，再将各矩形的包围盒传给裁剪动画。', 'lr、rl、tb 和 bt 分别对应四个展开方向。每段动画持续 1.5 秒，相邻动画间隔 300 毫秒启动。'],
    code: clipboxAnimation,
  },

  // ── 引擎特性 ──
  {
    id: 'dirty-regions',
    title: 'Canvas 局部重绘',
    subtitle: 'Dirty Regions',
    group: '引擎特性',
    summary: '分别开启和关闭局部重绘，点击「改两端」，比较 Canvas 清除的区域数和设备像素数。',
    notes: ['点击「改一处」让左上方色块在红色和黄色之间切换。「改两端」同时更新右下方的色块，两次修改只调用一次 app.render()。', '切换 layer.dirtyRect 会重绘整层。再点「改两端」，比较同一次操作在两种模式下的清除范围。', '「改全部」会更新每个矩形，即使已开启局部重绘也会重绘整层。图下方统计本次 clearRect() 的调用次数和清除的设备像素总数。'],
    code: dirtyRegions,
  },
  {
    id: 'serialization',
    title: '场景序列化',
    subtitle: 'Serialization',
    group: '引擎特性',
    summary: '用 app.toJSON() 导出场景，在控制台查看图层和命名节点的序列化结果。',
    notes: ['给圆和矩形命名后加入场景，再调用 app.toJSON() 生成快照对象。', '控制台用 JSON.stringify() 展示快照文本，并从 layers 数组读取图层数量。'],
    code: serialization,
  },
  {
    id: 'plugin',
    title: '插件系统',
    subtitle: 'Plugin',
    group: '引擎特性',
    summary: '注册一个帧率计数插件，按名称查找插件，并在卸载时取消动画帧回调。',
    notes: ['app.use() 安装插件后，可以用 app.getPlugin() 按名称查找它。', '示例用独立的 requestAnimationFrame 循环统计浏览器回调频率，每秒更新一次显示。', 'dispose() 中调用 cancelAnimationFrame() 停止计数。'],
    code: plugin,
  },
  {
    id: 'random-circles',
    title: '随机圆',
    subtitle: 'Random Circles',
    group: '引擎特性',
    summary: '随机生成 80 个圆的位置、半径和颜色，全部加入场景后统一绘制一次。',
    notes: ['每个圆都是一个独立节点，重新运行示例会生成新的位置、半径和颜色。', '将 app.render() 放在循环结束后，可以一次绘制全部节点。'],
    code: randomCircles,
  },

  // ── 插件 · 图 ──
  {
    id: 'graph-plugin',
    title: '图插件',
    subtitle: 'Graph Plugin',
    group: '插件 · 图',
    summary: '定义卡片、列表和贝塞尔连线，根据源节点和目标节点的端口位置计算连线端点。',
    notes: ['节点的渲染函数用 Node.create() 创建图形和文字，再加入 ctx.group。', '边的渲染函数读取 ctx.source 和 ctx.target，根据各自的布局计算端口坐标。'],
    code: graphPluginDemo,
  },
  {
    id: 'graph-lifecycle',
    title: '元素生命周期',
    subtitle: 'Element Lifecycle',
    group: '插件 · 图',
    summary: '依次移动节点、更新数据和增删元素，观察节点何时重建以及关联边如何更新。',
    notes: ['只更新坐标时移动已有分组，更新业务数据时重建节点内容。可在控制台查看清理回调。', '示例先移除连线 e-ac 和节点 C，再查询节点 B 的关联边，最后批量添加两个节点及其连线。'],
    code: graphLifecycleDemo,
  },
  {
    id: 'graph-history',
    title: '撤销重做',
    subtitle: 'Element History',
    group: '插件 · 图',
    summary: '修改图之前保存快照，用撤销和重做按钮恢复节点的位置、颜色及关联边。',
    notes: ['每次修改前调用 history.push() 记录当前场景。', '删除节点 B 及其关联边后点击撤销，检查节点和连线是否一起恢复。'],
    code: graphHistoryDemo,
  },

  // ── 插件 · 选框 ──
  {
    id: 'selection-basic',
    title: '选框基础',
    subtitle: 'Selection Basic',
    group: '插件 · 选框',
    summary: '单击选中图形，按住 Shift 多选，或从空白处拖出选框，在控制台查看选中项的变化。',
    notes: ['开启 enableHover 和 enableMarquee 后，可以分别体验悬停与框选。', 'selection:change 报告新增、移除和当前选中项。selection:hover-change 的 current 表示当前悬停目标。'],
    code: selectionBasicDemo,
  },
  {
    id: 'selection-graph',
    title: '图选框集成',
    subtitle: 'Selection Graph',
    group: '插件 · 选框',
    summary: '用 hitDelegate 将点击目标定位到可选分组，点击卡片内容或连线即可选中整个图元素。',
    notes: ['hitDelegate 沿父子关系向上查找最近的 selectable 分组。点击卡片上的文字或背景都能选中整张卡片。', '连线用较宽的透明路径接收指针事件，另用一条细线显示外观。'],
    code: selectionGraphDemo,
  },

  // ── 插件 · 拖拽 ──
  {
    id: 'drag-basic',
    title: '基础拖拽',
    subtitle: 'Drag Basic',
    group: '插件 · 拖拽',
    summary: '设置 3 像素的拖动阈值，用 bounds 限制节点的平移范围。',
    notes: ['threshold 设为 3 像素，可以避免轻微抖动触发拖动。', 'bounds 约束节点的平移坐标，图形边缘仍可能超出画布。', '拖动时按 Esc 可取消操作并恢复原来的位置。'],
    code: dragBasicDemo,
  },
  {
    id: 'drag-graph',
    title: '图节点拖拽',
    subtitle: 'Drag Graph',
    group: '插件 · 拖拽',
    summary: '拖动卡片，观察关联的贝塞尔连线如何随节点位置更新。',
    notes: ['选框与拖动插件共用 hitDelegate，把卡片中的不同图形映射到同一个图节点。', '按住 Shift 多选后可以一起拖动多个节点。按 Esc 取消拖动，观察节点和边如何恢复。'],
    code: dragGraphDemo,
  },

  // ── 插件 · 连线 ──
  {
    id: 'connect-basic',
    title: '基础连线',
    subtitle: 'Connect Basic',
    group: '插件 · 连线',
    summary: '从一个圆形节点拖到另一个节点建立连接，拖动中可按 Esc 取消。',
    notes: ['connectable 设为 true 时，整个圆形节点分组都可以作为端点。', '标签关闭指针事件。拖到另一个节点后松开，控制台会显示当前连接数。', 'edgeType 设为 null，由连线插件记录连接。'],
    code: connectBasicDemo,
  },
  {
    id: 'connect-graph',
    title: '端口连线',
    subtitle: 'Connect Graph',
    group: '插件 · 连线',
    summary: '从卡片左右两侧的端口拖出连线，拖动卡片时查看连线端点如何跟随。',
    notes: ['卡片通过 connectable 函数返回左右两个端口，连线插件根据端口信息创建贝塞尔连线。', '拖动插件的 hitDelegate 遇到端口返回 null，让连线插件处理端口上的手势。'],
    code: connectGraphDemo,
  },

  // ── 插件 · 缩放 ──
  {
    id: 'zoom-basic',
    title: '基础缩放',
    subtitle: 'Zoom Basic',
    group: '插件 · 缩放',
    summary: '滚动滚轮平移视图，按住 Ctrl 或 Cmd 滚动缩放，使用按钮重置视图或让内容适应画布。',
    notes: ['minZoom 和 maxZoom 将缩放比例限制在 20% 到 500% 之间。', '按住空格拖动或用鼠标中键拖动可以平移。点击重置或适配视图，比较两种方式对缩放比例和位置的影响。'],
    code: zoomBasicDemo,
  },

  // ── 插件 · 协同 ──
  {
    id: 'interaction-coordinator',
    title: '插件协同',
    subtitle: 'Interaction Coordinator',
    group: '插件 · 协同',
    summary: '试着选择、拖动或连接不同颜色的卡片，在控制台查看各插件如何协调手势。',
    notes: ['绿色卡片可拖动和连线，黄色卡片可拖动，红色卡片固定。三种卡片都可以选中。', 'traits 声明每类元素支持的操作。绿色卡片通过端口函数指定连线的起点和终点。', '手势通过互斥通道协调，优先级较高的插件可以抢占通道。控制台会记录通道的获取、释放和抢占。'],
    code: interactionCoordinatorDemo,
  },
];

export function findBasicExample(id: string | undefined): Example | undefined {
  return id === undefined ? undefined : basicExamples.find((entry) => entry.id === id);
}
