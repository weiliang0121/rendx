import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';

import {checkLatest, isPublished} from './batch.mjs';
import {archiveName, capture} from './packages.mjs';
import {resolveSource} from './source.mjs';

const repository = 'weiliang0121/rendx';
const source = 'a'.repeat(40);
const parent = 'b'.repeat(40);

test('prepare accepts only the repository version PR at the triggering squash merge', () => {
  const version = {number: 12, state: 'closed', merged: true, merged_at: '2026-12-10', merge_commit_sha: source, base: {ref: 'main', repo: {full_name: repository}}, head: {ref: 'changeset-release/main', repo: {full_name: repository}}};
  const git = command => (command === 'rev-parse' ? source : parent);
  const api = route => (route.includes('/commits/') ? [version] : version);
  const env = {GITHUB_REPOSITORY: repository, GITHUB_SHA: source, GITHUB_EVENT_NAME: 'push'};
  assert.deepEqual(resolveSource(env, api, git), {eligible: true, pr: 12, source, base: parent, artifact: 'release-pr-12-' + source});
  assert.deepEqual(
    resolveSource(env, () => [], git),
    {eligible: false},
  );
  assert.throws(() => resolveSource({...env, VERSION_PR: '12'}, () => ({...version, merge_commit_sha: parent}), git), /triggering main SHA/);
  assert.throws(() => resolveSource(env, api, command => (command === 'rev-parse' ? source : parent + ' ' + source)), /squash merge/);
});

test('existing versions must match the artifact and a delayed run cannot move latest backwards', () => {
  const entry = {name: '@weiliang0121/rendx-core', version: '1.0.0', integrity: 'expected'};
  assert.equal(isPublished(entry, {versions: {}}), false);
  assert.equal(isPublished(entry, {versions: {'1.0.0': {dist: {integrity: 'expected'}}}}), true);
  assert.throws(() => isPublished(entry, {versions: {'1.0.0': {dist: {integrity: 'different'}}}}), /integrity conflict/);
  assert.throws(() => checkLatest(entry, {'dist-tags': {latest: '1.2.0'}}), /move latest/);
  checkLatest(entry, {'dist-tags': {latest: '0.9.0'}});
  checkLatest(entry, {'dist-tags': {latest: '0.0.0-stage'}});
});

test('batch uses verified tarballs for version increases in dependency order', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'rendx-batch-test-'));
  try {
    const git = (...args) => capture('git', args, workspace);
    git('init', '-q');
    git('config', 'user.name', 'Rendx check');
    git('config', 'user.email', 'rendx-test@example.invalid');
    const depend = '@weiliang0121/rendx-z';
    function writePackage(shortName, version, dependencies = {}) {
      const directory = join(workspace, 'packages', shortName);
      mkdirSync(directory, {recursive: true});
      const manifest = {name: '@weiliang0121/rendx-' + shortName, version, dependencies, publishConfig: {access: 'public'}};
      writeFileSync(join(directory, 'package.json'), JSON.stringify(manifest));
      writeFileSync(join(directory, 'CHANGELOG.md'), '## ' + version + '\n\nTest upgrade.\n');
      return manifest;
    }

    writePackage('a', '0.1.0', {[depend]: '^0.1.0'});
    writePackage('z', '0.1.0');
    writePackage('unchanged', '0.1.0');
    git('add', '.');
    git('commit', '-qm', 'Initial versions');
    const base = git('rev-parse', 'HEAD');
    const versions = [writePackage('a', '0.1.1', {[depend]: '^0.1.1'}), writePackage('z', '0.1.1')];
    git('add', '.');
    git('commit', '-qm', 'Version packages');
    const commit = git('rev-parse', 'HEAD');

    const verified = join(workspace, 'verified');
    const staging = join(workspace, 'package');
    mkdirSync(verified);
    mkdirSync(staging);
    const archives = versions.map(manifest => {
      writeFileSync(join(staging, 'package.json'), JSON.stringify(manifest));
      const {name, version} = manifest;
      const file = archiveName(name, version);
      const path = join(verified, file);
      capture('tar', ['-czf', path, 'package'], workspace);
      return {name, version, file, integrity: 'sha512-' + createHash('sha512').update(readFileSync(path)).digest('base64')};
    });
    writeFileSync(join(verified, 'verified.json'), JSON.stringify(archives));
    const assemble = name => capture(process.execPath, [fileURLToPath(new URL('./batch.mjs', import.meta.url)), 'prepare', base, commit, '12', verified, name], workspace);
    assemble('output');
    const prepared = JSON.parse(readFileSync(join(workspace, 'output/release-manifest.json'), 'utf8'));
    assert.equal(prepared.source, commit);
    assert.deepEqual(prepared.packages, [...archives].reverse());
    for (const {file} of archives) assert.deepEqual(readFileSync(join(workspace, 'output', file)), readFileSync(join(verified, file)));

    writeFileSync(join(verified, archives[0].file), 'Corrupt archive');
    assert.throws(() => assemble('bad'), /Tarball differs/);
  } finally {
    rmSync(workspace, {recursive: true, force: true});
  }
});
