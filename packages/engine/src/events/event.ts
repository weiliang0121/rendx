import type { Graphics } from '../core';

export class SimulatedEvent {
  type: string;
  target: Graphics;
  currentTarget: Graphics;
  nativeEvent: Event;
  eventPhase: number = 0;
  bubbles: boolean = true;
  timestamp = Date.now();
  offsetX: number = 0;
  offsetY: number = 0;
  worldX: number = 0;
  worldY: number = 0;

  /** 对应原生事件时为 true，从指针移动派生的悬停事件为 false。 */
  truth: boolean = true;

  #path: Graphics[] | null = null;

  /**
   * 传播是否已被叫停。派发时每个节点拿到的是一份副本（`currentTarget` 各不相同），
   * 所以这个状态必须是副本之间**共享**的对象——写在副本自己的字段上，
   * 监听器里的 `stopPropagation()` 停掉的只是它手里那一份，父级照样收到事件。
   */
  #flow = { stopped: false };

  constructor(type: string, target: Graphics, nativeEvent: Event) {
    this.type = type;
    this.target = target;
    this.currentTarget = target;
    this.nativeEvent = nativeEvent;
  }

  get captureType() {
    return `capture-${this.type}`;
  }

  /** 传播是否已被某个监听器叫停 */
  get propagationStopped() {
    return this.#flow.stopped;
  }

  /**
   * 停止传播：当前节点上的其余监听器照常执行，之后的节点（捕获、目标、冒泡三段里
   * 排在后面的）不再收到。与「这类事件本来就不冒泡」（`bubbles = false`）是两回事。
   */
  stopPropagation() {
    this.#flow.stopped = true;
  }

  /** 返回从 target 到 root 的路径（缓存） */
  composedPath(): Graphics[] {
    if (!this.#path) this.#path = this.target.path().reverse();
    return this.#path;
  }

  copy() {
    const event = new SimulatedEvent(this.type, this.target, this.nativeEvent);
    event.currentTarget = this.currentTarget;
    event.eventPhase = this.eventPhase;
    event.bubbles = this.bubbles;
    event.truth = this.truth;
    event.timestamp = this.timestamp;
    event.offsetX = this.offsetX;
    event.offsetY = this.offsetY;
    event.worldX = this.worldX;
    event.worldY = this.worldY;
    event.#path = this.#path;
    event.#flow = this.#flow;
    return event;
  }
}
