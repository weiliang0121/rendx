import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import { archiveName, capture, commitSha, isNewer, packagePrefix, publicPackages, registry, stableVersion } from './packages.mjs';

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const head = () => capture('git', ['rev-parse', 'HEAD']);
const manifestFile = 'release-manifest.json';
const npmIntegrity = /^sha512-[A-Za-z0-9+/]{86}==$/;
const registryRequestMs = 15_000;
const confirmationWindowMs = 300_000;
const confirmationIntervalMs = 5_000;

function dependencies(manifest) {
  return Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies, ...manifest.peerDependencies }).filter((name) => name.startsWith(packagePrefix));
}

function dependencyOrder(entries) {
  const ordered = new Map();
  const visiting = new Set();
  function visit(name, entry) {
    if (ordered.has(name)) return;
    assert.ok(!visiting.has(name), 'Cyclic release dependency: ' + name);
    visiting.add(name);
    for (const dependency of dependencies(entry.manifest)) {
      if (entries.has(dependency)) visit(dependency, entries.get(dependency));
    }
    visiting.delete(name);
    ordered.set(name, entry);
  }
  for (const [name, entry] of entries) visit(name, entry);
  return [...ordered.values()];
}

function verifyArchive(directory, archive) {
  const { name, version, file, integrity } = archive;
  assert.equal(file, archiveName(name, version), 'Unexpected archive filename');
  assert.match(integrity, npmIntegrity);
  // npm treats bare owner/repo-shaped paths as Git specs, even when the file exists.
  const path = resolve(directory, file);
  assert.ok(lstatSync(path).isFile(), 'Expected a regular tarball: ' + file);
  const digest = createHash('sha512').update(readFileSync(path)).digest('base64');
  assert.equal(integrity, 'sha512-' + digest, 'Tarball differs from the verified artifact: ' + file);
  const packed = JSON.parse(capture('tar', ['-xOzf', path, 'package/package.json']));
  assert.equal(packed.name, name);
  assert.equal(packed.version, version);
  assert.equal(packed.publishConfig?.access, 'public');
  return { path, packed };
}

function changelogAt(directory, version) {
  const notes = readFileSync(join(directory, 'CHANGELOG.md'), 'utf8');
  const heading = new RegExp('^## ' + version.replaceAll('.', '\\.') + '$', 'm');
  const match = heading.exec(notes);
  assert.ok(match, 'Missing CHANGELOG entry for ' + directory + '@' + version);
  return notes
    .slice(match.index + match[0].length)
    .split(/^## /m, 1)[0]
    .trim();
}

export function prepareBatch(base, source, pr, checked, output) {
  assert.match(source, commitSha);
  assert.match(base, commitSha);
  assert.match(pr, /^[1-9]\d*$/);
  assert.equal(source, head(), 'Check out the exact version PR merge commit');
  assert.equal(capture('git', ['show', '-s', '--format=%P', source]), base, 'Expected the parent of the version PR squash commit');
  const archives = new Map(json(join(checked, 'verified.json')).map((archive) => [archive.name, archive]));
  const selected = new Map();
  for (const { directory, manifest } of publicPackages()) {
    const file = directory + '/package.json';
    const before = JSON.parse(capture('git', ['show', base + ':' + file]));
    assert.deepEqual(manifest, JSON.parse(capture('git', ['show', source + ':' + file])), 'Workspace manifest differs from the version PR');
    const { name, version } = manifest;
    assert.equal(name, before.name);
    if (version === before.version) continue;
    assert.ok(isNewer(version, before.version), 'Version did not increase: ' + name);
    const archive = archives.get(name);
    assert.equal(archive?.version, version, 'Missing verified tarball: ' + name);
    const { path, packed } = verifyArchive(checked, archive);
    selected.set(name, { manifest: packed, archive, path, notes: changelogAt(directory, version) });
  }

  const batch = dependencyOrder(selected);
  assert.ok(batch.length, 'The version PR did not increase any public package version');
  mkdirSync(output);
  for (const { archive, path } of batch) copyFileSync(path, join(output, archive.file));
  writeFileSync(join(output, manifestFile), JSON.stringify({ schemaVersion: 1, source, pullRequest: Number(pr), packages: batch.map((entry) => entry.archive) }, null, 2) + '\n');
  const notes = ['Version PR #' + pr + ' · Source `' + source + '`', ...batch.map(({ archive, notes }) => '## ' + archive.name + '@' + archive.version + '\n\n' + notes)];
  writeFileSync(join(output, 'release-notes.md'), notes.join('\n\n') + '\n');
}

async function readRegistry(url, request, timeout, accept) {
  const response = await request(url, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
    headers: { accept },
  });
  if (response.status === 404) return;
  assert.ok(response.ok, 'Registry returned HTTP ' + response.status + ' for ' + url);
  return response.json();
}

async function metadata(name, request) {
  const url = registry + '/' + encodeURIComponent(name);
  const result = await readRegistry(url, request, registryRequestMs, 'application/vnd.npm.install-v1+json');
  if (result === undefined) return;
  assert.equal(result.name, name);
  assert.equal(typeof result.versions, 'object');
  return result;
}

