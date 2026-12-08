export interface MiniChartSize {
  readonly width: number;
  readonly height: number;
}

interface AccessibleSpec {
  /** Accessible name. Omit for a decorative graphic next to equivalent text. */
  readonly label?: string;
}

interface BarOptions extends AccessibleSpec {
  readonly track?: string;
  readonly radius?: number;
}

export interface ProgressSpec extends BarOptions {
  readonly type: 'progress';
  readonly value: number;
  /** Positive maximum, defaults to 1. The painted value is clamped to [0, max]. */
  readonly max?: number;
  readonly fill?: string;
}

export interface BarSegment {
  readonly value: number;
  readonly fill?: string;
}

export interface SegmentsSpec extends BarOptions {
  readonly type: 'segments';
  /** Nonnegative weights. Positive segments share the available width in proportion to their value. */
  readonly segments: readonly BarSegment[];
  /** Gap between segments in pixels. */
  readonly gap?: number;
}

export interface BoxSummary {
  readonly min: number;
  readonly q1: number;
  readonly q2: number;
  readonly q3: number;
  readonly max: number;
  readonly outliers?: readonly number[];
}

export interface BoxSpec extends AccessibleSpec {
  readonly type: 'box';
  readonly summary: BoxSummary;
  /** Optional common horizontal domain for comparing rows. */
  readonly domain?: readonly [number, number];
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
}

export interface QrSpec extends AccessibleSpec {
  readonly type: 'qr';
  /** Square module matrix supplied by a QR encoder. */
  readonly modules: readonly (readonly (boolean | 0 | 1)[])[];
  /** The quiet zone on each side, in modules. Defaults to 4. */
  readonly quietZone?: number;
  readonly fill?: string;
  readonly background?: string;
}

interface SeriesSpec extends AccessibleSpec {
  /** Equally spaced samples. Missing or non-finite values leave a gap. */
  readonly values: readonly (number | null | undefined)[];
  /** Optional shared vertical domain. Samples outside it are clamped. */
  readonly domain?: readonly [number, number];
}

interface TrendSpec extends SeriesSpec {
  readonly stroke?: string;
  /** Stroke width in pixels. Defaults to 1.5. Set to 0 to hide the stroke. */
  readonly strokeWidth?: number;
}

export interface LineSpec extends TrendSpec {
  readonly type: 'line';
}

export interface AreaSpec extends TrendSpec {
  readonly type: 'area';
  /** Baseline value, defaults to 0. */
  readonly baseline?: number;
  readonly fill?: string;
  /** Fill opacity between 0 and 1, defaults to 0.22. */
  readonly fillOpacity?: number;
}

export interface BarSpec extends SeriesSpec {
  readonly type: 'bar';
  /** Baseline value, defaults to 0. */
  readonly baseline?: number;
  /** Gap between adjacent bars in pixels. Defaults to 2. */
  readonly gap?: number;
  readonly fill?: string;
  /** Fill for samples below the baseline. Defaults to fill. */
  readonly negativeFill?: string;
}

export type MiniChartSpec = ProgressSpec | SegmentsSpec | BoxSpec | QrSpec | LineSpec | AreaSpec | BarSpec;

export interface MiniChart {
  readonly el: SVGSVGElement;
  update(spec: MiniChartSpec): void;
  resize(size: MiniChartSize): void;
  dispose(): void;
}
