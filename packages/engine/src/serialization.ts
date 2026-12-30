import { Graphics } from './core/graphics';
import { Node } from './scene/node';
import { Group } from './scene/group';
import { Layer } from './scene/layer';

import type { AO, GradientOptions, ClipPath, Mat2d } from '@weiliang0121/rendx-core';
import type { LayerConfig } from './scene/layer';
import type { ShapeType } from './shapes';

// ========================
// JSON Schema Types
// ========================

export interface RendxJSON {
  version: 1;
  width: number;
  height: number;
  layers: LayerJSON[];
  /** 插件序列化数据（key = plugin.name） */
  plugins?: Record<string, Record<string, unknown>>;
}

export interface LayerJSON {
  name: string;
  index: number;
  culling?: boolean;
  spatialIndex?: boolean;
  dirtyRect?: boolean;
  /** 旧版快照没有此字段，就地恢复时保留图层现有变换。 */
  transform?: TransformJSON;
  children: ChildJSON[];
}

export type ChildJSON = NodeJSON | GroupJSON;

export interface TransformJSON {
  independentTransform?: boolean;
  /** 显式设置的基准矩阵。旧快照省略此项，默认单位阵。 */
  baseMatrix?: Mat2d;
  translate?: [number, number];
  rotate?: number;
  scale?: [number, number];
}

export interface GraphicsJSON extends TransformJSON {
  name?: string;
  className?: string;
  z?: number;
  /** 显式设置过的可见性；缺省 = 跟随父级 */
  visible?: boolean;
  display?: boolean;
  /** 显式设置过的 pointerEvents；缺省 = 跟随父级 */
  pointerEvents?: boolean;
  data?: AO;
}

export interface NodeJSON extends GraphicsJSON {
  type: 'node';
  shapeType: string;
  args: unknown[];
  options?: unknown[];
  attrs?: AO;
  gradient?: GradientOptions;
  clipPath?: ClipPath;
}

export interface GroupJSON extends GraphicsJSON {
  type: 'group';
  children: ChildJSON[];
}

// ========================
// Shape property mappings
// ========================

/** 每种 shape 的 from() 参数对应的实例属性名 */
const SHAPE_FROM_KEYS: Record<string, string[]> = {
  text: ['text', 'x', 'y'],
  circle: ['cx', 'cy', 'r'],
  rect: ['x', 'y', 'width', 'height'],
  line: ['x1', 'y1', 'x2', 'y2'],
  path: ['d'],
  curve: ['segments'],
  area: ['upperSegments', 'lowerSegments'],
  polygon: ['points'],
  sector: ['r', 'startAngle', 'endAngle', 'innerRadius', 'outerRadius', 'padAngle'],
  arc: ['r', 'startAngle', 'endAngle', 'radius'],
  symbol: ['r'],
  round: ['x', 'y', 'width', 'height'],
  rectBuffer: ['buffer'],
  image: ['src', 'x', 'y', 'width', 'height'],
};

/** 每种 shape 的 options() 参数对应的实例属性名（仅有 options 的 shape） */
const SHAPE_OPTIONS_KEYS: Record<string, string[]> = {
  text: ['layoutOptions'],
  curve: ['curve', 'closed'],
  area: ['curve'],
  polygon: ['curve', 'closed'],
  sector: ['rc'],
  symbol: ['symbol'],
  round: ['rx', 'ry'],
};

/** 当前快照格式版本。读到别的版本直接报错：照着旧规矩去解一份新格式，只会得到一张悄悄画错的图 */
export const RENDX_JSON_VERSION = 1;

/**
 * 深拷贝快照里的值：普通对象与数组逐层拷，类型化数组拷成新的，其余（函数、类实例）按引用留着。
 *
 * 快照必须和活的场景彻底断开——`data`、`attrs`、曲线的点集都是可变对象，浅拷贝的话
 * 「拍完快照再改节点」会连快照一起改，撤销回去的就不是当时的状态了。反过来恢复时也一样：
 * 同一份 JSON 可能被恢复两次，节点不能直接拿 JSON 里的对象当自己的。
 */
function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map(cloneValue) as T;
  if (ArrayBuffer.isView(value)) return (value as unknown as { slice(): unknown }).slice() as T;
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const out: AO = {};
      for (const key of Object.keys(value)) out[key] = cloneValue((value as AO)[key]);
      return out as T;
    }
  }
  return value;
}