export function isPublished(entry, data) {
  const version = data?.versions?.[entry.version];
  if (!version) return false;
  assert.equal(version.dist?.integrity, entry.integrity, 'Registry integrity conflict: ' + entry.name + '@' + entry.version);
  return true;
}

export function checkLatest(entry, data) {
  const latest = data?.['dist-tags']?.latest;
  if (!latest || latest === '0.0.0-stage') return;
  assert.ok(isNewer(entry.version, latest), 'Refusing to move latest from ' + latest + ' to ' + entry.version + ': ' + entry.name);
}

async function waitForRegistry(entry, request, sleep, now) {
  const url = registry + '/' + encodeURIComponent(entry.name) + '/' + entry.version;
  const deadline = now() + confirmationWindowMs;
  let lastError;
  for (let remaining = confirmationWindowMs; remaining > 0; remaining = deadline - now()) {
    let version;
    try {
      version = await readRegistry(url, request, Math.min(registryRequestMs, Math.ceil(remaining)), 'application/json');
      lastError = undefined;
    } catch (error) {
      lastError = error;
    }
    if (version !== undefined) {
      assert.equal(version?.name, entry.name, 'Unexpected registry package');
      assert.equal(version.version, entry.version, 'Unexpected registry version');
      assert.equal(version.dist?.integrity, entry.integrity, 'Registry integrity conflict: ' + entry.name + '@' + entry.version);
      return;
    }
    const untilDeadline = deadline - now();
    if (untilDeadline > 0) await sleep(Math.min(confirmationIntervalMs, untilDeadline));
  }
  throw new Error('Registry did not confirm ' + entry.name + '@' + entry.version + ' within five minutes', { cause: lastError });
}

export async function publishBatch(mode, directory, { request = fetch, publish = execFileSync, sleep = delay, now = () => performance.now() } = {}) {
  assert.ok(mode === 'publish' || mode === 'verify');
  const manifest = json(join(directory, manifestFile));
  assert.equal(manifest.schemaVersion, 1);
  assert.match(manifest.source, commitSha);
  assert.equal(manifest.source, head(), 'Check out the exact version PR merge commit');
  assert.ok(Number.isSafeInteger(manifest.pullRequest) && manifest.pullRequest > 0);
  assert.ok(manifest.packages.length > 0);
  const workspace = new Map(publicPackages().map((entry) => [entry.manifest.name, entry.manifest.version]));
  const selected = new Set(manifest.packages.map((entry) => entry.name));
  assert.equal(selected.size, manifest.packages.length, 'Duplicate package in release manifest');
  const preceding = new Set();
  const prerequisites = new Set();
  const entries = manifest.packages.map((entry) => {
    assert.match(entry.name, /^@weiliang0121\/rendx-[a-z0-9-]+$/);
    assert.match(entry.version, stableVersion);
    assert.equal(workspace.get(entry.name), entry.version, 'Package differs from the version PR: ' + entry.name);
    const { path, packed } = verifyArchive(directory, entry);
    for (const dependency of dependencies(packed)) {
      assert.ok(workspace.has(dependency), 'Unknown internal dependency: ' + dependency);
      if (selected.has(dependency)) assert.ok(preceding.has(dependency), 'Publish the dependency first: ' + dependency);
      else prerequisites.add(dependency);
    }
    preceding.add(entry.name);
    return { entry, path };
  });

  if (mode === 'publish') {
    // Detect conflicts for the whole batch before making the first registry write.
    for (const name of prerequisites) {
      const data = await metadata(name, request);
      assert.ok(data?.versions?.[workspace.get(name)], 'Missing tested dependency in npm: ' + name + '@' + workspace.get(name));
    }
    for (const { entry } of entries) {
      const data = await metadata(entry.name, request);
      if (!isPublished(entry, data)) checkLatest(entry, data);
    }
  }
  for (const { entry, path } of entries) {
    const data = await metadata(entry.name, request);
    if (!isPublished(entry, data)) {
      if (mode === 'publish') {
        checkLatest(entry, data);
        try {
          publish('npm', ['publish', path, '--registry=' + registry, '--access=public', '--tag=latest', '--provenance', '--ignore-scripts', '--fetch-retries=0'], { stdio: 'inherit' });
        } catch (error) {
          console.error('npm returned an error. Checking registry for ' + entry.name + '@' + entry.version + '.', error.message);
        }
      }
      await waitForRegistry(entry, request, sleep, now);
    }
    console.log('Verified registry integrity for ' + entry.name + '@' + entry.version);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === 'prepare') {
    assert.equal(args.length, 5, 'Usage: batch.mjs prepare <base> <source> <pr> <verified-dir> <batch-dir>');
    prepareBatch(...args);
  } else {
    assert.equal(args.length, 1, 'Usage: batch.mjs <publish|verify> <batch-dir>');
    await publishBatch(mode, args[0]);
  }
}
