import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import ts from 'typescript';

import { publicPackages } from '../release/packages.mjs';
import { migrationFor } from './migrations.mjs';

const PRINTER = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
const CURRENT = '__current/';

function print(node) {
  return PRINTER.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile()).replace(/\n[ \t]*/g, ' ');
}

function describe(symbol) {
  return symbol?.declarations?.map(print).join(' ') ?? null;
}

function target(checker, symbol) {
  return symbol?.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

function packages(root) {
  const entries = new Map();
  for (const { directory, manifest } of publicPackages(root)) {
    const { name } = manifest;
    if (!name || entries.has(name)) throw new Error(`包名缺失或重复：${directory}`);
    entries.set(name, resolve(root, directory, 'dist/main.d.ts'));
  }
  if (!entries.size) throw new Error(`${root} 没有公开包`);
  return entries;
}

// 用 TypeScript 静态读取构建后的 ESM 导出，避免运行待比较的代码。
function runtimeExports(entries) {
  const files = [...entries].map(([name, path]) => [name, path.replace(/\.d\.ts$/, '.js')]);
  const program = ts.createProgram(
    files.map(([, file]) => file),
    { allowJs: true, noLib: true, noResolve: true, types: [] },
  );
  const checker = program.getTypeChecker();
  const values = new Map();
  for (const [name, file] of files) {
    const source = program.getSourceFile(file);
    if (!source) throw new Error(`缺少构建产物 ${file}`);
    if (program.getSyntacticDiagnostics(source).length || source.statements.some((s) => ts.isExportDeclaration(s) && !s.exportClause)) throw new Error(`无法静态解析 ESM 具名导出 ${file}`);
    const mod = checker.getSymbolAtLocation(source);
    values.set(name, new Set(mod ? checker.getExportsOfModule(mod).map((s) => s.name) : []));
  }
  return values;
}

function declarations(base, current, projected) {
  const options = { strict: true, noEmit: true, types: [], target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler };
  const files = new Map();
  for (const side of [base, current]) for (const file of side.values()) files.set(file, side);
  const host = ts.createCompilerHost(options);
  // 两侧版本号经常相同。显式分开工作区包，防止 TypeScript 按 packageId 合并两份声明。
  host.resolveModuleNameLiterals = (nodes, from) =>
    nodes.map(({ text }) => {
      const file = text.startsWith(CURRENT) ? current.get(text.slice(CURRENT.length)) : files.get(from)?.get(text);
      if (file) return { resolvedModule: { resolvedFileName: file, extension: ts.Extension.Dts } };
      return ts.resolveModuleName(text, from, options, host);
    });
  const read = host.readFile;
  if (projected) host.readFile = (path) => projected.get(path)?.source ?? read(path);
  const program = ts.createProgram([...files.keys()], options, host);
  const checker = program.getTypeChecker();
  const exports = new Map();
  for (const path of files.keys()) {
    const source = program.getSourceFile(path);
    if (!source) throw new Error(`缺少构建产物 ${path}`);
    const errors = [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)];
    if (errors.length) throw new Error(ts.formatDiagnostics(errors, host));
    const mod = checker.getSymbolAtLocation(source);
    if (!mod) throw new Error(`声明缺少模块入口 ${path}`);
    const named = new Map();
    for (const exp of checker.getExportsOfModule(mod)) {
      const symbol = target(checker, exp);
      const typeOnly = exp.declarations?.some((d) => ts.isExportSpecifier(d) && (d.isTypeOnly || d.parent.parent.isTypeOnly));
      named.set(exp.name, { symbol, value: !typeOnly && !!(symbol.flags & ts.SymbolFlags.Value), type: !!(symbol.flags & ts.SymbolFlags.Type) });
    }
    exports.set(path, { source, named, probes: projected?.get(path)?.probes });
  }
  return { checker, exports };
}

