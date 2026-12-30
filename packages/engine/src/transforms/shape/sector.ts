import { BaseTransform } from '../base';

interface SectorTransformValues {
  startAngle: number;
  endAngle: number;
  innerRadius: number;
  outerRadius: number;
}

export class SectorTransform extends BaseTransform {
  V: SectorTransformValues;
  attrs: Partial<Record<keyof SectorTransformValues, [number, number]>> = {};
  values: Partial<SectorTransformValues> = {};

  private readonly _commit?: (values: Partial<SectorTransformValues>) => void;

  constructor(values: SectorTransformValues, commit?: (values: Partial<SectorTransformValues>) => void) {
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

  innerRadius(r: number) {
    this.start();
    this.attrs.innerRadius = [this.V.innerRadius, r];
    return this;
  }

  outerRadius(r: number) {
    this.start();
    this.attrs.outerRadius = [this.V.outerRadius, r];
    return this;
  }

  protected apply(t: number) {
    const { startAngle, endAngle, innerRadius, outerRadius } = this.attrs;
    if (startAngle) this.values.startAngle = startAngle[0] + (startAngle[1] - startAngle[0]) * t;
    if (endAngle) this.values.endAngle = endAngle[0] + (endAngle[1] - endAngle[0]) * t;
    if (innerRadius) this.values.innerRadius = innerRadius[0] + (innerRadius[1] - innerRadius[0]) * t;
    if (outerRadius) this.values.outerRadius = outerRadius[0] + (outerRadius[1] - outerRadius[0]) * t;
    if (this._commit) this._commit(this.values);
    else Object.assign(this.V, this.values);
  }

  protected onEnd() {
    this.attrs = {};
    this.values = {};
  }
}
