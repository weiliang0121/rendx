import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// 仅匹配签名两端都一致且本次新增的迁移说明。Changesets 消费说明后记录自动失效。
const MIGRATIONS = [
  {
    changeset: 'animation-text-and-touch',
    package: '@weiliang0121/rendx-engine',
    member: 'TextShape.options',
    before: 'options(..._args: any[]): void;',
    after: 'options(options?: TextLayoutOptions): void;',
  },
  {
    changeset: 'scene-snapshot-lifecycle',
    package: '@weiliang0121/rendx-engine',
    member: 'Scene.position',
    before: 'position(point: Point): Point;',
    after: 'position(point: Point): Point | null;',
  },
  {
    changeset: 'chart-harness',
    package: '@weiliang0121/rendx-chart-plugin',
    member: 'ChartPlugin.name',
    before: 'name: string;',
    after: 'readonly name: string;',
  },
  {
    changeset: 'chart-harness',
    package: '@weiliang0121/rendx-chart-plugin',
    member: 'ChartPlugin.layers',
    before: 'layers: ({ name: "chart:grid"; zIndex: number; } | { name: "chart:marks"; zIndex: number; } | { name: "chart:labels"; zIndex: number; } | { name: "chart:guides"; zIndex: number; } | { name: "chart:overlay"; zIndex: number; })[];',
    after: 'readonly layers: { name: string; zIndex: number; }[];',
  },
];

export function migrationFor(change, base, current) {
  const migration = MIGRATIONS.find((entry) => ['package', 'member', 'before', 'after'].every((key) => entry[key] === change[key]));
  if (!migration) return;
  const path = `.changeset/${migration.changeset}.md`;
  if (existsSync(join(base, path)) || !existsSync(join(current, path))) return;
  const text = readFileSync(join(current, path), 'utf8');
  const parts = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!parts || !parts[2].includes(change.member)) return;
  const versions = parts[1].split(/\r?\n/);
  if (['minor', 'major'].some((level) => versions.includes(`'${change.package}': ${level}`))) return path;
}
