import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const packagePrefix = '@weiliang0121/rendx-';
export const registry = 'https://registry.npmjs.org';
export const commitSha = /^[0-9a-f]{40}$/;
export const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function capture(command, args, cwd = process.cwd()) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export function publicPackages(root = process.cwd()) {
  return readdirSync(join(root, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const directory = 'packages/' + entry.name;
      const manifest = JSON.parse(readFileSync(join(root, directory, 'package.json'), 'utf8'));
      return { directory, manifest };
    })
    .filter((entry) => !entry.manifest.private);
}

export function archiveName(name, version) {
  return name.slice(1).replace('/', '-') + '-' + version + '.tgz';
}

export function isNewer(next, previous) {
  if (!stableVersion.test(next) || !stableVersion.test(previous)) throw new Error('Expected stable versions: ' + next + ', ' + previous);
  const current = next.split('.').map(BigInt);
  const before = previous.split('.').map(BigInt);
  const index = current.findIndex((part, i) => part !== before[i]);
  return index >= 0 && current[index] > before[index];
}
