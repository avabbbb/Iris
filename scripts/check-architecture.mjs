#!/usr/bin/env node
/**
 * Iris Architecture Guardrails (Enforceable Architecture CI Gate).
 *
 * Uses the TypeScript compiler AST (`ts.createSourceFile`) — never fragile regexes —
 * to mechanically enforce the structural invariants in
 * docs/adr/anti-entropy-architecture-governance.md:
 *   1. Zero circular dependencies (Tarjan SCC) across all app source modules.
 *   2. Zero forbidden cross-layer imports:
 *        - types/ -> non-types/
 *        - utils/ -> services/ | stores/ | hooks/ | components/
 *        - stores/ -> hooks/ | components/
 *        - services/ -> hooks/ | components/**\/*.tsx
 *        - hooks/ -> components/
 *   3. Monotonic ratchet ceiling on legacy `services -> components/**\/*.ts`
 *      pure-TS imports (must never grow; only shrink as domain files move).
 *   4. Zero light-theme regressions in `styles/` (CSS comments stripped).
 *
 * Run standalone: `npm run guard:architecture` (also executed in Vitest).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const IGNORE_DIRS = new Set([
  'node_modules', 'dist', 'dist-extension', 'dist-studio', 'dist-workbuddy', 'dist-toolkit',
  '.git', '.tmp', 'tmp', 'target', 'coverage',
  'release', 'playwright-report', 'test-results', 'third_party', 'docs',
  'assets', 'public', '.agents', 'skills',
]);
const APP_SOURCE_DIRS = [
  'agent',
  'components',
  'hooks',
  'server',
  'services',
  'stores',
  'tools/iris',
  'types',
  'utils',
  'worker',
];
const CODE_EXTS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs']);

/** Monotonic ratchet ceiling: legacy pure-TS imports from services/ into components/. */
export const MAX_LEGACY_SERVICES_TO_COMPONENT_TS = 187;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || IGNORE_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function collectAppSourceFiles(root) {
  const out = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (CODE_EXTS.has(extname(entry.name))) out.push(join(root, entry.name));
  }
  for (const dirRel of APP_SOURCE_DIRS) {
    const dirAbs = join(root, dirRel);
    if (!existsSync(dirAbs)) continue;
    for (const file of walk(dirAbs)) {
      if (CODE_EXTS.has(extname(file))) out.push(file);
    }
  }
  return out;
}

function scriptKindFor(filePath) {
  const ext = extname(filePath);
  if (ext === '.tsx') return ts.ScriptKind.TSX;
  if (ext === '.ts') return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

function extractModuleSpecifiers(relPath, sourceText) {
  const sf = ts.createSourceFile(relPath, sourceText, ts.ScriptTarget.Latest, false, scriptKindFor(relPath));
  const specifiers = [];

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments.length > 0
      && ts.isStringLiteralLike(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    } else if (
      ts.isImportTypeNode(node)
      && ts.isLiteralTypeNode(node.argument)
      && ts.isStringLiteralLike(node.argument.literal)
    ) {
      specifiers.push(node.argument.literal.text);
    } else if (ts.isExternalModuleReference(node) && ts.isStringLiteralLike(node.expression)) {
      specifiers.push(node.expression.text);
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return specifiers;
}

function resolveImport(root, fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), spec);
  const candidates = [
    base,
    base + '.ts', base + '.tsx', base + '.js', base + '.mjs', base + '.cjs',
    base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'), base.replace(/\.js$/, '.mjs'),
    join(base, 'index.ts'), join(base, 'index.tsx'), join(base, 'index.js'),
    join(base, 'index.mjs'), join(base, 'index.cjs'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return relative(root, candidate).replace(/\\/g, '/');
    }
  }
  return null;
}

function stripCssCommentsPreserveLines(cssText) {
  return cssText.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\r\n]/g, ' '));
}

function findCircularSccs(nodes, graph) {
  let index = 0;
  const indices = new Map();
  const lowlink = new Map();
  const onStack = new Set();
  const stack = [];
  const cycles = [];

  function strongConnect(v) {
    indices.set(v, index);
    lowlink.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of graph.get(v) || []) {
      if (!nodes.has(w)) continue;
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v), lowlink.get(w)));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const scc = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        scc.push(w);
      } while (w !== v);
      if (scc.length > 1) cycles.push(scc.sort());
    }
  }

  for (const node of nodes) {
    if (!indices.has(node)) strongConnect(node);
  }
  return cycles;
}

