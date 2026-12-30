import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { migrationFor } from './migrations.mjs';

test('迁移仅对同一对签名及本次引入的对应 changeset 生效', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'rendx-migration-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const base = join(root, 'base');
  const current = join(root, 'current');
  for (const dir of [base, current]) mkdirSync(join(dir, '.changeset'), { recursive: true });
  const change = { package: '@weiliang0121/rendx-engine', member: 'Scene.position', before: 'position(point: Point): Point;', after: 'position(point: Point): Point | null;' };
  const path = '.changeset/scene-snapshot-lifecycle.md';
  const note = `---\n'${change.package}': minor\n---\n\nScene.position() 需判空。\n`;
  for (const invalid of [undefined, note.replace('minor', 'patch'), note.replace('Scene.position', 'Scene'), note.replace('engine', 'canvas')]) {
    if (invalid) writeFileSync(join(current, path), invalid);
    assert.equal(migrationFor(change, base, current), undefined);
  }
  writeFileSync(join(current, path), note);
  assert.equal(migrationFor(change, base, current), path);
  for (const key of ['package', 'member', 'before', 'after']) assert.equal(migrationFor({ ...change, [key]: 'different' }, base, current), undefined);
  writeFileSync(join(base, path), note);
  assert.equal(migrationFor(change, base, current), undefined);
});