// strictFunctionTypes 仍允许方法和构造器的参数双向赋值。为这些签名单独生成重载函数，
// 按逆变检查每个参数。this 作为同一个泛型参数，隔离同一类其它成员的变化。
function probes(file) {
  const names = new Map();
  let source = '';
  const f = ts.factory;
  for (const owner of file.statements) {
    if (!(ts.isClassDeclaration(owner) || ts.isInterfaceDeclaration(owner)) || !owner.name) continue;
    for (const member of owner.members) {
      const construct = ts.isConstructorDeclaration(member);
      if (!construct && !ts.isMethodDeclaration(member) && !ts.isMethodSignature(member)) continue;
      const key = probeKey(member);
      if (!names.has(key)) names.set(key, '__signature_' + names.size);
      const local = member.typeParameters ?? [];
      const inherited = (owner.typeParameters ?? []).filter((p) => !local.some((q) => q.name.text === p.name.text));
      const parameters = [...inherited, ...local];
      const generic = [f.createTypeParameterDeclaration(undefined, '__Self'), ...parameters.map((p) => f.createTypeParameterDeclaration(undefined, p.name, p.constraint))];
      const decl = f.createFunctionDeclaration(undefined, undefined, names.get(key), generic, member.parameters, member.type ?? f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword));
      const transformed = ts.transform(decl, [
        (context) => {
          const visit = (node) => (ts.isThisTypeNode(node) ? f.createTypeReferenceNode('__Self') : ts.visitEachChild(node, visit, context));
          return visit;
        },
      ]);
      source += '\nexport declare ' + PRINTER.printNode(ts.EmitHint.Unspecified, transformed.transformed[0], file);
      transformed.dispose();
    }
  }
  return { source, names };
}

function probeKey(member) {
  const prefix = ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static ? 'static.' : '';
  const original = ts.getOriginalNode(member);
  return `${original.parent.name?.text}.${prefix}${original.name?.getText() ?? 'constructor'}`;
}

function probeType(view, member) {
  if (!member) return;
  const entry = view.exports.get(member.getSourceFile().fileName);
  const key = entry?.probes.get(probeKey(member));
  if (key) return view.checker.getTypeOfSymbol(entry.named.get(key).symbol);
}

// 同一份声明从两个目录加载时，TypeScript 也会为每个 unique symbol 分配不同身份。
// 只配对同包、同名、显式声明的顶层键。保留以它为键的成员，继续检查其签名。
function uniqueKeys(source) {
  const keys = new Map();
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const decl of statement.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && decl.type && ts.isTypeOperatorNode(decl.type) && decl.type.operator === ts.SyntaxKind.UniqueKeyword) keys.set(decl.name.text, decl.type);
    }
  }
  return keys;
}

