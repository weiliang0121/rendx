export interface DiagramColors {
  background: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
  line: string;
  lifeline: string;
  group: string;
  primary: string;
  primaryFill: string;
  primaryBorder: string;
  secondary: string;
  secondaryFill: string;
  secondaryBorder: string;
  decision: string;
  decisionFill: string;
  decisionBorder: string;
}

export type DiagramThemeName = 'dark' | 'light';

export interface DiagramThemeOptions {
  preset?: DiagramThemeName;
  colors?: Partial<DiagramColors>;
  fontFamily?: string;
  fontSize?: number;
  detailSize?: number;
  padding?: number;
  nodePadding?: number;
  nodeGap?: number;
  rankGap?: number;
  radius?: number;
  strokeWidth?: number;
  maxLabelWidth?: number;
}

export type DiagramTheme = DiagramThemeName | DiagramThemeOptions;

const palettes: Record<DiagramThemeName, DiagramColors> = {
  dark: {
    background: '#151b22',
    surface: '#1a232d',
    border: '#3b4b5b',
    text: '#eaf0f3',
    muted: '#a7b3bf',
    line: '#aebdce',
    lifeline: '#526471',
    group: '#121a21',
    primary: '#7ccabc',
    primaryFill: '#172a2c',
    primaryBorder: '#437470',
    secondary: '#beaee0',
    secondaryFill: '#242433',
    secondaryBorder: '#5b5272',
    decision: '#e0ba7d',
    decisionFill: '#2d2922',
    decisionBorder: '#756043',
  },
  light: {
    background: '#ffffff',
    surface: '#f1f5f8',
    border: '#a8bac8',
    text: '#1c2b34',
    muted: '#546573',
    line: '#526878',
    lifeline: '#8c9da9',
    group: '#f7f9fa',
    primary: '#1a7770',
    primaryFill: '#edf7f4',
    primaryBorder: '#85b8ad',
    secondary: '#6e5589',
    secondaryFill: '#f4f0f9',
    secondaryBorder: '#bfb1d3',
    decision: '#815a22',
    decisionFill: '#faf4e9',
    decisionBorder: '#c5a879',
  },
};

const defaults = {
  fontFamily: '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif',
  fontSize: 16,
  detailSize: 13,
  padding: 28,
  nodePadding: 16,
  nodeGap: 36,
  rankGap: 55,
  radius: 9,
  strokeWidth: 1.6,
  maxLabelWidth: 220,
};

export interface ResolvedDiagramTheme extends Required<Omit<DiagramThemeOptions, 'preset' | 'colors'>> {
  colors: DiagramColors;
}

export function resolveDiagramTheme(theme: DiagramTheme = 'dark'): ResolvedDiagramTheme {
  const { preset = 'dark', colors, fontFamily = defaults.fontFamily, ...size } = typeof theme === 'string' ? { preset: theme } : theme;
  if (preset !== 'dark' && preset !== 'light') throw new RangeError(`Unknown diagram theme: ${preset}`);
  const resolved = { ...defaults, fontFamily, colors: { ...palettes[preset] } };
  for (const key of Object.keys(resolved.colors) as Array<keyof DiagramColors>) {
    const color = colors?.[key];
    if (color !== undefined) resolved.colors[key] = color;
  }
  for (const key of Object.keys(size) as Array<keyof typeof size>) {
    const value = size[key];
    if (value === undefined) continue;
    const min = key === 'fontSize' || key === 'detailSize' || key === 'maxLabelWidth' || key === 'strokeWidth' ? Number.EPSILON : 0;
    if (!Number.isFinite(value) || value < min) throw new RangeError(`Invalid diagram theme ${key}: ${value}`);
    resolved[key] = value;
  }
  return resolved;
}
