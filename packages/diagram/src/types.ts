import type { Group } from '@weiliang0121/rendx-engine';
import type { DiagramTheme, ResolvedDiagramTheme } from './theme';

export type DiagramKind = 'architecture' | 'flowchart' | 'sequence';

export interface ArchitectureNode {
  detail?: string;
  tone?: 'neutral' | 'primary' | 'secondary';
}

export interface ArchitectureOptions {
  /** Node IDs in reading order. Links joining consecutive IDs receive the primary color. */
  mainPath?: readonly string[];
  nodes?: Readonly<Record<string, ArchitectureNode>>;
}

export interface DiagramOptions {
  kind?: DiagramKind;
  theme?: DiagramTheme;
  architecture?: ArchitectureOptions;
}

export interface Diagram {
  kind: DiagramKind;
  scene: Group;
  width: number;
  height: number;
  title: string;
  description: string;
  warnings: readonly string[];
}

export interface DiagramContext {
  theme: ResolvedDiagramTheme;
  warnings: string[];
}
