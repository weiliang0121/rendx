import { API_PATH, ChartActionError, MAX_PROMPT } from './protocol.ts';

export const RELATION_PATH = API_PATH + '/relation';

export interface RelationSchema {
  fields: { id: string; name: string; type: 'number' | 'category' }[];
}

export interface RelationPlan {
  x: string;
  y: string;
  group?: string;
  reading: 'overall' | 'groups' | 'deviation';
}

type RelationReply = { plan: RelationPlan } | { question: string };

function only(input: unknown, allowed: string[]): input is Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  // iframe 收到的 JSON 可能来自另一个窗口，只读自有数据属性。
  if (allowed.some((key) => key in input && !Object.prototype.hasOwnProperty.call(input, key))) return false;
  return Reflect.ownKeys(input).every((key) => typeof key === 'string' && allowed.includes(key) && 'value' in Object.getOwnPropertyDescriptor(input, key)!);
}

// fN 是原表列位。样本名、空列等可能已被宿主移除，剩余编号无需连续。
function readSchema(input: unknown): RelationSchema {
  if (!only(input, ['fields']) || !Array.isArray(input.fields) || input.fields.length < 2 || input.fields.length > 12) throw new ChartActionError('请提供 2 至 12 个可用字段。');
  const fields: RelationSchema['fields'] = [];
  for (let i = 0; i < input.fields.length; i++) {
    const field: unknown = Object.getOwnPropertyDescriptor(input.fields, i)?.value;
    if (!only(field, ['id', 'name', 'type'])) throw new ChartActionError('每列只需提供编号、名称和类型。');
    const { id, name, type } = field;
    if (typeof id !== 'string' || !/^f(?:[1-9]|1[0-2])$/.test(id) || typeof name !== 'string' || !name.trim() || name.length > 40 || /[\p{Cc}\p{Cs}\uFFFE\uFFFF]/u.test(name) || (type !== 'number' && type !== 'category') || fields.some((f) => f.id === id || f.name === name)) throw new ChartActionError('请核对字段编号、名称和类型。列名与编号各自不能重复。');
    fields.push({ id, name, type });
  }
  if (fields.filter((f) => f.type === 'number').length < 2) throw new ChartActionError('查看关系至少需要两个数值字段。');
  return { fields };
}

export function readRelationPlan(input: unknown, schema: RelationSchema): RelationPlan {
  if (!only(input, ['x', 'y', 'group', 'reading'])) throw new ChartActionError('请只选择横轴、纵轴、分组和读图方式。');
  const { x, y, group, reading } = input;
  const numeric = (id: unknown): id is string => schema.fields.some((f) => f.type === 'number' && f.id === id);
  if (!numeric(x) || !numeric(y) || x === y) throw new ChartActionError('横轴与纵轴需要两个不同的数值字段。');
  if (reading !== 'overall' && reading !== 'groups' && reading !== 'deviation') throw new ChartActionError('请选择整体关系、分组对照或偏离最大的点。');
  if (group === undefined) {
    if (reading === 'groups') throw new ChartActionError('分组对照需要一个类别字段。');
    return { x, y, reading };
  }
  if (reading === 'overall' || typeof group !== 'string' || !schema.fields.some((f) => f.id === group && f.type === 'category')) throw new ChartActionError('只有分组对照或组内偏离可以指定一个已有类别字段。');
  return { x, y, group, reading };
}

// 两端都重新构造请求，只传列说明、本轮问题及当前读图计划，不附带原表与分组取值。
export function relationRequest(input: unknown) {
  if (!only(input, ['schema', 'context', 'question']) || typeof input.question !== 'string' || !input.question.trim() || input.question.length > MAX_PROMPT) throw new ChartActionError('请提供字段说明、当前视图和本轮问题。');
  const schema = readSchema(input.schema);
  return { schema, question: input.question.trim(), context: readRelationPlan(input.context, schema) };
}

export function relationReply(input: unknown, schema: RelationSchema): RelationReply {
  if (only(input, ['plan', 'question', 'model', 'usage'])) {
    if (!('question' in input)) return { plan: readRelationPlan(input.plan, schema) };
    if (!('plan' in input) && typeof input.question === 'string' && input.question.trim() && input.question.length <= 300 && !/[\r\n]/.test(input.question)) return { question: input.question.trim() };
  }
  throw new ChartActionError('请返回一份关系读图计划或一个澄清问题。');
}

export async function requestRelation(schema: RelationSchema, context: RelationPlan, question: string, signal: AbortSignal): Promise<RelationReply> {
  const request = relationRequest({ schema, question, context });
  signal.throwIfAborted();
  const response = await fetch(RELATION_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request), signal });
  const result: unknown = await response.json();
  signal.throwIfAborted();
  if (!response.ok) throw new Error(result && typeof result === 'object' && 'message' in result && typeof result.message === 'string' ? result.message : '无法选择散点图字段，请重试。');
  return relationReply(result, request.schema);
}
