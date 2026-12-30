import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { compare } from './api.mjs';

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'rendx-api-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const base = join(root, 'base');
  const current = join(root, 'current');
  function build(side, name, dts, js = 'export {};') {
    const dir = join(side, 'packages', name);
    mkdirSync(join(dir, 'dist'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', type: 'module' }));
    writeFileSync(join(dir, 'dist/main.d.ts'), dts);
    writeFileSync(join(dir, 'dist/main.js'), js);
  }
  const check = () => compare(base, current);
  const cli = () => spawnSync(process.execPath, [join(import.meta.dirname, 'api.mjs'), '--base', base, '--current', current], { encoding: 'utf8' });
  return { base, current, build, check, cli };
}

test('accepts widening, overloads and optional additions across same-version packages with private classes', (t) => {
  const { base, current, build, check } = workspace(t);
  build(
    base,
    'core',
    `
    export declare class Node { #private; private cache; draw(value: string): this; }
    export interface Bin<T> extends Array<T> { min: number; }
    export type Options<T> = { rows: T[]; }
    export declare function pick(value: number): number | null;
  `,
    'export class Node {} export function pick() {}',
  );
  build(
    current,
    'core',
    `
    export declare class Node {
      #private; private internal; draw(text: string | number): this;
      draw(value: null): this; clear(): void;
    }
    export interface Bin<Row> extends Array<Row> { min: number; max?: number; }
    export type Options<Row> = { rows: Row[]; color?: string; }
    export declare function pick(value: number | string, snap?: boolean): number;
    export declare const added: true;
  `,
    'export class Node {} export function pick() {} export const added = true;',
  );
  for (const side of [base, current]) {
    build(
      side,
      'plugin',
      `
      import { Node as Item, Options } from 'core';
      export declare function use<T>(item: Item, options: Options<T>): Item;
    `,
      'throw Error("Do not execute"); export function use() {}',
    );
  }
  build(current, 'new-package', 'export type Extra = string;');
  assert.deepEqual(check(), { packages: 2, count: 5, failures: [] });
});

test('compares symbol-keyed class members across builds without losing real signature changes', (t) => {
  const { base, current, build, check } = workspace(t);
  const api = (key, result) => `
    declare const ${key}: unique symbol;
    declare class Chart<T> {
      [${key}](input: T): ${result};
      render(): void;
    }
    export { Chart };
  `;
  const original = api('APPLY', 'number');
  build(base, 'chart', original);
  build(current, 'chart', original);
  assert.deepEqual(check().failures, []);
  build(current, 'chart', original.replace('input: T', 'input: unknown'));
  assert.deepEqual(check().failures, []);
  build(current, 'chart', original.replace('input: T', 'input: string'));
  assert.deepEqual(
    check().failures.map((failure) => failure.member),
    ['Chart.[APPLY]'],
  );
  for (const changed of [api('APPLY', 'string'), api('RESET', 'number'), original.replace('[APPLY](input: T): number;', ''), original.replace('render(): void;', 'render(force: boolean): void;')]) {
    build(current, 'chart', changed);
    assert.ok(
      check().failures.some((failure) => failure.member.startsWith('Chart')),
      changed,
    );
  }
  // 方法参数在普通赋值中允许双向兼容，仍须单独核对调用签名。
  build(base, 'chart', original.replace('input: T', 'input: number | string'));
  build(current, 'chart', original.replace('input: T', 'input: string'));
  assert.equal(check().failures[0]?.member, 'Chart.[APPLY]');
});

test('identifies deleted packages, runtime exports, type exports and values changed to type-only exports', (t) => {
  const { base, current, build, check, cli } = workspace(t);
  build(base, 'old', 'export type Old = number;');
  const kept = 'export declare const visible: number; declare class Hidden {}';
  build(base, 'core', kept + ' export { Hidden }; export type Removed = number;', 'export const visible = 1; export class Hidden {}');
  build(current, 'core', kept + ' export type { Hidden };', 'export class Hidden {}');
  const { failures } = check();
  assert.deepEqual(failures.map((f) => f.package + '.' + f.member).sort(), ['core.Hidden', 'core.Removed', 'core.visible', 'old.*']);
  assert.equal(cli().status, 1);
});

test('reports individual call, constructor, overload, method and input type breaks', (t) => {
  const { base, current, build, check } = workspace(t);
  build(
    base,
    'api',
    `
    export interface Options<T> { data: T[]; optional?: number; color?: string; }
    export type Mode = 'fast' | 'safe';
    export declare function pick(key: string | number): string;
    export declare function read(): number;
    export declare function init(): void;
    export interface Plugin { use(key: string | number): void; }
    export declare class Chart {
      constructor(value: string | number);
      select(id: number): number;
      select(id: string): string;
      static open(value: number): Chart;
    }
  `,
  );
  build(
    current,
    'api',
    `
    export interface Options<T> { data: T[]; required: number; color: string; }
    export type Mode = 'fast';
    export declare function pick(key: string): string;
    export declare function read(): number | null;
    export declare function init(x: number): void;
    export interface Plugin { use(key: string): void; }
    export declare class Chart {
      constructor(value: string);
      select(id: number): number;
      static open(value: number, config: string): Chart;
    }
  `,
  );
  const { failures } = check();
  assert.deepEqual(failures.map((f) => f.member).sort(), ['Chart.constructor', 'Chart.select', 'Chart.static.open', 'Mode', 'Options.color', 'Options.optional', 'Options.required', 'Plugin.use', 'init', 'pick', 'read']);
});

test('checks write access and setter narrowing independently of read types', (t) => {
  const { base, current, build, check } = workspace(t);
  build(
    base,
    'api',
    `
    export interface Config { color: string; }
    export declare class View {
      name: string;
      get value(): string;
      set value(next: string | number);
      get size(): number;
      set size(next: number);
      label: string;
    }
  `,
  );
  build(
    current,
    'api',
    `
    export interface Config { readonly color: string; }
    export declare class View {
      readonly name: string;
      get value(): string;
      set value(next: string);
      get size(): number;
      get label(): string;
      set label(next: string);
    }
  `,
  );
  const { failures } = check();
  assert.deepEqual(failures.map((f) => f.member).sort(), ['Config.color', 'View.name', 'View.size', 'View.value']);
});

test('isolates a changed return type from an inherited fluent method with wider inputs', (t) => {
  const { base, current, build, check } = workspace(t);
  build(base, 'api', 'declare class Base { set(value: number): this; } export declare class View extends Base { set(value: number): this; point(x: number): number; }');
  build(current, 'api', 'declare class Base { set(value: number | null): this; } export declare class View extends Base { /** nullable */ point(x: number): number | null; }');
  const { failures } = check();
  assert.equal(failures.length, 1);
  const [change] = failures;
  assert.equal(change.member, 'View.point');
  assert.equal(change.before, 'point(x: number): number;');
  assert.equal(change.after, 'point(x: number): number | null;');
});

test('preserves the number of supported arguments, including inherited rest parameters and fixed tuples', (t) => {
  const { base, current, build, check } = workspace(t);
  const parent = 'declare class Base { options(...args: any[]): void; }';
  build(base, 'api', parent + 'export declare class View extends Base {} export declare function draw(x: number, y?: number): void; export declare function pair(...values: [number, string]): void;');
  build(current, 'api', parent + 'export declare class View extends Base { options(value?: string): void; } export declare function draw(x: number): void; export declare function pair(x: number, y: string): void;');
  const { failures } = check();
  assert.deepEqual(failures.map((f) => f.member).sort(), ['View.options', 'draw']);
});

test('checks argument counts for implicit constructors and callable type exports', (t) => {
  const { base, current, build, check } = workspace(t);
  const parent = 'declare class Base { constructor(name: string); }';
  build(
    base,
    'api',
    parent +
      `
    export declare class Layer { constructor(name: string); }
    export declare class Inherited extends Base { constructor(name: string); }
    export type Factory = (name: string, index?: number) => void;
    export type MapValue<T> = (value: T, index?: number) => T;
    export type Pair = (x: string, y?: number) => void;
  `,
  );
  build(
    current,
    'api',
    parent +
      `
    export declare class Layer {}
    export declare class Inherited extends Base {}
    export type Factory = (name: string) => void;
    export type MapValue<T> = (value: T) => T;
    export type Pair = (...args: [string, number?]) => void;
  `,
  );
  const { failures } = check();
  assert.deepEqual(failures.map((f) => f.member).sort(), ['Factory', 'Layer.constructor', 'MapValue']);
});

test('fails closed on unresolved declarations and missing ESM output', (t) => {
  const { base, current, build, check, cli } = workspace(t);
  build(base, 'api', 'export type Label = string;');
  build(current, 'api', "export type Label = import('missing-package').Label;");
  assert.throws(check, /missing-package/);
  rmSync(join(current, 'packages/api/dist/main.js'));
  assert.equal(cli().status, 2);
});