// 检查具名类型各自的定义。同名公开类型被其它接口引用时使用同一份声明，
// 否则给 App 增加一个方法也会让每个接收 App 的插件看起来收窄了参数。
function project(base, current, { checker, exports }) {
  const links = new Map();
  const aliases = new Map();
  for (const [name, path] of base) {
    const next = exports.get(current.get(name));
    if (!next) continue;
    for (const [key, { symbol, type }] of exports.get(path).named) {
      if (type && symbol.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Interface) && next.named.get(key)?.type) links.set(symbol, { name, key });
    }
    const keys = uniqueKeys(next.source);
    const extra = [];
    for (const [id, type] of uniqueKeys(exports.get(path).source)) {
      if (!keys.has(id)) continue;
      let key = '__unique_' + id;
      while (next.named.has(key)) key += '_';
      extra.push(`export { ${id} as ${key} };`);
      links.set(type, { name, key });
    }
    aliases.set(next.source, extra);
  }
  const result = new Map();
  for (const [path, { source }] of exports) {
    const imports = new Map();
    const transformed = ts.transform(source, [
      (context) => {
        const f = context.factory;
        function reference({ name, key }) {
          if (!imports.has(name)) imports.set(name, '__api' + imports.size);
          return f.createQualifiedName(f.createIdentifier(imports.get(name)), key);
        }
        function visit(node) {
          if (ts.isClassElement(node) && !ts.isConstructorDeclaration(node) && ((node.name && ts.isPrivateIdentifier(node.name)) || ts.getCombinedModifierFlags(node) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected))) return;
          if (ts.isTypeOperatorNode(node) && links.has(node)) return f.createTypeQueryNode(reference(links.get(node)));
          if (ts.isTypeReferenceNode(node)) {
            const symbol = checker.getSymbolAtLocation(node.typeName);
            const link = links.get(target(checker, symbol));
            if (link) return f.updateTypeReferenceNode(node, reference(link), ts.visitNodes(node.typeArguments, visit));
          }
          return ts.visitEachChild(node, visit, context);
        }
        return (file) => ts.visitNode(file, visit);
      },
    ]);
    const file = transformed.transformed[0];
    const signatures = probes(file);
    let text = PRINTER.printFile(file) + signatures.source;
    for (const statement of aliases.get(source) ?? []) text += '\n' + statement;
    // 让两侧泛型参数在同一个调用签名中比较，消除不同文件里两个 T 的身份差异。
    for (const d of file.statements) {
      if (!(ts.isInterfaceDeclaration(d) || ts.isTypeAliasDeclaration(d)) || !d.typeParameters?.length) continue;
      const parameters = d.typeParameters.map((p) => PRINTER.printNode(ts.EmitHint.Unspecified, p, file)).join(', ');
      const args = d.typeParameters.map((p) => p.name.text).join(', ');
      text += `\nexport declare const __generic_${d.name.text}: <${parameters}>() => ${d.name.text}<${args}>;\n`;
    }
    for (const [name, alias] of imports) text += `\nimport * as ${alias} from "${CURRENT}${name}";\n`;
    transformed.dispose();
    result.set(path, { source: text, probes: signatures.names });
  }
  return result;
}

function writable(symbol) {
  return symbol?.declarations?.some((d) => ts.isSetAccessorDeclaration(d) || ((ts.isPropertySignature(d) || ts.isPropertyDeclaration(d)) && !(ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Readonly)));
}

function writeType(checker, symbol) {
  const setter = symbol.declarations?.find(ts.isSetAccessorDeclaration);
  return setter ? checker.getTypeAtLocation(setter.parameters[0]) : checker.getTypeOfSymbol(symbol);
}

// 较少参数的函数可以赋给原函数类型，但直接沿用原调用可能触发 TS2554。
function preservesArity(checker, previous, candidate) {
  function capacity(signature) {
    const parameters = signature.getParameters();
    if (!signature.declaration || !ts.hasRestParameter(signature.declaration)) return parameters.length;
    const rest = checker.getTypeOfSymbol(parameters.at(-1));
    return checker.isTupleType(rest) && !rest.target.hasRestElement ? parameters.length - 1 + rest.target.fixedLength : Infinity;
  }
  const maxArgs = (signatures) => Math.max(0, ...signatures.map(capacity));
  return maxArgs(candidate) >= maxArgs(previous);
}

function compatibleCalls(checker, previous, candidate) {
  return checker.isTypeAssignableTo(candidate, previous) && preservesArity(checker, previous.getCallSignatures(), candidate.getCallSignatures());
}

// 计算键的内部名字含有当前 TypeChecker 分配的编号，不能跨程序用来查找原始声明。
function computedName(member) {
  const key = member.declarations?.[0]?.name;
  return key && ts.isComputedPropertyName(key) ? key.getText() : undefined;
}

function counterpart(type, member) {
  const direct = type.getProperty(member.name);
  if (direct) return direct;
  const key = computedName(member);
  if (key) return type.getProperties().find((candidate) => computedName(candidate) === key);
}

