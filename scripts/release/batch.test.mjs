import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { checkLatest, isPublished, publishBatch } from './batch.mjs';
import { archiveName, capture } from './packages.mjs';
import { resolveSource } from './source.mjs';

const repository = 'weiliang0121/rendx';
const source = 'a'.repeat(40);
const parent = 'b'.repeat(40);

test('prepare accepts only the repository version PR at the triggering squash merge', () => {
  const version = { number: 12, state: 'closed', merged: true, merged_at: '2026-12-10', merge_commit_sha: source, base: { ref: 'main', repo: { full_name: repository } }, head: { ref: 'changeset-release/main', repo: { full_name: repository } } };
  const git = (command) => (command === 'rev-parse' ? source : parent);
  const api = (route) => (route.includes('/commits/') ? [version] : version);
  const env = { GITHUB_REPOSITORY: repository, GITHUB_SHA: source, GITHUB_EVENT_NAME: 'push' };
  assert.deepEqual(resolveSource(env, api, git), { eligible: true, pr: 12, source, base: parent, artifact: 'release-pr-12-' + source });
  assert.deepEqual(
    resolveSource(env, () => [], git),
    { eligible: false },
  );
  assert.throws(() => resolveSource({ ...env, VERSION_PR: '12' }, () => ({ ...version, merge_commit_sha: parent }), git), /release SHA/);
  assert.throws(() => resolveSource(env, api, (command) => (command === 'rev-parse' ? source : parent + ' ' + source)), /squash merge/);
});

test('restore selects the original version PR commit and requires its successful preparation', () => {
  const dispatch = 'c'.repeat(40);
  const env = { GITHUB_REPOSITORY: repository, GITHUB_SHA: dispatch, GITHUB_EVENT_NAME: 'workflow_dispatch', VERSION_PR: '12', RESTORE_FROM_RUN: '123' };
  const version = { number: 12, state: 'closed', merged: true, merged_at: '2026-12-10', merge_commit_sha: source, base: { ref: 'main', repo: { full_name: repository } }, head: { ref: 'changeset-release/main', repo: { full_name: repository } } };
  const run = { id: 123, path: '.github/workflows/publish.yml', head_repository: { full_name: repository }, head_branch: 'main', head_sha: source, event: 'push', status: 'completed' };
  const api = (route, outcome = 'success') => {
    if (route.includes('/jobs?')) return { jobs: [{ name: 'prepare', conclusion: outcome }] };
    return route.endsWith('/123') ? run : version;
  };
  const git = (...args) => {
    if (args[0] === 'rev-parse') return dispatch;
    if (args[0] === 'show') return parent;
    assert.deepEqual(args, ['merge-base', '--is-ancestor', source, dispatch]);
  };
  assert.deepEqual(resolveSource(env, api, git), { eligible: true, pr: 12, source, base: parent, artifact: 'release-pr-12-' + source, run_id: 123 });
  assert.throws(() => resolveSource(env, (route) => api(route, 'failure'), git), /did not pass preparation/);
  assert.throws(() => resolveSource({ ...env, GITHUB_EVENT_NAME: 'push' }, api, git), /manual workflow dispatch/);
});

test('existing versions must match the artifact and a delayed run cannot move latest backwards', () => {
  const entry = { name: '@weiliang0121/rendx-core', version: '1.0.0', integrity: 'expected' };
  assert.equal(isPublished(entry, { versions: {} }), false);
  assert.equal(isPublished(entry, { versions: { '1.0.0': { dist: { integrity: 'expected' } } } }), true);
  assert.throws(() => isPublished(entry, { versions: { '1.0.0': { dist: { integrity: 'different' } } } }), /integrity conflict/);
  assert.throws(() => checkLatest(entry, { 'dist-tags': { latest: '1.2.0' } }), /move latest/);
  checkLatest(entry, { 'dist-tags': { latest: '0.9.0' } });
  checkLatest(entry, { 'dist-tags': { latest: '0.0.0-stage' } });
});