const warned = new Set<string>();

/** 同一种造型只报一次：一万个节点报一万行等于没报 */
function warnOnce(key: string, message: string) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`[rendx-engine] ${message}`);
}

// ========================
// Serialization
// ========================

function serializeTransform(g: Graphics): TransformJSON {
  const json: TransformJSON = {};
  if (g.independentTransform) json.independentTransform = true;
  const base = g.baseMatrix;
  if (base) json.baseMatrix = base;
  const [tx, ty] = g._translate;
  if (tx !== 0 || ty !== 0) json.translate = [tx, ty];
  if (g._rotate !== 0) json.rotate = g._rotate;
  const [sx, sy] = g._scale;
  if (sx !== 1 || sy !== 1) json.scale = [sx, sy];

  return json;
}

function serializeGraphicsProps(g: Graphics): GraphicsJSON {
  const json: GraphicsJSON = serializeTransform(g);
  if (g.name) json.name = g.name;
  if (g.className) json.className = g.className;
  if (g.z !== 0) json.z = g.z;
  // 存的是「自己这一层」的值，不是沿父链求出来的有效值：
  // 存有效值会把「跟随父级」固化成显式覆盖，恢复后父级再显示，子级却还藏着
  if (g.ownVisible !== null) json.visible = g.ownVisible;
  if (!g.ownDisplay) json.display = false;
  if (g.ownPointerEvents !== null) json.pointerEvents = g.ownPointerEvents;

  if (Object.keys(g.data).length > 0) json.data = cloneValue(g.data);
  return json;
}

function serializeNode(node: Node): NodeJSON | null {
  const shapeType = node.shapeType;
  const fromKeys = shapeType ? SHAPE_FROM_KEYS[shapeType] : undefined;
  if (!fromKeys) {
    // 不在注册表里的造型（手工 `new Node(shape, attrs)` 的自定义 Shape）存不下来。
    // 跳过是唯一能做的，但必须出声：否则撤销一次图形就消失，而且没有任何报错。
    warnOnce(`serialize:${shapeType}`, `toJSON() 跳过了造型为 "${shapeType || '(未命名)'}" 的节点：它不在序列化注册表里，快照恢复后这些节点不会回来。`);
    return null;
  }

  // 类型化数组进 JSON 会变成 {"0":…,"1":…}：存成普通数组，恢复时再转回去
  const args = node.shape.getProps(fromKeys).map((v) => (ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<number>) : cloneValue(v)));

  const json: NodeJSON = {
    type: 'node',
    shapeType,
    args,
    ...serializeGraphicsProps(node),
  };

  // Options（仅当存在 options 映射时）
  const optKeys = SHAPE_OPTIONS_KEYS[shapeType];
  if (optKeys) {
    const opts = node.shape.getProps(optKeys);
    if (opts.some((v) => v !== undefined)) {
      json.options = cloneValue(opts);
    }
  }

  // Attributes
  const attrKeys = Object.keys(node.attrs.values);
  if (attrKeys.length > 0) {
    json.attrs = cloneValue(node.attrs.values);
  }

  // Gradient
  if (node.attrs.gradientOptions) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id, ...rest } = node.attrs.gradientOptions;
    if (node.attrs.hasAutoGradientRegion) delete rest.region;
    json.gradient = cloneValue(rest) as GradientOptions;
  }

  // ClipPath
  if (node.attrs.clipPath) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id, ...rest } = node.attrs.clipPath;
    json.clipPath = { ...rest } as ClipPath;
  }

  return json;
}

function serializeChild(g: Graphics): ChildJSON | null {
  if (g.type === 3) return serializeNode(g as Node);
  if (g.type === 2) return serializeGroup(g);
  return null;
}

function serializeGroup(g: Graphics): GroupJSON {
  const children: ChildJSON[] = [];
  for (const child of g.children) {
    const c = serializeChild(child);
    if (c) children.push(c);
  }

  return {
    type: 'group',
    ...serializeGraphicsProps(g),
    children,
  };
}

export function serializeLayer(layer: Layer): LayerJSON {
  const json: LayerJSON = {
    name: layer.layerName,
    index: layer.layerIndex,
    transform: serializeTransform(layer),
    children: [],
  };

  if (!layer.culling) json.culling = false;
  if (layer.spatialIndex) json.spatialIndex = true;
  if (layer.dirtyRect) json.dirtyRect = true;

  for (const child of layer.children) {
    const c = serializeChild(child);
    if (c) json.children.push(c);
  }

  return json;
}

