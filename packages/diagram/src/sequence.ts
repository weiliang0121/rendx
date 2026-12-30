import { CORE_DEFAULTS, resolveConfig } from '@mermaid-js/core/config';
import { pxProfile } from '@mermaid-js/core/layout';
import { labelSource, layoutLabel } from '@mermaid-js/core/text';
import { createTheme, DEFAULT_THEME, loadedTheme } from '@mermaid-js/core/theme';
import { layoutSequence, sequence } from '@mermaid-js/diagram-sequence';

import { Drawing } from './drawing';

import type { ArrowKind, SequenceLayout, SequenceModel } from '@mermaid-js/diagram-sequence';
import type { Head, Point } from './drawing';
import type { DiagramContext } from './types';

type PlacedLabel = NonNullable<SequenceLayout['title']>;
const NUMBER_RADIUS = 10;

function center({ x, y, width, height }: PlacedLabel): Point {
  return { x: x + width / 2, y: y + height / 2 };
}

function heads(arrow: ArrowKind): [end?: Head, start?: Head] {
  if (arrow.startsWith('bidirectional')) return ['arrow', 'arrow'];
  if (arrow.endsWith('_cross')) return ['cross'];
  if (arrow.endsWith('_open')) return [];
  if (arrow.endsWith('_point')) return ['open'];
  const half = arrow.replace(/_dotted$/, '');
  const top = half.endsWith('_top') || half.includes('_top_reverse');
  if (half.includes('_reverse')) return [undefined, half.startsWith('stick') ? (top ? 'stickBottom' : 'stickTop') : top ? 'solidBottom' : 'solidTop'];
  if (half.endsWith('_top') || half.endsWith('_bottom')) return [half.startsWith('stick') ? (top ? 'stickTop' : 'stickBottom') : top ? 'solidTop' : 'solidBottom'];
  return ['arrow'];
}

