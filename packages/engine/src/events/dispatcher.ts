import { SimulatedEvent } from './event';
import { isSecondaryTouch } from './pointer';

import type { Graphics } from '../core';

const POINTERENTER = ['capture-pointerenter', 'pointerenter'];
const POINTERLEAVE = ['capture-pointerleave', 'pointerleave'];
const POINTEROVER = ['capture-pointerover', 'pointerover'];
const POINTEROUT = ['capture-pointerout', 'pointerout'];

// 派生事件沿用这次移动的坐标，传播状态和目标路径各自独立。
function hoverEvent(move: SimulatedEvent, type: string, target: Graphics, bubbles: boolean) {
  const event = new SimulatedEvent(type, target, move.nativeEvent);
  event.truth = false;
  event.bubbles = bubbles;
  event.timestamp = move.timestamp;
  event.offsetX = move.offsetX;
  event.offsetY = move.offsetY;
  event.worldX = move.worldX;
  event.worldY = move.worldY;
  return event;
}

export class EventDispatcher {
  last: SimulatedEvent | null = null;
  #generation = 0;
  eventMap: Record<string, (event: SimulatedEvent) => void> = {};

  constructor() {
    this.eventMap = Object.fromEntries([
      ['click', this.normal],
      ['pointerenter', this.onPointerEnter],
      ['pointerleave', this.onPointerLeave],
      ['pointerover', this.onPointerOver],
      ['pointerout', this.onPointerOut],
      ['pointerdown', this.normal],
      ['pointermove', this.normal],
      ['pointerup', this.normal],
      ['pointercancel', this.normal],
    ]);
  }

  exec(event: SimulatedEvent, node: Graphics) {
    if (node === event.target && event.eventPhase !== 2) return;
    const evt = event.copy();
    evt.currentTarget = node;
    const handler = this.eventMap[evt.type];
    if (handler) handler.bind(this)(evt);
    else this.normal(evt);
  }

  capture(event: SimulatedEvent) {
    event.eventPhase = 1;
    const path = event.composedPath();
    for (let i = path.length - 1; i >= 0 && !event.propagationStopped; i--) this.exec(event, path[i]);
  }

  target(event: SimulatedEvent) {
    event.eventPhase = 2;
    if (event.propagationStopped) return;
    this.exec(event, event.target);
  }

  bubble(event: SimulatedEvent) {
    event.eventPhase = 3;
    if (!event.bubbles) return;
    const path = event.composedPath();
    for (let i = 0; i < path.length && !event.propagationStopped; i++) this.exec(event, path[i]);
  }

  flow(event: SimulatedEvent) {
    this.capture(event);
    this.target(event);
    this.bubble(event);
  }

  process(event: SimulatedEvent) {
    // 次触点仍派发原生对应事件，但不改变主指针的悬停目标。
    if (isSecondaryTouch(event.nativeEvent)) return this.flow(event);
    const generation = this.#generation;
    this.simulateOut(event);
    this.simulateLeave(event);
    this.simulateOver(event);
    this.simulateEnter(event);
    this.flow(event);
    // 监听器可能正在清场或恢复快照，不把旧节点再写回去。
    if (generation !== this.#generation) return;
    const ended = event.type === 'pointercancel' || (event.type === 'pointerup' && (event.nativeEvent as PointerEvent)?.pointerType === 'touch');
    this.last = ended ? null : event;
  }

  simulateEnter(event: SimulatedEvent) {
    if (event.type !== 'pointermove') return;
    this.flow(hoverEvent(event, 'pointerenter', event.target, false));
  }

  simulateLeave(event: SimulatedEvent) {
    if (event.type !== 'pointermove') return;
    const { target: last } = this.last || {};
    const { target: hit } = event;
    if (last && !hit.equals(last)) {
      this.flow(hoverEvent(event, 'pointerleave', last, false));
    }
  }

  simulateOver(event: SimulatedEvent) {
    if (event.type !== 'pointermove') return;
    this.flow(hoverEvent(event, 'pointerover', event.target, true));
  }

  simulateOut(event: SimulatedEvent) {
    if (event.type !== 'pointermove') return;
    const { target: last } = this.last || {};
    const { target: hit } = event;
    if (last && !hit.equals(last)) {
      this.flow(hoverEvent(event, 'pointerout', last, true));
    }
  }

  normal(event: SimulatedEvent) {
    const { type, captureType, eventPhase, currentTarget } = event;
    const name = eventPhase === 1 ? captureType : type;
    if (currentTarget.hasEvent(name)) currentTarget.emit(name, event);
  }

  onPointerEnter(event: SimulatedEvent) {
    const [t0, t1] = POINTERENTER;
    const { eventPhase, currentTarget: cur } = event;
    const name = eventPhase === 1 ? t0 : t1;
    if (cur.hasEvent(name)) {
      const { target: last } = this.last || {};
      const { target: hit } = event;
      if ((!last || !hit.equals(last)) && hit.equals(cur)) {
        cur.emit(name, event);
      }
    }
  }

  onPointerLeave(event: SimulatedEvent) {
    const [t0, t1] = POINTERLEAVE;
    const { eventPhase, currentTarget: cur } = event;
    const name = eventPhase === 1 ? t0 : t1;
    if (cur.hasEvent(name)) {
      const { target: hit } = event;
      if (hit.equals(cur)) {
        cur.emit(name, event);
      }
    }
  }

  onPointerOver(event: SimulatedEvent) {
    const [t0, t1] = POINTEROVER;
    const { eventPhase, currentTarget: cur } = event;
    const name = eventPhase === 1 ? t0 : t1;
    if (cur.hasEvent(name)) {
      const { target: last } = this.last || {};
      const { target: hit } = event;
      if ((!last || !last.equals(hit)) && hit.source(cur)) {
        cur.emit(name, event);
      }
    }
  }

  onPointerOut(event: SimulatedEvent) {
    const [t0, t1] = POINTEROUT;
    const { eventPhase, currentTarget: cur } = event;
    const name = eventPhase === 1 ? t0 : t1;
    if (cur.hasEvent(name)) {
      const { target: hit } = event;
      if (hit.source(cur)) {
        cur.emit(name, event);
      }
    }
  }

  clear() {
    this.#generation++;
    this.last = null;
  }

  dispose() {
    this.clear();
    this.eventMap = {};
  }
}
