import { easeMap } from '@weiliang0121/rendx-ease';

export type TransformStatus = 'start' | 'init' | 'waiting' | 'running' | 'last' | 'clear' | 'end';

/** 整棵场景树共享一次 tick 的调度结果。等待中的动画需要后续帧，但不必重绘。 */
export interface AnimationFrameState {
  pending: boolean;
  /** App 提供的收尾队列。独立推进单个变换时仍同步通知。 */
  completions?: (() => void)[];
}

/** 动画共用一条以 interpolate(time) 为时钟的时间线。 */
export abstract class BaseTransform {
  status: TransformStatus = 'start';
  protected _duration = 0;
  protected _delay = 0;
  protected _easing = 'linear';
  protected _repeat = false;
  protected _time = -1;
  protected _hold = 0;
  private _elapsed = 0;
  private _paused = false;
  #complete?: () => void;

  /** 是否需要继续推进。暂停时保留原来的 status，但不请求帧。 */
  get active() {
    return this.status !== 'end' && !this._paused;
  }

  get paused() {
    return this._paused;
  }

  duration(time: number) {
    this._duration = time;
    return this;
  }

  delay(time: number) {
    this._delay = time;
    return this;
  }

  easing(easing: string) {
    this._easing = easing;
    return this;
  }

  repeat(repeat: boolean) {
    this._repeat = repeat;
    return this;
  }

  /** 注册本段的一次性完成回调。取消或中途换目标时丢弃。 */
  onComplete(callback?: () => void) {
    this.#complete = callback;
    return this;
  }

  /** 冻结在最近一次推进的位置，包括尚未走完的延迟。 */
  pause() {
    if (this.active) this._paused = true;
    return this;
  }

  /** 下一次推进从冻结的位置重新计时。 */
  resume() {
    if (this._paused) {
      this._paused = false;
      this._time = -1;
    }
    return this;
  }

  /** 保留目前的画面，终止本段及其循环，不触发完成回调。 */
  cancel() {
    if (this.status !== 'end') this.#end(false);
    return this;
  }

  /** 跳过延迟和循环，同步提交终值并完成本段。 */
  finish() {
    if (this.status === 'end') return this;
    if (this.status !== 'last' && this.status !== 'clear') this.last();
    this.#end(true);
    return this;
  }

  #end(completed: boolean, frame?: AnimationFrameState) {
    const callback = this.#complete;
    this.#complete = undefined;
    this._paused = false;
    this.status = 'end';
    this.onEnd();
    // 回调可以在同一实例上配置下一段，之后不能再清理状态。
    if (!completed || !callback) return;
    if (!frame?.completions) return callback();
    // 遍历结束后再执行用户回调，避免摘掉当前节点时跳过它后面的兄弟节点。
    frame.completions.push(() => {
      callback();
      if (this.active) frame.pending = true;
    });
  }

  /** 首帧前允许连续设置多个通道，已推进时换目标则从当前值开始新段。 */
  protected start() {
    if (this.status !== 'start') this.cancel();
    this.#resetClock();
  }

  #resetClock() {
    this.status = 'start';
    this._time = -1;
    this._elapsed = 0;
  }

  protected abstract apply(t: number): void;

  protected wait() {
    this.status = 'waiting';
  }

  protected last() {
    this.status = 'last';
    this.apply(1);
  }

  /** 完成或取消时清理本段的插值通道。 */
  protected onEnd() {}

  interpolate(time: number, frame?: AnimationFrameState) {
    if (!this.active) return;

    if (this.status === 'last' || this.status === 'clear') {
      if (!this._repeat) {
        this.#end(true, frame);
        return;
      }
      this.#resetClock();
    }

    if (this._time === -1) this._time = this.status === 'start' ? time : time - this._elapsed;
    this._elapsed = time - this._time;
    const progress = this._elapsed - this._delay;
    if (progress < 0) return this.wait();
    if (progress > this._duration + this._hold) return this.last();

    this.status = 'running';
    const ease = easeMap[this._easing] ?? easeMap['linear'];
    const raw = this._duration > 0 ? progress / this._duration : 1;
    this.apply(ease(Math.min(1, raw)));
  }
}