test('batch waits for exact versions in dependency order and resumes without uploading them again', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'rendx-batch-test-'));
  try {
    const git = (...args) => capture('git', args, workspace);
    git('init', '-q');
    git('config', 'user.name', 'Rendx check');
    git('config', 'user.email', 'rendx-test@example.invalid');
    const depend = '@weiliang0121/rendx-z';
    function writePackage(shortName, version, dependencies = {}) {
      const directory = join(workspace, 'packages', shortName);
      mkdirSync(directory, { recursive: true });
      const manifest = { name: '@weiliang0121/rendx-' + shortName, version, dependencies, publishConfig: { access: 'public' } };
      writeFileSync(join(directory, 'package.json'), JSON.stringify(manifest));
      writeFileSync(join(directory, 'CHANGELOG.md'), '## ' + version + '\n\nTest upgrade.\n');
      return manifest;
    }

    writePackage('a', '0.1.0', { [depend]: '^0.1.0' });
    writePackage('z', '0.1.0');
    writePackage('unchanged', '0.1.0');
    git('add', '.');
    git('commit', '-qm', 'Initial versions');
    const base = git('rev-parse', 'HEAD');
    const versions = [writePackage('a', '0.1.1', { [depend]: '^0.1.1' }), writePackage('z', '0.1.1')];
    git('add', '.');
    git('commit', '-qm', 'Version packages');
    const commit = git('rev-parse', 'HEAD');

    const verified = join(workspace, 'verified');
    const staging = join(workspace, 'package');
    mkdirSync(verified);
    mkdirSync(staging);
    const archives = versions.map((manifest) => {
      writeFileSync(join(staging, 'package.json'), JSON.stringify(manifest));
      const { name, version } = manifest;
      const file = archiveName(name, version);
      const path = join(verified, file);
      capture('tar', ['-czf', path, 'package'], workspace);
      return { name, version, file, integrity: 'sha512-' + createHash('sha512').update(readFileSync(path)).digest('base64') };
    });
    writeFileSync(join(verified, 'verified.json'), JSON.stringify(archives));
    const assemble = (name) => capture(process.execPath, [fileURLToPath(new URL('./batch.mjs', import.meta.url)), 'prepare', base, commit, '12', verified, name], workspace);
    assemble('output');
    const prepared = JSON.parse(readFileSync(join(workspace, 'output/release-manifest.json'), 'utf8'));
    assert.equal(prepared.source, commit);
    assert.deepEqual(prepared.packages, [...archives].reverse());
    for (const { file } of archives) assert.deepEqual(readFileSync(join(workspace, 'output', file)), readFileSync(join(verified, file)));

    const byFile = new Map(archives.map((entry) => [entry.file, entry]));
    const published = new Map();
    const uploads = [];
    const exactVersionChecks = [];
    let time = 0;
    const readRegistry = async (url) => {
      const [encodedName, version] = new URL(url).pathname.slice(1).split('/');
      const name = decodeURIComponent(encodedName);
      const entry = published.get(name);
      if (version) exactVersionChecks.push({ name, version });
      if (!entry || entry.visibleAt > time) return new Response(null, { status: 404 });
      const data = { name, version: entry.version, dist: { integrity: entry.integrity } };
      if (version) {
        assert.equal(version, entry.version);
        return Response.json(data);
      }
      return Response.json({ name, versions: { [entry.version]: data } });
    };
    const runNpm = (command, args) => {
      const path = args[1];
      const entry = byFile.get(path.split('/').at(-1));
      uploads.push({ command, args, time });
      published.set(entry.name, { ...entry, visibleAt: time + 150_000 });
    };
    const cwd = process.cwd();
    try {
      process.chdir(workspace);
      const options = {
        request: readRegistry,
        publish: runNpm,
        sleep: async (interval) => {
          time += interval;
        },
        now: () => time,
      };
      await publishBatch('publish', 'output', options);
      await publishBatch('publish', 'output', options);
    } finally {
      process.chdir(cwd);
    }
    assert.equal(uploads.length, 2);
    assert.deepEqual(
      uploads.map((upload) => upload.time),
      [0, 150_000],
    );
    assert.deepEqual(
      [...new Set(exactVersionChecks.map(({ name, version }) => name + '@' + version))],
      prepared.packages.map(({ name, version }) => name + '@' + version),
    );
    uploads.forEach(({ command, args }, index) => {
      assert.equal(command, 'npm');
      assert.equal(args[0], 'publish');
      assert.ok(isAbsolute(args[1]), 'npm requires a local absolute path');
      assert.equal(args[1], realpathSync(join(workspace, 'output', prepared.packages[index].file)));
    });

    writeFileSync(join(verified, archives[0].file), 'Corrupt archive');
    assert.throws(() => assemble('bad'), /Tarball differs/);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