// TS 允许省略对象中的可选属性，也允许 readonly 对象赋给可写对象。
// 消费方仍可能显式访问这些成员或向其写入，因此逐项核对。
function compareMembers(view, old, next, rawOld, rawNext, options, fail) {
  const { checker } = view;
  const { prefix, input, incompatible } = options;
  for (const prev of old.getProperties()) {
    if (prev.name === 'prototype') continue;
    const now = counterpart(next, prev);
    const a = counterpart(rawOld, prev);
    const b = counterpart(rawNext, prev);
    if (!a) continue;
    const issue = (reason) => fail(prefix + (computedName(prev) ?? prev.name), reason, describe(a), describe(b));
    if (!now) {
      issue('删除公开成员');
      continue;
    }
    if (writable(prev) && !writable(now)) {
      issue('公开属性不再可写');
      continue;
    }
    if (prev.flags & ts.SymbolFlags.Method && now.flags & ts.SymbolFlags.Method) {
      const previous = probeType(view, prev.declarations[0]);
      const candidate = probeType(view, now.declarations[0]);
      if (previous && candidate) {
        if (!compatibleCalls(checker, previous, candidate)) issue('方法参数或返回值不兼容');
        continue;
      }
    }
    const checkWrite = (prev.flags | now.flags) & ts.SymbolFlags.SetAccessor || (!input && !old.typeParameters?.length && writable(prev));
    if (!incompatible && !checkWrite) continue;
    if (describe(a) === describe(b)) continue;
    const priorType = checker.getTypeOfSymbol(prev);
    const nextType = checker.getTypeOfSymbol(now);
    if (writable(prev) && !checker.isTypeAssignableTo(writeType(checker, prev), writeType(checker, now))) issue('写入类型收窄');
    else if (!input && !checker.isTypeAssignableTo(nextType, priorType)) issue('成员类型或调用签名不兼容');
    else if (input && !checker.isTypeAssignableTo(priorType, nextType)) issue('成员类型收窄');
  }
  if (!input) return;
  for (const now of next.getProperties()) {
    const added = counterpart(rawNext, now);
    if (added && !(now.flags & ts.SymbolFlags.Optional) && !counterpart(old, now)) fail(prefix + (computedName(now) ?? now.name), '新增必填成员', null, describe(added));
  }
}

function compareEntry(raw, view, from, to, key, issue) {
  const { checker, exports } = view;
  const a = exports.get(from).named;
  const b = exports.get(to).named;
  const old = a.get(key);
  const next = b.get(key);
  const rawOld = raw.exports.get(from).named.get(key).symbol;
  const rawNext = raw.exports.get(to).named.get(key)?.symbol;
  let detailed = false;
  function fail(member, reason, before, after) {
    detailed = true;
    issue(`${key}.${member}`, reason, before, after);
  }
  function root(reason) {
    issue(key, reason, describe(rawOld), describe(rawNext));
  }
  if (old.value && !next?.value) root('删除值声明');
  if (old.type && !next?.type) root('删除类型导出');
  if (!next) return;
  const valueChanged = old.value && next.value && !compatibleCalls(checker, checker.getTypeOfSymbol(old.symbol), checker.getTypeOfSymbol(next.symbol));
  if (old.type && next.type) {
    const instance = !!(old.symbol.flags & ts.SymbolFlags.Class);
    const oldType = checker.getDeclaredTypeOfSymbol(old.symbol);
    const newType = checker.getDeclaredTypeOfSymbol(next.symbol);
    const type = (map, symbol, fallback) => {
      const generic = map.get('__generic_' + symbol.name);
      return generic ? checker.getTypeOfSymbol(generic.symbol) : fallback;
    };
    const prior = type(a, old.symbol, oldType);
    const current = type(b, next.symbol, newType);
    const calls = oldType.getCallSignatures();
    const input = !instance && !calls.length;
    let incompatible;
    if (instance && old.value) incompatible = valueChanged;
    else if (input) incompatible = !checker.isTypeAssignableTo(prior, current);
    // 泛型比较用的包装函数没有参数，调用方可传的参数个数要从原始类型读取。
    else incompatible = !checker.isTypeAssignableTo(current, prior) || !preservesArity(checker, calls, newType.getCallSignatures());
    if (oldType.flags & ts.TypeFlags.Object && oldType.objectFlags & (ts.ObjectFlags.Class | ts.ObjectFlags.Interface | ts.ObjectFlags.Anonymous)) {
      compareMembers(view, oldType, newType, raw.checker.getDeclaredTypeOfSymbol(rawOld), raw.checker.getDeclaredTypeOfSymbol(rawNext), { prefix: '', input, incompatible }, fail);
      if (instance) compareMembers(view, checker.getTypeOfSymbol(old.symbol), checker.getTypeOfSymbol(next.symbol), raw.checker.getTypeOfSymbol(rawOld), raw.checker.getTypeOfSymbol(rawNext), { prefix: 'static.', input: false, incompatible }, fail);
    }
    if (instance) {
      const ctor = (symbol) => symbol.declarations?.find(ts.isClassDeclaration)?.members.find(ts.isConstructorDeclaration);
      const prev = ctor(old.symbol),
        candidate = ctor(next.symbol);
      if (prev && candidate) {
        if (!compatibleCalls(checker, probeType(view, prev), probeType(view, candidate))) fail('constructor', '构造参数不兼容', print(ctor(rawOld)), print(ctor(rawNext)));
      } else if (old.value && next.value) {
        // 未声明构造器时，实际可调用的签名可能来自父类，也可能是默认的零参数构造器。
        const constructors = (symbol) => checker.getTypeOfSymbol(symbol).getConstructSignatures();
        const before = constructors(old.symbol);
        const after = constructors(next.symbol);
        const format = (signatures) => signatures.map((signature) => checker.signatureToString(signature)).join(' ');
        if (!preservesArity(checker, before, after)) fail('constructor', '构造参数不兼容', format(before), format(after));
      }
    }
    if (!instance && incompatible && !detailed) root('类型不兼容');
  }
  if (valueChanged && !detailed) root('值或调用签名不兼容');
}

