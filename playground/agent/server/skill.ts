import { readFileSync } from 'node:fs';

import { SKILL_MODULES } from '../src/protocol.ts';

import type { ChatRequest, SkillModule, SkillVariant } from '../src/protocol.ts';

const ROOT = 'skills/rendx-visualize/';
export const SKILL_FILES = {
  full: ROOT + 'variants/full.md',
  compact: ROOT + 'variants/compact.md',
} as const;

// 路由只决定读哪些说明。工具、当前视图和是否提交操作仍由原协议约束。
const DIAGRAM = /流程|架构|时序|依赖|分支|步骤|路径|连线|箭头|节点|组件|调用|发送|回复|回执|消息|环节|先后|diagram|flowchart|architecture|sequence|dependenc|workflow/i;
const CHART = /折线|柱状|柱形|条形图|面积图|趋势|走势|单量|总量|渠道|[横纵]轴|系列|图例|排名|排序|逐日|从高到低|bar chart|line chart|area chart|trend|rank/i;
const INTERACTION = /联动|分流|主图|副图|拖动|拖拽|滑块|单图|一起高亮|共享选区|linked|dispatch|slider/i;
const DATA = /缺失|缺少|(?:没|未)(?:有)?(?:上报|交|报|数据)|冲突|矛盾|不同单位|换算|折算|统一.{0,3}(?:单位|成|按)|每[包箱盒]|分母|百分比|占比|[\u4e00-\u9fff]率|金额|销售额|多份|两份|更正|纠正|改错|记反|修正|missing|convert|ratio|percent|correct/i;
const READ = /多少|几[次单吨人个元条支件]|是不是|分别有|合计|中位数|平均|how many|how much|what is/i;
const DRAW = /画|绘制|绘图|图表|做[个张]|作图|改图|改成|换成|改为|调整|切换|去掉|取消|修正|plot|draw|change|switch/i;
const RESUME = /按(?:原来|刚才|之前)|接着|继续|刚确认|补充|重试|再试|画吧|出图吧|try again|continue/i;

// 当前请求优先。仅在补充资料或省略任务的追问中回看前一条用户消息。
// 不读取图内标签、模型回复或评测元数据，也不接受客户端指定的文件路径。
export function selectSkillModules({ messages, view, feedback }: ChatRequest): SkillModule[] {
  const input = messages.at(-1)?.content.trim() ?? '';
  let text = input;
  if (RESUME.test(input) && !CHART.test(input) && !DIAGRAM.test(input) && !INTERACTION.test(input)) {
    const prior =
      feedback?.question ??
      messages
        .slice(0, -1)
        .reverse()
        .find((m) => m.role === 'user')?.content;
    if (prior) text = prior + '\n' + input;
  }
  const data = DATA.test(text);
  // 排除局部否定后再检查是否还有绘图要求，如「画流程，异常分支不用画」。
  const affirmative = input.replace(/(?:不要|不用|无需|别)(?:画|绘制|改图)(?:图表?)?/g, '');
  const readOnly = /只(?:答|回复|写一个)/.test(input) || ((affirmative !== input || READ.test(input)) && !DRAW.test(affirmative));
  if (readOnly) return data ? ['data'] : [];

  // 从新任务的明确类型开始。仅有「再加一条」之类的指代时才沿用当前视图。
  const newChart = /另画|新图|自定义/.test(input);
  const diagram = DIAGRAM.test(text);
  const chart = CHART.test(text);
  if (diagram && (!chart || /架构图|流程图|时序图|依赖关系|diagram/i.test(input))) return ['diagram'];
  const activeControls = view && view.source !== 'diagram' && view.detail;
  if (INTERACTION.test(text) || (!newChart && (activeControls || /两仓|[一二]号仓/.test(text)))) return data ? ['interaction', 'data'] : ['interaction'];
  if (view?.source === 'diagram' && !chart && !data && !newChart) return ['diagram'];
  if (chart || DRAW.test(text) || (view && view.source !== 'diagram')) return data ? ['chart', 'data'] : ['chart'];
  return data ? ['data'] : [];
}

function filesFor(variant: SkillVariant | undefined, modules: readonly SkillModule[]) {
  if (!variant) return [SKILL_FILES.full];
  const files: string[] = [SKILL_FILES.compact];
  if (variant === 'routed' || variant === 'examples') {
    for (const name of modules) files.push(ROOT + 'references/' + name + '.md');
    if (variant === 'examples') for (const name of modules) files.push(ROOT + 'examples/' + name + '.md');
  }
  return files;
}

// Eval 指纹覆盖该版本可能加载的全部文件，模型仅接收本轮实际选中的正文。
export function skillFiles(variant?: SkillVariant) {
  return filesFor(variant, SKILL_MODULES);
}

export function loadSkill(request: ChatRequest): { body?: string; modules?: SkillModule[] } {
  if (request.skill === false) return {};
  const variant = request.skillVariant;
  const modules = variant === 'routed' || variant === 'examples' ? selectSkillModules(request) : undefined;
  const files = filesFor(variant, modules ?? []);
  const body = files
    .map((file) =>
      readFileSync(new URL('../../../' + file, import.meta.url), 'utf8')
        .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
        .trim(),
    )
    .join('\n\n');
  return { body, modules };
}
