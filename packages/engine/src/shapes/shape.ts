import { TextShape } from './text';
import { CircleShape } from './circle';
import { RectShape } from './rect';
import { LineShape } from './line';
import { PathShape } from './path';
import { CurveShape } from './curve';
import { AreaShape } from './area';
import { PolygonShape } from './polygon';
import { SectorShape } from './sector';
import { ArcShape } from './arc';
import { SymbolShape } from './symbol';
import { RoundShape } from './round';

import { RectBufferShape } from './rect-buffer';
import { ImageShape } from './image';

import type { Shape } from '../core';

/**
 * 形状类型名 → 形状类。`Node.create('circle')` 靠它推出 `node.shape` 是 `CircleShape`，
 * 于是 `shape.from(...)` 的参数个数与类型、形状名拼没拼错，都在编译期查。
 */
export interface ShapeMap {
  text: TextShape;
  circle: CircleShape;
  rect: RectShape;
  line: LineShape;
  path: PathShape;
  curve: CurveShape;
  area: AreaShape;
  polygon: PolygonShape;
  sector: SectorShape;
  arc: ArcShape;
  symbol: SymbolShape;
  round: RoundShape;
  rectBuffer: RectBufferShape;
  image: ImageShape;
}

/** 内置形状的类型名 */
export type ShapeType = keyof ShapeMap;

const shapes: { [K in ShapeType]: new () => ShapeMap[K] } = {
  text: TextShape,
  circle: CircleShape,
  rect: RectShape,
  line: LineShape,
  path: PathShape,
  curve: CurveShape,
  area: AreaShape,
  polygon: PolygonShape,
  sector: SectorShape,
  arc: ArcShape,
  symbol: SymbolShape,
  round: RoundShape,
  rectBuffer: RectBufferShape,
  image: ImageShape,
};

export function createShape<K extends ShapeType>(type: K): ShapeMap[K];
export function createShape(type: string): Shape;
export function createShape(type: string): Shape {
  const Ctor = (shapes as Record<string, new () => Shape>)[type];
  if (!Ctor) throw new Error(`Unknown shape type: ${type}`);
  return new Ctor();
}
