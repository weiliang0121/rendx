import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';

import { githubRelease } from './github-release.mjs';

const repository = 'weiliang0121/rendx';
const source = 'a'.repeat(40);
const other = 'b'.repeat(40);
const tag = 'release/pr-12';
const ref = 'refs/tags/' + tag;
const entry = { name: '@weiliang0121/rendx-core', version: '1.0.0', file: 'rendx-core-1.0.0.tgz', integrity: 'sha512-' + Buffer.alloc(64).toString('base64') };
const manifest = Buffer.from(JSON.stringify({ schemaVersion: 1, source, pullRequest: 12, packages: [entry] }) + '\n');
const notes = 'Release notes for PR #12.\n';
const draft = { id: 42, tag_name: tag, name: entry.name + '@' + entry.version, body: notes, draft: true, prerelease: false, assets: [] };
const ready = { ...draft, assets: [{ id: 43, name: 'release-manifest.json', state: 'uploaded' }] };
const published = { ...ready, draft: false };

// Each read advances its own sequence. A null snapshot means absent, and the last snapshot persists.
function fixture(t, { targets = [source], releases, asset = manifest }) {
  const directory = mkdtempSync(join(tmpdir(), 'rendx-announce-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(join(directory, 'release-manifest.json'), manifest);
  writeFileSync(join(directory, 'release-notes.md'), notes);
  const writes = [];
  const waits = [];
  const next = (snapshots) => (snapshots.length > 1 ? snapshots.shift() : snapshots[0]);

  function run(args, body) {
    if (args[0] === 'release') {
      writes.push('upload');
      const path = args[3];
      assert.deepEqual(args, ['release', 'upload', tag, path, '--repo', 'github.com/' + repository]);
      assert.equal(basename(path), 'release-manifest.json');
      assert.deepEqual(readFileSync(path), manifest);
      return;
    }
    assert.deepEqual(args.slice(0, 3), ['api', '--hostname', 'github.com']);
    if (body !== undefined) assert.deepEqual(args.slice(6), ['--header', 'Content-Type: application/json', '--input', '-']);
    const route = args[3];
    const endpoint = 'repos/' + repository + '/';
    assert.ok(route.startsWith(endpoint));
    switch (route.slice(endpoint.length)) {
      case 'git/matching-refs/tags/' + tag: {
        const target = next(targets);
        const refs = [{ ref: ref + '0', object: { type: 'commit', sha: other } }];
        if (target) refs.push({ ref, object: typeof target === 'string' ? { type: 'commit', sha: target } : target });
        return JSON.stringify(refs);
      }
      case 'git/tags/' + other:
        return JSON.stringify({ sha: other, object: { type: 'commit', sha: source } });
      case 'releases?per_page=100': {
        assert.deepEqual(args.slice(4), ['--paginate', '--slurp']);
        const release = next(releases);
        return JSON.stringify([[{ tag_name: tag + '0' }], release ? [release] : []]);
      }
      case 'releases/assets/43':
        assert.deepEqual(args.slice(4), ['--header', 'Accept: application/octet-stream']);
        return asset;
      case 'git/refs':
        writes.push('tag');
        assert.deepEqual(args.slice(4, 6), ['--method', 'POST']);
        assert.deepEqual(body, { ref, sha: source });
        return '{}';
      case 'releases':
        writes.push('draft');
        assert.deepEqual(args.slice(4, 6), ['--method', 'POST']);
        assert.deepEqual(body, { tag_name: tag, target_commitish: source, name: draft.name, body: notes, draft: true, prerelease: false, make_latest: 'legacy' });
        return JSON.stringify({ id: draft.id });
      case 'releases/42':
        writes.push('publish');
        assert.deepEqual(args.slice(4, 6), ['--method', 'PATCH']);
        assert.deepEqual(body, { draft: false, make_latest: 'legacy' });
        return '{}';
      default:
        assert.fail('Unexpected gh request: ' + args.join(' '));
    }
  }

  const announce = () => githubRelease(directory, repository, run, (ms) => waits.push(ms));
  return { announce, writes, waits };
}

test('a restored batch creates the tag and draft at the historical source and waits for the draft', async (t) => {
  const previous = process.env.GITHUB_SHA;
  process.env.GITHUB_SHA = other;
  t.after(() => {
    if (previous === undefined) delete process.env.GITHUB_SHA;
    else process.env.GITHUB_SHA = previous;
  });
  const gh = fixture(t, { targets: [null, source], releases: [null, null, null, draft, ready, published] });
  assert.deepEqual(await gh.announce(), { tag, published: true });
  assert.deepEqual(gh.writes, ['tag', 'draft', 'upload', 'publish']);
  assert.deepEqual(gh.waits, [1000, 2000]);
});

test('a matching annotated tag is reused and a published batch is only verified on rerun', async (t) => {
  const gh = fixture(t, { targets: [{ type: 'tag', sha: other }], releases: [null, draft, ready, published] });
  assert.deepEqual(await gh.announce(), { tag, published: true });
  assert.deepEqual(await gh.announce(), { tag, published: false });
  assert.deepEqual(gh.writes, ['draft', 'upload', 'publish']);
});

test('a delayed tag is read again without another POST', async (t) => {
  const gh = fixture(t, { targets: [null, null, source], releases: [null, draft, ready, published] });
  assert.deepEqual(await gh.announce(), { tag, published: true });
  assert.deepEqual(gh.writes, ['tag', 'draft', 'upload', 'publish']);
  assert.deepEqual(gh.waits, [1000]);
});

test('an uploaded manifest can appear on a later read of the same draft', async (t) => {
  const gh = fixture(t, { releases: [draft, draft, ready, published] });
  assert.deepEqual(await gh.announce(), { tag, published: true });
  assert.deepEqual(gh.writes, ['upload', 'publish']);
  assert.deepEqual(gh.waits, [1000]);
});

test('an upload that remains invisible stops before publication and a rerun reuses the uploaded manifest', async (t) => {
  const gh = fixture(t, { releases: [draft] });
  await assert.rejects(gh.announce(), /manifest upload could not be verified/);
  assert.deepEqual(gh.writes, ['upload']);
  assert.deepEqual(gh.waits, [1000, 2000, 4000, 8000]);

  const retry = fixture(t, { releases: [ready, ready, published] });
  assert.deepEqual(await retry.announce(), { tag, published: true });
  assert.deepEqual(retry.writes, ['publish']);
});

test('a stale draft after publication is read again without another PATCH', async (t) => {
  const gh = fixture(t, { releases: [ready, ready, ready, published] });
  assert.deepEqual(await gh.announce(), { tag, published: true });
  assert.deepEqual(gh.writes, ['publish']);
  assert.deepEqual(gh.waits, [1000]);
});

test('delayed visibility has a bounded wait and never repeats a write', async (t) => {
  for (const [options, error, writes] of [
    [{ targets: [null], releases: [null] }, /could not be verified/, ['tag']],
    [{ releases: [null] }, /not yet listed/, ['draft']],
    [{ releases: [ready] }, /still a draft/, ['publish']],
  ]) {
    const gh = fixture(t, options);
    await assert.rejects(gh.announce(), error);
    assert.deepEqual(gh.writes, writes);
    assert.deepEqual(gh.waits, [1000, 2000, 4000, 8000]);
  }
});

test('a missing or conflicting tag and a mismatched batch fail before any write', async (t) => {
  for (const [options, error] of [
    [{ targets: [other], releases: [null] }, /differs from the prepared source/],
    [{ targets: [null], releases: [published] }, /differs from the prepared source/],
    [{ releases: [{ ...draft, name: entry.name + '@1.0.1' }] }, /title differs/],
    [{ releases: [{ ...ready, body: 'Other release' }] }, /notes differ/],
    [{ releases: [published], asset: Buffer.from(manifest.toString().replace('1.0.0', '1.0.1')) }, /manifest differs/],
    [{ releases: [{ ...published, assets: [] }] }, /missing its manifest/],
  ]) {
    const gh = fixture(t, options);
    await assert.rejects(gh.announce(), error);
    assert.deepEqual(gh.writes, []);
    assert.deepEqual(gh.waits, []);
  }
});

test('drift after a write fails immediately even if a later read would match', async (t) => {
  for (const [options, error, writes] of [
    [{ targets: [null, other, source], releases: [null] }, /could not be verified/, ['tag']],
    [{ releases: [null, { ...draft, id: 99 }, draft] }, /changed after draft creation/, ['draft']],
    [{ targets: [source, other, source], releases: [draft, ready] }, /changed during verification/, ['upload']],
    [{ releases: [draft, { ...draft, body: 'Edited' }, ready] }, /notes differ/, ['upload']],
    [{ releases: [draft, { ...published, assets: [] }, ready] }, /missing its manifest/, ['upload']],
    [{ releases: [ready, draft, ready] }, /manifest disappeared/, []],
    [{ releases: [ready, ready, { ...ready, id: 99 }, published] }, /changed during publication/, ['publish']],
  ]) {
    const gh = fixture(t, options);
    await assert.rejects(gh.announce(), error);
    assert.deepEqual(gh.writes, writes);
    assert.deepEqual(gh.waits, []);
  }
});