export function auditArchitecture(root = resolve(dirname(fileURLToPath(import.meta.url)), '..')) {
  const appFiles = collectAppSourceFiles(root);
  const appSet = new Set(appFiles.map(file => relative(root, file).replace(/\\/g, '/')));
  const graph = new Map();

  const forbiddenLayerViolations = [];
  const legacyServicesToComponentTs = [];

  for (const file of appFiles) {
    const rel = relative(root, file).replace(/\\/g, '/');
    const deps = new Set();
    graph.set(rel, deps);
    const text = readFileSync(file, 'utf8');
    for (const spec of extractModuleSpecifiers(rel, text)) {
      const target = resolveImport(root, file, spec);
      if (!target || !appSet.has(target)) continue;
      deps.add(target);
    }

    for (const dep of deps) {
      if (rel.startsWith('types/') && !dep.startsWith('types/')) {
        forbiddenLayerViolations.push({ rule: 'types -> non-types', from: rel, to: dep });
      }
      if (
        rel.startsWith('utils/')
        && (dep.startsWith('services/') || dep.startsWith('stores/') || dep.startsWith('hooks/') || dep.startsWith('components/'))
      ) {
        forbiddenLayerViolations.push({ rule: 'utils -> upper-layer', from: rel, to: dep });
      }
      if (rel.startsWith('stores/') && (dep.startsWith('hooks/') || dep.startsWith('components/'))) {
        forbiddenLayerViolations.push({ rule: 'stores -> hooks/components', from: rel, to: dep });
      }
      if (rel.startsWith('services/') && dep.startsWith('hooks/')) {
        forbiddenLayerViolations.push({ rule: 'services -> hooks', from: rel, to: dep });
      }
      if (rel.startsWith('hooks/') && dep.startsWith('components/')) {
        forbiddenLayerViolations.push({ rule: 'hooks -> components', from: rel, to: dep });
      }
      if (rel.startsWith('services/') && dep.startsWith('components/')) {
        if (dep.endsWith('.tsx')) {
          forbiddenLayerViolations.push({ rule: 'services -> components/*.tsx', from: rel, to: dep });
        } else {
          legacyServicesToComponentTs.push({ from: rel, to: dep });
        }
      }
    }
  }

  const cycles = findCircularSccs(appSet, graph);

  const styleDir = join(root, 'styles');
  const lightThemeStyleViolations = [];
  if (existsSync(styleDir)) {
    for (const file of walk(styleDir)) {
      if (extname(file) !== '.css') continue;
      const rel = relative(root, file).replace(/\\/g, '/');
      const stripped = stripCssCommentsPreserveLines(readFileSync(file, 'utf8'));
      const lines = stripped.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/data-theme\s*=\s*['"]?light['"]?|prefers-color-scheme:\s*light/i.test(line)) {
          lightThemeStyleViolations.push({ file: rel, line: idx + 1, text: line.trim() });
        }
      });
    }
  }

  const ok =
    cycles.length === 0
    && forbiddenLayerViolations.length === 0
    && legacyServicesToComponentTs.length <= MAX_LEGACY_SERVICES_TO_COMPONENT_TS
    && lightThemeStyleViolations.length === 0;

  return {
    ok,
    appSourceFiles: appFiles.length,
    cycles,
    forbiddenLayerViolations,
    legacyServicesToComponentTsCount: legacyServicesToComponentTs.length,
    legacyServicesToComponentTsCeiling: MAX_LEGACY_SERVICES_TO_COMPONENT_TS,
    lightThemeStyleViolations,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = auditArchitecture();
  if (!result.ok) {
    console.error('Architecture guardrails FAILED:');
    if (result.cycles.length) {
      console.error(`- Circular dependency groups (${result.cycles.length}):`);
      for (const cycle of result.cycles) console.error('  *', cycle.join(' <-> '));
    }
    if (result.forbiddenLayerViolations.length) {
      console.error(`- Forbidden layer violations (${result.forbiddenLayerViolations.length}):`);
      for (const v of result.forbiddenLayerViolations) console.error(`  * [${v.rule}] ${v.from} -> ${v.to}`);
    }
    if (result.legacyServicesToComponentTsCount > result.legacyServicesToComponentTsCeiling) {
      console.error(`- services -> components/**/*.ts count (${result.legacyServicesToComponentTsCount}) exceeded ratchet ceiling (${result.legacyServicesToComponentTsCeiling}).`);
    }
    if (result.lightThemeStyleViolations.length) {
      console.error(`- Dark-only style regressions (${result.lightThemeStyleViolations.length}):`);
      for (const v of result.lightThemeStyleViolations) console.error(`  * ${v.file}:${v.line}: ${v.text}`);
    }
    process.exit(1);
  }
  console.log(
    `Architecture guardrails OK: ${result.appSourceFiles} modules, 0 cycles, 0 forbidden layer violations, `
    + `services->components/*.ts=${result.legacyServicesToComponentTsCount}/${result.legacyServicesToComponentTsCeiling}, 0 light-theme style regressions.`,
  );
}