export function drawSequence(model: SequenceModel, context: DiagramContext) {
  const { theme, warnings } = context;
  const { colors: c, fontSize, detailSize, fontFamily, padding, nodePadding } = theme;
  const draw = new Drawing(theme);
  const columnWidth = Math.max(115, theme.maxLabelWidth * 0.62);
  const wrapPadding = Math.max(12, nodePadding);
  const verticalPadding = Math.max(6, nodePadding / 2);
  const actorFont = { family: fontFamily, size: fontSize, weight: 650 };
  const labelWidth = Math.max(1, columnWidth - 2 * wrapPadding);
  const tallestLabel = Math.max(
    0,
    ...model.participants.map((participant) => {
      const source = labelSource(participant.label);
      return layoutLabel(source.text, actorFont, participant.wrap === false ? Infinity : labelWidth, draw.measure, source).height;
    }),
  );
  // Every participant is drawn as a card, so the layout reserves space for labels in place of glyphs.
  const participants = model.participants.map((participant) => ({ ...participant, kind: 'participant' as const }));
  const layout = layoutSequence(
    { ...model, participants },
    {
      config: resolveConfig(CORE_DEFAULTS, {
        sequence: {
          wrap: true,
          wrapPadding,
          actorMargin: theme.nodeGap,
          width: columnWidth,
          height: Math.max(32, tallestLabel + 2 * verticalPadding),
          diagramMarginX: padding,
          diagramMarginY: padding / 2,
          boxMargin: Math.max(10, theme.nodePadding / 1.5),
          rightAngles: true,
          mirrorActors: false,
          actorFontSize: fontSize,
          actorFontWeight: 650,
          messageFontSize: detailSize,
          messageFontWeight: 500,
          noteFontSize: detailSize,
          noteFontWeight: 500,
        },
      }),
      measurer: draw.measure,
      units: pxProfile,
      theme: createTheme(loadedTheme(DEFAULT_THEME)!, {
        diagram: sequence.theme,
        themeVariables: { fontFamily, fontSize: detailSize, actorGlyphBand: 0 },
      }),
      warn: (warning) => warnings.push(warning.message),
    },
  );

  for (const box of layout.boxes) draw.rect(box, c.group, c.border, theme.radius + 3);
  for (const rect of layout.rects) draw.rect(rect, c.group, 'none');
  for (const fragment of layout.fragments) draw.rect(fragment, c.group, c.border, theme.radius);

  for (const box of layout.boxes) {
    if (box.label) draw.label(box.label.text, center(box.label), c.muted, detailSize, 500);
  }

  for (const {
    lifeline: { x, y1, y2 },
  } of layout.participants)
    draw.line({ x, y: y1 }, { x, y: y2 }, c.lifeline, '4,6', 1);

  for (const frame of layout.fragments) {
    const { x, y, width, tab, title, sections } = frame;
    draw.rect({ x, y, width: tab.width, height: tab.height }, c.secondaryFill, c.secondaryBorder, Math.min(5, theme.radius));
    draw.label(tab.text, center(tab), c.secondary, detailSize, 500);
    if (title) draw.label(title.text, center(title), c.muted, detailSize, 500);
    for (const part of sections) {
      draw.line({ x, y: part.y }, { x: x + width, y: part.y }, c.border, '4,4', 1);
      if (part.label) draw.label(part.label.text, center(part.label), c.muted, detailSize, 500);
    }
  }

  for (const range of layout.activations) draw.rect(range, c.primaryFill, c.primaryBorder, 3);

  // Column widths still give message labels room. The cards only need space for their own titles.
  const lanes = new Map(layout.participants.map((lane) => [lane.id, { ...lane, cardWidth: Math.max(44, lane.label.width + 2 * nodePadding) }]));
  const creations = new Map(participants.filter((participant) => participant.createdBy !== undefined).map((participant) => [participant.createdBy, participant.id]));
  let right = layout.bounds.x + layout.bounds.width;
  for (const message of layout.messages) {
    const { startX, stopX, y, arrow, self, label } = message;
    const dashed = arrow.includes('dotted');
    const color = dashed ? c.line : c.primary;
    const [end, start] = heads(arrow);
    const created = creations.get(message.ast) === message.to ? lanes.get(message.to) : undefined;
    const endX = created ? stopX + (Math.sign(created.lifeline.x - startX) * (created.width - created.cardWidth)) / 2 : stopX;
    // Only the outgoing leg of a self message shares the number's baseline.
    let sourceX = startX;
    if (message.number && start) {
      const direction = Math.sign((self?.right ?? endX) - startX);
      const clearance = NUMBER_RADIUS + (1 + theme.strokeWidth) / 2;
      sourceX += direction * Math.max(0, clearance - direction * (startX - message.number.x));
    }
    const points = self
      ? [
          { x: sourceX, y },
          { x: self.right, y },
          { x: self.right, y: self.bottom },
          { x: startX, y: self.bottom },
        ]
      : [
          { x: sourceX, y },
          { x: endX, y },
        ];
    draw.connector(points, color, end, start, dashed ? '5,5' : undefined);
    if (label) {
      const x = self ? Math.max(startX + 6, (startX + self.right - label.width) / 2) : label.x;
      const box = { ...label, x };
      right = Math.max(right, x + label.width + padding);
      if (label.width > 0) draw.rect({ x: x - 3, y: label.y, width: label.width + 6, height: label.height }, c.group, 'none', 2);
      draw.label(label.text, center(box), color, detailSize, 500);
    }
    if (message.number) {
      const { x, value } = message.number;
      const size = String(value).length > 2 ? 9 : 11;
      draw.circle({ x, y }, NUMBER_RADIUS, c.primaryFill, c.primaryBorder);
      draw.text(String(value), { x, y: y + size * 0.35 }, c.text, size, 650);
    }
    if (message.central) {
      for (const id of new Set(message.central === 'both' ? [message.from, message.to] : [message.central === 'from' ? message.from : message.to])) {
        const lane = lanes.get(id);
        if (lane) draw.circle({ x: lane.lifeline.x, y }, 3, c.background, color);
      }
    }
  }

  for (const note of layout.notes) {
    draw.rect(note, c.decisionFill, c.decisionBorder);
    draw.label(note.label.text, center(note.label), c.text, detailSize, 500);
  }

  for (const lane of lanes.values()) {
    const {
      top,
      height,
      label,
      destroyed,
      cardWidth: width,
      lifeline: { x },
    } = lane;
    draw.rect({ x: x - width / 2, y: top, width, height }, c.surface, c.border);
    draw.label(label, { x, y: top + height / 2 }, c.text, fontSize, 650);
    if (destroyed) {
      const end = { x: lane.lifeline.x, y: lane.lifeline.y2 };
      draw.line({ x: end.x - 5, y: end.y - 5 }, { x: end.x + 5, y: end.y + 5 }, c.secondary);
      draw.line({ x: end.x - 5, y: end.y + 5 }, { x: end.x + 5, y: end.y - 5 }, c.secondary);
    }
  }

  if (layout.title) draw.label(layout.title.text, center(layout.title), c.text, detailSize, 500);
  return draw.finish({ ...layout.bounds, width: right - layout.bounds.x });
}