/** 序列化整个 App 场景为 JSON */
export function serialize(layers: Layer[], width: number, height: number): RendxJSON {
  const layerJSONs: LayerJSON[] = [];
  for (const layer of layers) {
    if (layer.isEventLayer) continue;
    layerJSONs.push(serializeLayer(layer));
  }

  return {
    version: RENDX_JSON_VERSION,
    width,
    height,
    layers: layerJSONs,
  };
}

// ========================
// Deserialization
// ========================

// 恢复已有图层时还要清掉快照中省略的变换。新建的节点和组已经具有默认值。
function deserializeTransform(g: Graphics, json: TransformJSON, reset = false) {
  g.independentTransform = json.independentTransform ?? false;
  if (reset || json.translate) g.translate(...(json.translate ?? [0, 0]));
  if (reset || json.rotate !== undefined) g.rotate(json.rotate ?? 0);
  if (reset || json.scale) g.scale(...(json.scale ?? [1, 1]));
  if (reset || json.baseMatrix) g.setMatrix(json.baseMatrix ?? null);
}

function deserializeGraphicsProps(g: Graphics, json: GraphicsJSON) {
  if (json.name) g.setName(json.name);
  if (json.className) g.setClassName(json.className);
  if (json.z !== undefined) g.setZ(json.z);
  if (json.visible !== undefined) g.setVisible(json.visible);
  if (json.display === false) g.setDisplay(false);
  if (json.pointerEvents !== undefined) g.setPointerEvents(json.pointerEvents);
  deserializeTransform(g, json);
  if (json.data) g.data = cloneValue(json.data);
}

function deserializeNode(json: NodeJSON): Node {
  // 类型名来自数据，编译期收不窄：按基类 Shape 的宽签名调用，名字不对由 createShape 在运行时报错
  const node: Node = Node.create(json.shapeType as ShapeType, cloneValue(json.attrs ?? {}));
  const args = cloneValue(json.args);
  if (json.shapeType === 'rectBuffer') node.shape.from(new Float32Array(args[0] as number[]));
  else node.shape.from(...args);
  if (json.options) node.shape.options(...cloneValue(json.options));
  if (json.gradient) node.attrs.gradient(cloneValue(json.gradient));
  if (json.clipPath) node.attrs.clip({ ...json.clipPath });
  deserializeGraphicsProps(node, json);
  return node;
}

function deserializeChild(json: ChildJSON): Graphics {
  if (json.type === 'node') return deserializeNode(json);
  return deserializeGroup(json);
}

function deserializeGroup(json: GroupJSON): Group {
  const group = new Group();
  deserializeGraphicsProps(group, json);
  for (const child of json.children) {
    group.add(deserializeChild(child));
  }
  return group;
}

/** 版本不认识就报错，不猜 */
export function assertJSONVersion(json: RendxJSON) {
  if (json?.version !== RENDX_JSON_VERSION) {
    throw new Error(`不认识的快照版本：${String(json?.version)}（当前只支持 version ${RENDX_JSON_VERSION}）。`);
  }
}

/**
 * 把一层的快照内容装进一个**已有的** Layer（先清空它的子节点）。
 *
 * `restoreFromJSON()` 用它就地恢复：层对象与它的画布都留着，只换内容。
 * 外面拿着的 `app.getLayer('default')` 引用在撤销之后仍然是画面上那一层。
 */
export function deserializeLayerInto(layer: Layer, json: LayerJSON) {
  layer.removeChildren();
  layer.culling = json.culling !== false;
  layer.spatialIndex = json.spatialIndex === true;
  layer.dirtyRect = json.dirtyRect === true;
  if (json.transform) deserializeTransform(layer, json.transform, true);
  for (const child of json.children) {
    layer.add(deserializeChild(child));
  }
}

/** 从 JSON 反序列化，创建层和节点（不包含 App 实例） */
export function deserialize(json: RendxJSON, cfg: Partial<LayerConfig>): Layer[] {
  assertJSONVersion(json);
  const layers: Layer[] = [];
  for (const layerJSON of json.layers) {
    const layer = new Layer(layerJSON.name, layerJSON.index, cfg);
    deserializeLayerInto(layer, layerJSON);
    layers.push(layer);
  }
  return layers;
}
