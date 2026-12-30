import { BaseTransform } from '../base';

interface ArcTransformValues {
  startAngle: number;
  endAngle: number;
}

export class ArcTransform extends BaseTransform {
  V: ArcTransformValues;
  attrs: Partial<Record<keyof ArcTransformValues, [number, number]>> = {};
  values: Partial<ArcTransformValues> = {};

  private readonly _commit?: (values: Partial<ArcTransformValues>) => void;

  constructor(values: ArcTransformValues, commit?: (values: Partial<ArcTransformValues>) => void) {
    super();
    this._commit = commit;
    this.V = values;
  }

  startAngle(a: number) {
    this.start();
    this.attrs.startAngle = [this.V.startAngle, a];
    return this;
  }

  endAngle(a: number) {
    this.start();
    this.attrs.endAngle = [this.V.endAngle, a];
    return this;
  }

  protected apply(t: number) {
    const { startAngle, endAngle } = this.attrs;
    if (startAngle) this.values.startAngle = startAngle[0] + (startAngle[1] - startAngle[0]) * t;
    if (endAngle) this.values.endAngle = endAngle[0] + (endAngle[1] - endAngle[0]) * t;
    if (this._commit) this._commit(this.values);
    else Object.assign(this.V, this.values);
  }

  protected onEnd() {
    this.attrs = {};
    this.values = {};
  }
}
