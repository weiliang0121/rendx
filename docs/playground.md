# Playground

想用一句话生成图表，打开 [Agent 对话](#agent-对话)。想了解图形怎么画，打开基础示例或图表示例。修改代码后点击 Run 或按 Ctrl/Cmd + Enter 重新绘制，点击 Reset 恢复示例。

| 入口                                                                            | 内容                                         |
| ------------------------------------------------------------------------------- | -------------------------------------------- |
| [基础示例目录](https://weiliang0121.github.io/rendx/playground/basic/)          | 形状、事件、动画以及独立插件                 |
| [图表示例目录](https://weiliang0121.github.io/rendx/playground/chart/)          | 数据变换、报表图形、标度、分面与交互         |
| [Agent 对话](https://weiliang0121.github.io/rendx/playground/agent/)            | 在线试用示例数据，本地连接 DeepSeek 对话     |
| [多视图联动](https://weiliang0121.github.io/rendx/playground/agent/views.html)  | 选日期、调分流比例，比较两个渠道和仓库的订单 |
| [流式订单演示](https://weiliang0121.github.io/rendx/playground/agent/live.html) | 按天更新订单，试验断开、续传和取消           |
| [色卡](https://weiliang0121.github.io/rendx/playground/palette/)                | [图表配色](/chart/palette)的在线目录         |
| [图编辑器](/graph-editor)                                                       | 插件组合及完整应用                           |

示例 URL 使用 `example.html?id=<id>`。基础示例使用固定的浅色画布，图表示例随站点主题刷新。同一示例的显示、运行与重置使用同一份源文件。

## Agent 对话

首次打开页面就能看到一周的模拟订单。点选一天，或拖动框选连续几天。也可以让图表获得焦点，用左右键浏览，按 Enter 选中，按住 Shift 移动扩大选区，按 Esc 清除。图表右上角可以切换到数据表或导出带选框的 SVG。

### 连续修改同一张图

输入框下方默认选择「新增图表」，便于保留多张图做对照。想继续修改某张图，展开菜单，按图号和标题选择目标。在[静态示例](https://weiliang0121.github.io/rendx/playground/agent/)上可以直接试，不需要模型。

1. 选择「更新图 1」，点击「按渠道拆分」。每日总量变为 App 和 Web 两组柱子，图号仍是 1。
2. 框选周三至周五，点击「改成折线图」。选中的三天仍然高亮。再点「只看选中项」，横轴缩至这三天，合计 342 单。
3. 切换到「新增图表」，点击「整周趋势」。图 2 显示完整一周，图 1 仍只展示三天。选择「更新图 1」就能继续修改它。

更新后的图会移到最新回复。点击旧回复里的「查看最新图」可以跳转，想看当时的图则用[历史回放](#恢复和回放会话)。在更新模式下，操作另一张图的选区或联动模式会切换追问目标，发送前可以核对菜单中的图号。

连接模型后也能用同一个菜单选择目标。等待回复时改了目标图的选区、视图或表格，或切换了目标，返回的绘图结果会另存为新图。换一份数据也会新增图表。纯文字回复、停止和失败都保留当前图。

### 用对话绘制配图

在[静态示例](https://weiliang0121.github.io/rendx/playground/agent/)点击「下单流程图」「支付时序图」或「服务架构图」。页面用预先写好的数据绘制，不会向模型发请求。

1. 点击「支付时序图」，从上往下阅读用户端、订单服务、库存服务和支付服务的六条消息。
2. 在输入框下方选择刚才的图号，点击「改成流程图」。再点「改为横向」，观察相同的连接如何重新排列。
3. 点击卡片右上角的表格按钮核对每条连线的起点、终点和说明。过宽的图可以在卡片内滚动。点击「适应宽度」查看全图，再点「放大查看」阅读标签。下载 SVG 会保留原始尺寸。

[连接 DeepSeek](#连接-deepseek) 后，可以直接描述业务关系。例如「用时序图画登录过程。客户端向网关提交登录请求，网关向账户服务核对用户，账户服务返回身份，网关通知客户端登录成功」。选择刚生成的图号，再问「在返回成功前，增加网关写入会话的步骤」。

模型在每轮绘图时选择一种工具。可以在「绘图详情」核对工具名和参数。配图之间可以沿用图号，数值图与配图之间切换会新增一张图。当前接收[节点和连线的结构化声明](/agent/runtime#模型如何选图)，复杂分组和嵌套时序片段可直接使用 [Mermaid 配图包](/guide/mermaid)。

### 试试双图联动和分流模拟

在订单卡片上就能完成以下操作，无需配置模型。

1. 点击「双图联动」，在下方的分渠道订单图里选中周三到周五。上方的每日订单图同步高亮这三天。核对两张图的表格，342 单中 App 占 210 单，Web 占 132 单。
2. 切换到「分流模拟」，上下拖动分流点，或点击轨道后用方向键微调。把一号仓调到 70%，一号仓分到 239 单，二号仓分到 103 单。分配以选中日期为准，清除选区后按整张图的可见日期计算。模拟不改动订单明细。
3. 点击分流图右上角的下载按钮，导出当前比例和单量。切回「单图」会收起下方视图。每张回复卡片都单独保存选区，重新操作旧图即可从那里继续追问。

联动与模拟只适用于有渠道明细的内置订单。自定义数据仍可点选、框选和切换图形。

### 连接 DeepSeek

GitHub Pages、静态预览和未配置密钥的开发环境提供整周趋势、分渠道对比和周末订单三个本地示例。要用自己的话提问，在 `playground/.env.local` 中配置 DeepSeek，或通过同名进程环境变量提供配置。

```dotenv
DEEPSEEK_API_KEY=你的密钥
DEEPSEEK_MODEL=deepseek-flash
```

已有配置文件时，可以只设置 `RENDX_DEEPSEEK_ENV_FILE` 指向它。路径相对于 `playground/`，也可使用绝对路径。开发服务依次从进程环境、`.env.local`、指定的文件读取每一项。密钥只供本机开发服务使用，不要加 `VITE_` 前缀。

配置后在仓库根目录启动或重启开发服务，打开 `http://localhost:5174/agent/`。

```bash
pnpm --filter rendx-playground dev
```

1. 输入「把每日总量和渠道拆分画成联动的两张图」。在任一张图中选中周三至周五，问「这几天哪个渠道的订单更多？」
2. 继续说「把选中的这几天做成两仓分流模拟，一号仓占 60%」。拖到 70% 后，再问「按刚调整好的比例，两个仓各分到多少单？」发送时会附上当前比例和本地计算的单量。
3. 点击「新对话」，输入「画一张季度营收柱状图，单位万元，第一季度 15、第二季度 30、第三季度 22、第四季度 38」。支持柱状图、折线图和面积图，每图最多 48 个分类、4 个系列。

按 Enter 发送，按 Shift + Enter 换行。点击建议问题也会直接发送。**发送时会把问题、近期对话以及当前图的数据和选区或配图的节点与连线交给 DeepSeek，并使用对应账户的额度。** 若上次绘图校验失败，下一次发送还会附带原问题和校验反馈。开关 Visualize Skill 可控制是否给模型额外的绘图和选区指引，详见[对照实验](/agent/experiments#skill-对照实验)。

文字回复逐段显示。若摘要注明「仅文字，未改图」，这一轮没有新增或更新图表，即使模型声称已完成修改。绘图时，服务端会等模型返回完整动作并校验数据，再由浏览器用 Rendx 绘制。示例订单和图注由本地代码计算。自定义数据由模型从问题中提取，可用表格核对。生成中可以停止，失败后可以重试，已有图表仍可操作。

如果你已选择「更新图」，收到的只有文字，且目标和版本都没变，可以展开最近一条回复的「回复详情」，点击「请调用绘图工具，按上一条要求改图」。这会发送一条新消息并使用模型额度。只想读数时无需操作。

### 补充缺失的数据

[连接 DeepSeek](#连接-deepseek) 后，试着分两次发消息。

1. 输入「东店到货 18 箱，西店还没上报，南店 7 箱。按这个顺序画三家店的对比柱状图，不能漏掉一家，也不要估算」。观察助手是否询问西店的到货量。使用澄清工具时，展开「澄清详情」可以查看问题。原图和选区会保留。
2. 输入「刚确认西店是 0 箱，现在画吧」。打开图表的表格，检查西店是否排在第二行，数值是否为 0。

尚未上报和到货量为零需要分开处理。若模型把空值交给绘图工具，页面会提示补充数据。模型也可能直接猜出一个数字，请核对表格。[查看澄清与读图评测](/agent/experiments#复杂追问与澄清)。

### 自动纠错

连接模型后，输入框下方会显示「自动纠错」，默认关闭。勾选后，如果模型给出的绘图参数不符合要求，例如连线指向了不存在的节点，开发服务会带上校验原因和原参数，请模型再试一次。**每个问题最多额外调用一次模型，可能增加费用。** 你可以在纠错中途停止。再次失败时，原图和选区都还在。

展开「绘图详情」可对照两次参数和用量。格式正确的数值也可能抄错，仍需在表格中核对。[查看触发条件和限制](/agent/runtime#自动纠错)。

刷新后开关回到关闭状态。打开历史记录或回放不会套用当时的开关，手动重试以当前勾选为准。

### 恢复和回放会话

发送消息、框选、切换视图或调整分流比例后，页面会自动保存。刷新当前标签页可恢复对话、已提交的图表更新、选区、分流比例和 Skill 设置。发送后还没收到完整回复就刷新，页面会标记中断，只有点击「重试」才会再次请求模型。点击「新对话」会保留旧记录。在右上角打开「历史」即可继续以前的对话、回放操作、导出 JSON 或删除记录。

- **回放**支持播放、暂停、逐步前进或后退，也能拖动进度条。回放只读取已保存的事件，不会重发请求或再次下载 SVG。点击「返回对话」回到最新状态。
- **回复详情**展示本轮耗时、模型名称、Skill 状态和服务返回的 token 数。绘图回复可以核对工具参数和最终图表数据。停止或中断时，部分指标可能缺失，页面不会自动重试。
- **导出 JSON** 包含问题、模型公开回复、工具参数、图表数据和交互记录。分享前请检查内容。工具调用的参数可能包含原始业务数据。

记录保存在当前浏览器的 `localStorage`，当前标签页通过 `sessionStorage` 记住会话 ID。`localhost` 和 `127.0.0.1` 的记录相互独立。服务端没有历史库，清除站点数据会删除记录。存储不足或被禁用时，页面会提示保存失败，可先导出当前会话再离开。

### 多视图联动

在 Agent 对话页点击「多视图」。[订单分流模拟](https://weiliang0121.github.io/rendx/playground/agent/views.html)使用一周的示例订单，所有交互都在浏览器里完成，无需密钥。

1. 点击「周末」。订单从整周 764 单收窄到 232 单，其中 App 125 单，Web 107 单。也可以在「每日订单」上框选一段日期，或点击某一天。只选一天时，渠道小图会从趋势线换成占比条。
2. 在「仓库分流」里拖动分流点，或聚焦后按方向键。把一号仓比例调到 61%，周末订单就会分成 142 单和 90 单。
3. 点击「订单流程」，查看订单从渠道汇总到两个仓库的去向。窄屏时流程图改为从上往下读。切回「仓库分流」后仍可从 61% 继续调整。
4. 点击各视图右上角的下载按钮，分别导出 SVG。每日订单保留整周趋势和选区，渠道和分流图展示选区内的数据。

页面刷新后会恢复初始示例，不写入对话历史。实现见 [Runtime 视图接口](/packages/runtime#挂载与更新视图)。

### 流式订单演示

点击 Agent 页顶栏的「流式演示」。页面每隔约 1.2 秒收到一条事件，整个过程使用固定的示例订单，无需模型或密钥。

1. 周三先收到 App 的 50 单，柱子呈橙色。点击「暂时断开」，刷新本标签页。图表和序号仍停在断开时，点击「继续接收」会补上缺少的几天。
2. 收到周日时共 718 单。随后周三补报 Web 的 46 单，同一根柱子更新为 96 单，整周共 764 单。图下方可以展开查看最近一条事件。
3. 点击「重新开始」，在收到几天的订单后点击「取消本轮」。已绘制的图仍可查看。这一轮已经结束，若要重试请重新开始。

页上标有「浏览器模拟」时，浏览器根据开轮时间模拟事件到达，适用于静态站点或未安装 CAPiX 的工作区。要实际观察 HTTP 分块、重连请求和服务端取消，按下面的步骤在仓库根目录启动开发服务。打开 `/agent/live.html`，确认状态旁显示「CAPiX」。

```sh
pnpm --dir examples/capix install --ignore-workspace --frozen-lockfile --ignore-scripts
pnpm --filter rendx-playground dev
```

本地 CAPiX 示例要求 Node.js 22.23.2 或更高版本和已安装的工作区依赖。浏览器取得轮次 ID 后，在同一标签页刷新会从最后确认的序号继续。暂停、完成或取消的轮次会保留原状态。恢复需要浏览器允许使用 `sessionStorage`。

CAPiX 每轮从创建时起保留 120 秒。若服务重启或轮次过期，页面保留已收到的订单，点击「重新开始」可创建新一轮。详见[续传协议](/agent/runtime#一张图如何断线续传)。

### 用 CAPiX 生成离线报告

想把图表和操作过程交给别人看，可以生成一个独立 HTML 文件。生成和阅读都在本地完成，无需配置模型。示例使用 Node.js 22.23.2 或更高版本。先在仓库根目录安装工作区依赖，再单独安装 CAPiX。

```sh
pnpm install --frozen-lockfile
pnpm --dir examples/capix install --ignore-workspace --frozen-lockfile --ignore-scripts
node examples/capix/report.mjs
node examples/capix/report.mjs --static
```

打开 `.local/capix/report.html`，默认显示最后一步。回到第 3 步核对周三至周五的 342 单，再看一号仓从 60% 调到 70% 时分到的订单如何变化。你可以在图上试别的比例，点击「还原这一步」或切换步骤就能回到记录值。「静态阅读」展示每张图的最终结果，展开「查看数据」可逐项核对。

`.local/capix/static.html` 只保留每张图的最终状态。流程图、架构图和时序图在生成报告时就已绘制完成，交互版还可回看历史版本并展开关系表。交互版在浏览器禁用脚本时也会显示这些内容。

要处理自己的会话，先在「历史」里导出 JSON，把下方文件名换成本地路径。只支持包含图表的第 1 版会话，输入文件上限为 4 MiB。

```sh
node examples/capix/report.mjs --session ./rendx-session.json --out .local/capix/my-report.html
```

**分享前请核对图表数据。** 报告省略对话正文、模型信息和工具参数，仍包含标题、分类、系列、数值以及配图中的节点和消息。交互版还保留各步的图表与选区。具体限制见[宿主设计](/agent/runtime#从会话到独立报告)。

## 基础示例

### 基础渲染

| 示例                                                                                            | 说明                                                                                        |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [基础图形](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=basic-shapes)  | 用 `Node.create()` 设置圆、矩形、直线和文字的样式，再用 `shape.from()` 指定各自的几何参数。 |
| [圆角矩形](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=round-rect)    | 给矩形设置统一半径或分别指定四个角的半径，比较胶囊形和对角圆角的效果。                      |
| [虚线样式](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=dash-patterns) | 调整 `strokeDasharray` 中的线段长度和间隔，对比五种虚线及圆和矩形的虚线轮廓。               |
| [自由路径](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=path-shape)    | 用 SVG 贝塞尔曲线指令描出心形，再用循环生成一系列直线段，连成螺旋线。                       |

### 定位与变换

| 示例                                                                                        | 说明                                                                      |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [变换分组](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=transform) | 在局部坐标系中沿圆周排列六个小圆，再用 `Group.translate()` 平移整组图形。 |
| [层叠顺序](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=z-index)   | 将 `setZ(i)` 改成 `setZ(-i)`，观察六个半透明矩形的遮挡顺序如何变化。      |
| [符号图元](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=symbol)    | 用相同的尺寸绘制十种预设符号，按名称对照每种符号的形状。                  |
| [图片节点](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=image)     | 为两张远程图片指定位置和显示尺寸，观察图片加载后画布如何更新。            |

### 场景图

| 示例                                                                                                | 说明                                                                                      |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [场景树](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=scene-tree)          | 用 `find()` 递归查找嵌套分组中的节点，再用 `path()` 查看它在场景树中的路径。              |
| [多图层](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=multi-layer)         | 用 `getLayer()` 分别取得背景层和内容层，将网格放在图形下方。                              |
| [显示开关](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=visibility-toggle) | 点击任一可见方块，用 `setDisplay()` 隐藏或显示下一个方块。                                |
| [指针事件](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=pointer-events)    | 用 `setPointerEvents(false)` 让蓝色矩形忽略指针事件，点击重叠处可触发下方红色矩形的事件。 |
| [太阳系](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=solar-system)        | 用嵌套分组模拟地球和月球公转，从月球的世界矩阵读取位置并绘制轨迹。                        |

### 事件与交互

| 示例                                                                                                | 说明                                                                                 |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [交互悬停](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=interactive-hover) | 移入矩形时改变描边和透明度，移出时恢复样式，点击后在控制台查看矩形编号。             |
| [拖拽交互](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=drag-drop)         | 按下时记录指针与节点的偏移量，在场景上监听移动和松开事件，让拖动保持原有的抓取位置。 |
| [事件冒泡](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=event-bubbling)    | 点击内层红圆，在控制台查看事件路径和捕获、目标、冒泡三个阶段的执行顺序。             |

### 图形与数据

| 示例                                                                                                | 说明                                                                         |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [扇形与弧](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=sector-arc)        | 按占比累加五个扇区的角度，调整内半径，用同一组数据绘制饼图和环形图。         |
| [多边形与曲线](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=polygon-curve) | 根据角度和半径计算正五边形与星形的顶点，再用自然样条连接一组正弦曲线采样点。 |
| [面积图](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=area-chart)          | 用 `area` 填充两条曲线之间的区域，再用实线和虚线分别描出上下边界。           |

### 视觉属性

| 示例                                                                                            | 说明                                                                     |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [渐变](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=gradient)          | 调整渐变方向和色标，对比矩形的水平、垂直渐变与圆形的径向渐变。           |
| [静态裁剪](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=static-clip)   | 分别用圆形和三角形路径裁剪矩形，对照虚线轮廓查看保留的区域。             |
| [自定义数据](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=custom-data) | 将产品名、销量和增长率存入 `node.data`，点击柱子时在控制台读取这些字段。 |

### 动画

| 示例                                                                                                    | 说明                                                                       |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [平移与缩放](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=translate-animation) | 给圆的平移设置三次缓入缓出，给矩形的缩放设置弹性缓动，对比两种运动效果。   |
| [旋转动画](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=rotate-animation)      | 让六个圆点组成的分组围绕中心匀速旋转，每三秒转一圈。                       |
| [属性动画](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=attribute-animation)   | 为填充色、描边色和透明度设置补间动画，用 `delay` 错开五个圆点的启动时间。  |
| [缓动对比](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=easing-showcase)       | 让十个圆点在两秒内移动相同距离，比较不同缓动函数的加速、减速和回弹效果。   |
| [扇形生长](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=sector-animation)      | 逐步增大扇区的 `endAngle`，让饼图和环形图的各个扇区依次展开。              |
| [仪表盘](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=arc-gauge)               | 用三段彩色圆弧标出数值区间，让进度弧从起点延伸到 72% 的位置。              |
| [裁剪揭示](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=clipbox-animation)     | 以矩形的包围盒为裁剪范围，对比从左、右、上、下四个方向逐步显示图形的效果。 |

### 引擎特性

| 示例                                                                                                   | 说明                                                                           |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| [Canvas 局部重绘](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=dirty-regions) | 分别开启和关闭局部重绘，点击「改两端」，比较 Canvas 清除的区域数和设备像素数。 |
| [场景序列化](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=serialization)      | 用 `app.toJSON()` 导出场景，在控制台查看图层和命名节点的序列化结果。           |
| [插件系统](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=plugin)               | 注册一个帧率计数插件，按名称查找插件，并在卸载时取消动画帧回调。               |
| [随机圆](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=random-circles)         | 随机生成 80 个圆的位置、半径和颜色，全部加入场景后统一绘制一次。               |

### 插件 · 图

| 示例                                                                                                  | 说明                                                                     |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [图插件](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=graph-plugin)          | 定义卡片、列表和贝塞尔连线，根据源节点和目标节点的端口位置计算连线端点。 |
| [元素生命周期](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=graph-lifecycle) | 依次移动节点、更新数据和增删元素，观察节点何时重建以及关联边如何更新。   |
| [撤销重做](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=graph-history)       | 修改图之前保存快照，用撤销和重做按钮恢复节点的位置、颜色及关联边。       |

### 插件 · 选框

| 示例                                                                                                | 说明                                                                              |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [选框基础](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=selection-basic)   | 单击选中图形，按住 Shift 多选，或从空白处拖出选框，在控制台查看选中项的变化。     |
| [图选框集成](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=selection-graph) | 用 `hitDelegate` 将点击目标定位到可选分组，点击卡片内容或连线即可选中整个图元素。 |

### 插件 · 拖拽

| 示例                                                                                           | 说明                                                    |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| [基础拖拽](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=drag-basic)   | 设置 3 像素的拖动阈值，用 `bounds` 限制节点的平移范围。 |
| [图节点拖拽](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=drag-graph) | 拖动卡片，观察关联的贝塞尔连线如何随节点位置更新。      |

### 插件 · 连线

| 示例                                                                                            | 说明                                                           |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| [基础连线](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=connect-basic) | 从一个圆形节点拖到另一个节点建立连接，拖动中可按 Esc 取消。    |
| [端口连线](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=connect-graph) | 从卡片左右两侧的端口拖出连线，拖动卡片时查看连线端点如何跟随。 |

### 插件 · 缩放

| 示例                                                                                         | 说明                                                                            |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| [基础缩放](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=zoom-basic) | 滚动滚轮平移视图，按住 Ctrl 或 Cmd 滚动缩放，使用按钮重置视图或让内容适应画布。 |

### 插件 · 协同

| 示例                                                                                                      | 说明                                                                 |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| [插件协同](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=interaction-coordinator) | 试着选择、拖动或连接不同颜色的卡片，在控制台查看各插件如何协调手势。 |

## 图表示例

### 基础标记

| 示例                                                                                               | 说明                                                                                             |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| [柱状图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=bar)                | 按年代汇总全球月度气温距平，以零为基线绘制 14 根柱子，对比正负距平。                             |
| [折线图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=line)               | 绘制 1880 至 2016 年的全球年均气温距平。将 1940 至 1945 年的值设为 `null`，观察折线如何断开。    |
| [多系列折线](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=line-multi)     | 将三家公司的年均股价以 2000 年为基期换算成指数，对比 `linear`、`monotone-x` 和 `step` 三种插值。 |
| [面积图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=area)               | 填充年均气温距平曲线与零线之间的区域，观察缺值年份如何分隔两段面积。                             |
| [堆叠面积](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=area-stacked)     | 按月累计直营、加盟和线上销量，用 `y0` 和 `y` 分别指定每层的下界和上界。                          |
| [点图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=point)                | 对照 344 只企鹅的喙长与喙深。两条记录缺少测量值，图中绘制 342 个点。                             |
| [气泡图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=bubble)             | 用横纵坐标表示生育率和预期寿命，用平方根标度将人口映射为 3 至 18 像素的气泡半径。                |
| [横向条形图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=bar-horizontal) | 将 x 轴设为数值轴，按部门排列六根横条，在每根横条末端标注人数。                                  |
| [堆叠柱](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=bar-stacked)        | 将产品、服务和授权收入按季度堆叠，在每根柱子下方标出该季度的总收入。                             |

### 数据变换

选择图表上方的参数，点击「查看数据」核对[变换后的结果行](/chart/transforms)。拖动分栏可调整画布宽度，宽屏下也可以勾选 320 px 查看窄屏布局。结果表中的小数最多显示六位有效数字，悬停可查看完整值。「导出 SVG」保存当前参数、主题和尺寸下的图表。

| 示例                                                                                                    | 说明                                                               |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [分渠道销售额](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=channel-sales)     | 把线上和门店两列转成堆叠柱，切换金额与占比，缩窄画布观察长标签。   |
| [门店排行](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=store-ranking)         | 按销售额、订单量或客单价选出前五家门店，对照同一批订单的三种排名。 |
| [移动平均](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=moving-average)        | 切换 3、7、14 日窗口，对照每日访问量与移动平均线，观察短期波动。   |
| [频数直方图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=histogram)           | 选择 1、2 或 5 mm 的组距，观察 342 只企鹅的喙长分布，保留空区间。  |
| [月度订单同比](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=period-comparison) | 把两年的月度订单按月份对齐，比较同比增量与增长率，识别基数的影响。 |

### 报表图形

在[报表图形目录](https://weiliang0121.github.io/rendx/playground/chart/#报表图形)打开示例，切换图表上方的选项，再点击「查看数据」核对读数。

| 示例                                                                                            | 说明                                                                                   |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [分组柱状图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=grouped-bar) | 切换竖向和横向，比较五家门店的堂食、外卖和自提订单量。南山店缺报外卖，组内仍保留空位。 |
| [热力图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=heatmap)         | 对照网店一周的访问量与成交数。周三凌晨记录为零，周四 16–20 时缺测，观察两格的区别。    |
| [瀑布图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=waterfall)       | 切换预算和实际金额，逐项核对成本、人工和店租，查看利润为何比预算低 5 万元。            |

### 请求更新

在[更新已有图表](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=chart-session)中，点击「周三 +40 单」更正已有记录，再补录周六。图下方会显示每次提交的 JSON。切换到折线图，拖动分栏，核对更正后的订单总数。

点击「无效更新」让纵轴读取不存在的金额列。`safeUpdate()` 会报告 `channels.y`，画布仍显示上一次成功的结果。此时点击「导出 SVG」可以保存这张图，或点击「移除周六」继续更新。

[Agent 流式绘图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=chart-stream)在本地模拟分批到达的 NDJSON 字节流。第一条消息先画出周一和周二。点击「暂停」，再点「下一条」逐行查看图下方的 JSON。第 4 行缺少星期，订单合计保持在 350 单。下一行补齐周五，合计增加到 480 单。点击「继续」看完一周，或用「重播」从头开始。

[选中日期后追问](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=chart-follow-up)默认选中周三至周五，共 342 单。点击「按渠道拆分」，核对 App 的 210 单和 Web 的 132 单。点击「放大选区」把横轴缩到三天，再点「整周横轴」恢复七天。两次操作都应保留原选区。

点击图中的某一天、拖动框选或用起止日期菜单改选。点击「合计不符」模拟渠道多报一单，点击「错误字段」模拟纵轴引用了不存在的字段。两次尝试都保留上一次有效的画面。点击「回放」从首批数据开始，点击「下一步」暂停并逐步检查。示例使用本地模拟数据，无需模型服务。

### 极坐标

| 示例                                                                                     | 说明                                                                     |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [饼图 / 环形](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=pie) | 按地区销售额占比分配环形图的扇区角度，悬停查看各地区的金额和占比。       |
| [玫瑰图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=rose)     | 将圆周等分为八个扇区，用半径表示各品类的订单数，借助三圈参考线比较数值。 |
| [雷达图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=radar)    | 把五个维度的分数映射到半径，用闭合折线连接各维度的顶点，再叠加圆点标记。 |

### 组合与统计

| 示例                                                                                         | 说明                                                                                   |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [组合图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=compose)      | 柱和折线共用月份轴，分别用左轴读取销售额、用右轴读取占比。                             |
| [箱线图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=box)          | 按企鹅物种用 `groupBox()` 汇总体重，在箱线图上叠加均值点，与中位线对照。               |
| [小提琴图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=violin)     | 用 `groupViolin()` 估计三种企鹅的鳍长分布，结合密度轮廓和内嵌箱线图比较各组。          |
| [误差棒](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=errorbar)     | 将五组光速测量结果分别汇总为均值和近似 95% 置信区间，每组有 20 个读数。                |
| [坐标轴与网格](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=guides) | 为月度实测值和 70 万元目标线配置双列图例，让水平网格线与纵轴刻度对齐。                 |
| [越界裁剪](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=clip)       | 将纵轴上限固定为 80，对比开启和关闭裁剪时数值为 95 的柱子如何显示。                    |
| [矩形网格](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=facet)      | 将各地区的季度数据按三列分面。地区数从六个减至三个再恢复时，观察面板和坐标轴如何调整。 |

### 标度与窗口

| 示例                                                                                 | 说明                                                                                     |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| [对数轴](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=log)  | 将生育率映射到线性横轴，将人口映射到对数纵轴。人口刻度每上升一级，数值扩大到原来的十倍。 |
| [窗口](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=window) | 移动 x 轴的显示范围，在 4000 行数据中选取绘制折线所需的行，保留窗口两侧的邻点。          |

### 过渡与动画

| 示例                                                                                            | 说明                                                                                     |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [过渡动画](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=transition)    | 固定 12 个月的刻度位置，对比柱高变化的补间动画和八根柱子移除、恢复时的淡出淡入。         |
| [长度变化](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=reflow)        | 在四根柱和八根柱之间切换，观察柱宽、位置、坐标轴和网格如何同步变化。                     |
| [折线数据过渡](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=line-flow) | 按月份匹配折线上的点。数据从八个月增至九个月再减至六个月时，观察折线和圆点如何同步更新。 |
| [悬停提示](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=tooltip)       | 将指针移到某个月份所在列，让准线对齐该月，同时查看销售额和占比。                         |
| [刷选](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=brush)             | 沿横轴拖出选区，松开指针后查看选中的数据点数量和对应的数值区间。                         |

### 扩展

| 示例                                                                                                 | 说明                                                                                   |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [自定义 mark 与 guide](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=custom) | 用[自定义 mark 与 guide](/chart/custom) 标注各渠道的平均首次响应时长和 24 小时目标线。 |

## 维护示例

- 基础示例源文件在 `playground/basic/src/demos/`，图表示例在 `playground/chart/src/charts/`。在对应的 `src/registry.ts` 登记新增示例的稳定 id、分类与说明。
- `playground/shared/src/example/` 提供目录、示例页和运行时。示例使用完整的 `@weiliang0121/rendx-*` 包名，运行时只注入登记的模块。示例的 `container`、`chartTheme()`、`chartDemo()` 与 `./data/<name>.js` 由 Playground 提供。
- 数据变换和报表图形示例用 `chartDemo()` 提供参数切换、容器测量、表格和导出。复制到独立应用时，用[准备请求与重新排版](/chart/agent-harness#在容器尺寸变化时重新排版)接入自己的容器。
- 「Canvas 局部重绘」「更新已有图表」和「Agent 流式绘图」用 `ResizeObserver` 观察预览区，调用 `reportSize()` 更新 Playground 工具栏的尺寸。复制到独立应用时可删除这行调用，并在卸载时断开观察器、调用 `app.dispose()`。
- 数据位于 `playground/shared/src/data/`，各文件头注明来源及整理方式。示例代码决定筛选与聚合。
- 在本地通过 `pnpm --filter rendx-playground dev` 运行并检查示例。发布前用 `pnpm --filter rendx-playground build` 验证产物。
