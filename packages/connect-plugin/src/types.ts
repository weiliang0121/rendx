import type { Graphics, Node } from '@weiliang0121/rendx-engine';
import type { Point } from '@weiliang0121/rendx-core';

// ── 连接快照 ──────────────────────────────────────────

/**
 * 未指定 edgeType 时维护的普通连线记录。
 * connect 插件自身创建的 line Node 及其两端 Graphics 引用。
 */
export interface ConnectionRecord {
  /** 连接唯一 ID */
  id: string;
  /** 连接线节点 */
  line: Node;
  /** 起点 Graphics */
  source: Graphics;
  /** 终点 Graphics */
  target: Graphics;
}

// ── 事件 ──────────────────────────────────────────────

/** connect:start 事件负载 */
export interface ConnectStartEvent {
  /** 起点 Graphics */
  source: Graphics;
  /** 指针按下位置（场景坐标） */
  origin: Point;
}

/** connect:move 事件负载 */
export interface ConnectMoveEvent {
  /** 起点 Graphics */
  source: Graphics;
  /** 当前指针位置（场景坐标） */
  cursor: Point;
  /** 当前吸附到的目标（null 表示未吸附） */
  snapTarget: Graphics | null;
}

/** connect:complete 事件负载 */
export interface ConnectCompleteEvent {
  /** 起点 Graphics */
  source: Graphics;
  /** 终点 Graphics */
  target: Graphics;
}

/** connect:cancel 事件负载 */
export interface ConnectCancelEvent {
  /** 起点 Graphics */
  source: Graphics;
}

// ── 插件选项 ──────────────────────────────────────────

export interface ConnectPluginOptions {
  // ── 过滤 ──

  /**
   * 自定义验证：是否可以从 source 连接到 target。
   * 返回 false 阻止连接完成。
   */
  canConnect?: (source: Graphics, target: Graphics) => boolean;

  /**
   * 是否允许自环（source === target）。
   * @default false
   */
  allowSelfLoop?: boolean;

  // ── 连接点 ──

  /**
   * 自定义连接点坐标计算。
   * 接收 Graphics，返回画布像素坐标 [x, y]。
   * 默认取节点或分组直属叶子包围盒的中心，缺少范围时使用世界矩阵的平移量。
   */
  anchor?: (target: Graphics) => Point;

  // ── Graph 集成（软感知）──

  /**
   * graph-plugin 中注册的 edge 类型名。
   * 设置后连接完成时自动调用 `graph.add(edgeType, edgeData)`。
   * 未设置则自行创建 line，两种模式都通过 Graph 解析端点。
   *
   * `null` 与不写等价：内部解析成 `edgeType: string | null`（`options.edgeType ?? null`），
   * 所以传 `null` 能让「这里就是不要边类型」写成显式的一句。
   */
  edgeType?: string | null;

  /**
   * 自定义 edge 数据工厂。
   * 接收两个端点 Graphics，返回传给 `graph.add` 的完整 data。
   * 未提供时使用默认工厂（自动溯源 element ID）。
   */
  edgeFactory?: (source: Graphics, target: Graphics) => Record<string, unknown>;

  // ── 普通连线配置 ──

  /**
   * 未指定 edgeType 时的普通连线样式。
   */
  lineStyle?: {
    stroke?: string;
    strokeWidth?: number;
  };

  // ── 预览线样式 ──

  /** 预览线描边颜色 @default '#1890ff' */
  previewStroke?: string;
  /** 预览线描边宽度 @default 2 */
  previewStrokeWidth?: number;
  /** 预览线虚线模式 @default [6, 4] */
  previewDash?: number[];

  /**
   * 自定义预览路径生成器。
   * 接收起点和终点的画布像素坐标，返回 SVG path data 字符串。
   * 未设置则使用直线 (`M x1 y1 L x2 y2`)。
   * @example
   * ```typescript
   * previewPath: ([sx, sy], [tx, ty]) => {
   *   const mx = (sx + tx) / 2;
   *   return `M ${sx} ${sy} C ${mx} ${sy}, ${mx} ${ty}, ${tx} ${ty}`;
   * }
   * ```
   */
  previewPath?: (source: Point, target: Point) => string;

  // ── 吸附 ──

  /**
   * 吸附半径（像素），鼠标接近可连接目标多少像素时高亮。
   * @default 20
   */
  snapRadius?: number;

  // ── 光标 ──

  /** 连接交互中的光标样式 @default 'crosshair' */
  cursor?: string;
}