export function compare(baseRoot, currentRoot) {
  const base = packages(baseRoot),
    current = packages(currentRoot);
  const before = runtimeExports(base),
    after = runtimeExports(current);
  const raw = declarations(base, current);
  const view = declarations(base, current, project(base, current, raw));
  const failures = [];
  let count = 0;
  for (const [name, path] of base) {
    const issue = (member, reason, before, after) => failures.push({ package: name, member, reason, before, after });
    const names = raw.exports.get(path).named;
    count += names.size;
    if (!current.has(name)) {
      issue('*', '删除公开包', name, null);
      continue;
    }
    for (const key of before.get(name)) if (!after.get(name).has(key)) issue(key, '删除 ESM 导出', `export { ${key} };`, null);
    for (const key of names.keys()) compareEntry(raw, view, path, current.get(name), key, issue);
  }
  return { packages: base.size, count, failures };
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { base: { type: 'string' }, current: { type: 'string', default: process.cwd() } } });
    if (!values.base || !values.current) throw new Error('Usage: node scripts/quality/api.mjs --base <repoRoot> [--current <repoRoot>]');
    const result = compare(values.base, values.current);
    const changes = result.failures.map((change) => ({ ...change, note: migrationFor(change, values.base, values.current) }));
    const blocked = changes.filter((change) => !change.note).length;
    console.log(`### 公开 API 兼容性\n\n基准包含 ${result.packages} 个包、${result.count} 个具名导出。发现 ${changes.length} 处不兼容，其中 ${changes.length - blocked} 处有迁移记录，${blocked} 处阻断。\n`);
    for (const change of changes) {
      console.log(`- ${change.package} · ${change.member} · ${change.reason} · ${change.note ?? '未记录的破坏性变更'}\n`);
      console.log(`      - ${change.before ?? '∅'}\n      + ${change.after ?? '∅'}\n`);
    }
    if (blocked) process.exitCode = 1;
  } catch (error) {
    console.error('无法完成 API 兼容性检查。', error.message);
    process.exitCode = 2;
  }
}
