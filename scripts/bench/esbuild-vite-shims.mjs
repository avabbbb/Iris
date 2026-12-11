// Node 侧打包真实 Agent 内核时用的 esbuild 插件：补上 Vite 才有的两个能力。
// - `?raw` 导入：按文本读入；
// - `import.meta.glob(patterns, { eager, query: '?raw', import: 'default' })`：在打包时展开成对象字面量
//   （eager → 文件内容；非 eager → () => Promise.resolve(内容)）。agentSkillCatalog.ts 靠它读 .agents/skills。
// scripts/measure-agent-prompt.mjs 与 scripts/bench-agent.mjs 共用，保证两者同一份打包口径。
import fs from 'node:fs';
import path from 'node:path';

/** '{a,b}' 花括号展开（只处理一层，够 import.meta.glob 用）。 */
export function expandBraces(pattern) {
  const match = /\{([^{}]*)\}/.exec(pattern);
  if (!match) return [pattern];
  return match[1].split(',').flatMap(part => expandBraces(pattern.slice(0, match.index) + part + pattern.slice(match.index + match[0].length)));
}

/** 解析 glob 第一个参数（字符串或字符串数组字面量）。 */
function parsePatterns(source) {
  const text = source.trim();
  if (text.startsWith('[')) return [...text.matchAll(/(['"`])((?:(?!\1).)*)\1/g)].map(m => m[2]);
  const single = /^(['"`])((?:(?!\1).)*)\1$/.exec(text);
  return single ? [single[2]] : null;
}

/** 在 importer 目录下展开 glob；返回 Vite 同款键（相对 importer、以 ./ 或 ../ 开头）→ 绝对路径，按键排序。 */
export function resolveGlob(importerDir, patterns) {
  const out = new Map();
  for (const raw of patterns) {
    const negative = raw.startsWith('!');
    for (const pattern of expandBraces(negative ? raw.slice(1) : raw)) {
      for (const hit of fs.globSync(pattern, { cwd: importerDir })) {
        const abs = path.resolve(importerDir, hit);
        if (!fs.statSync(abs).isFile()) continue;
        let key = path.relative(importerDir, abs).split(path.sep).join('/');
        if (!key.startsWith('.')) key = './' + key;
        if (negative) out.delete(key); else out.set(key, abs);
      }
    }
  }
  return new Map([...out.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

/** 把源码里的 import.meta.glob(...) 调用换成对象字面量。只认识字面量参数（项目里的用法都是）。 */
export function inlineImportMetaGlob(code, importerDir) {
  const marker = 'import.meta.glob(';
  let out = '';
  let cursor = 0;
  for (;;) {
    const start = code.indexOf(marker, cursor);
    if (start < 0) break;
    // 找到配对的右括号（参数里只有字符串 / 数组 / 对象字面量，不含括号字符串时按深度数即可）。
    let depth = 0;
    let end = -1;
    let quote = null;
    for (let i = start + marker.length - 1; i < code.length; i += 1) {
      const ch = code[i];
      if (quote) { if (ch === '\\') i += 1; else if (ch === quote) quote = null; continue; }
      if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
      if (ch === '(' || ch === '[' || ch === '{') depth += 1;
      else if (ch === ')' || ch === ']' || ch === '}') { depth -= 1; if (depth === 0) { end = i; break; } }
    }
    if (end < 0) throw new Error('import.meta.glob: 找不到右括号');
    const args = code.slice(start + marker.length, end);
    // 第一个参数到顶层逗号为止。
    let split = -1;
    depth = 0; quote = null;
    for (let i = 0; i < args.length; i += 1) {
      const ch = args[i];
      if (quote) { if (ch === '\\') i += 1; else if (ch === quote) quote = null; continue; }
      if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
      if (ch === '[' || ch === '{' || ch === '(') depth += 1;
      else if (ch === ']' || ch === '}' || ch === ')') depth -= 1;
      else if (ch === ',' && depth === 0) { split = i; break; }
    }
    const patterns = parsePatterns(split < 0 ? args : args.slice(0, split));
    if (!patterns) throw new Error('import.meta.glob: 只支持字面量参数');
    const options = split < 0 ? '' : args.slice(split + 1);
    const eager = /eager\s*:\s*true/.test(options);
    const entries = [...resolveGlob(importerDir, patterns)].map(([key, abs]) => {
      const content = JSON.stringify(fs.readFileSync(abs, 'utf8'));
      return `${JSON.stringify(key)}: ${eager ? content : `() => Promise.resolve(${content})`}`;
    });
    out += code.slice(cursor, start) + `({${entries.join(',\n')}})`;
    cursor = end + 1;
  }
  return out + code.slice(cursor);
}

export function viteShimPlugins() {
  return [
    {
      // Vite 的 ?raw 导入：按文本读入
      name: 'vite-raw',
      setup(b) {
        b.onResolve({ filter: /\?raw$/ }, a => ({ path: path.resolve(a.resolveDir, a.path.replace(/\?raw$/, '')), namespace: 'raw' }));
        b.onLoad({ filter: /.*/, namespace: 'raw' }, a => ({ contents: fs.readFileSync(a.path, 'utf8'), loader: 'text' }));
      },
    },
    {
      // Vite 的 import.meta.glob：打包时展开（Node 下 import.meta.glob 不存在，会报 "is not a function"）。
      name: 'vite-glob',
      setup(b) {
        b.onLoad({ filter: /\.(?:ts|tsx|js|mjs)$/ }, a => {
          if (a.path.includes(`${path.sep}node_modules${path.sep}`)) return undefined;
          const code = fs.readFileSync(a.path, 'utf8');
          if (!code.includes('import.meta.glob(')) return undefined;
          const ext = path.extname(a.path).slice(1);
          return { contents: inlineImportMetaGlob(code, path.dirname(a.path)), loader: ext === 'mjs' ? 'js' : ext, resolveDir: path.dirname(a.path) };
        });
      },
    },
  ];
}
