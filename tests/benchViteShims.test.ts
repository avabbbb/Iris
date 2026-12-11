// scripts/measure-agent-prompt.mjs 与 bench-agent.mjs 在 Node 下打包真实内核：import.meta.glob 必须在打包时展开，
// 否则 agentSkillCatalog 报 "import.meta.glob is not a function"（2026-12-10 修）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-ignore 纯 JS 脚本模块；有无类型声明取决于 tsconfig 的 allowJs，两种情况都不报错
import { expandBraces, inlineImportMetaGlob, resolveGlob } from '../scripts/bench/esbuild-vite-shims.mjs';

describe('esbuild vite shims for the Node bench / measure scripts', () => {
  it('expands braces and resolves globs with Vite-style relative keys', () => {
    expect(expandBraces('a/*.{md,txt}')).toEqual(['a/*.md', 'a/*.txt']);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-glob-'));
    fs.mkdirSync(path.join(dir, 'skills', 'one', 'references'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'skills', 'one', 'SKILL.md'), '# one');
    fs.writeFileSync(path.join(dir, 'skills', 'one', 'references', 'a.txt'), 'ref');
    fs.writeFileSync(path.join(dir, 'skills', 'one', 'references', 'b.png'), 'bin');
    const src = path.join(dir, 'src');
    expect([...resolveGlob(src, ['../skills/*/SKILL.md']).keys()]).toEqual(['../skills/one/SKILL.md']);
    expect([...resolveGlob(src, ['../skills/*/references/**/*.{md,txt}']).keys()]).toEqual(['../skills/one/references/a.txt']);

    const code = [
      "const eager = import.meta.glob('../skills/*/SKILL.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;",
      "const lazy = import.meta.glob([\n  '../skills/*/references/**/*.{md,txt}',\n], { query: '?raw', import: 'default' });",
    ].join('\n');
    const out = inlineImportMetaGlob(code, src);
    expect(out).not.toContain('import.meta.glob');
    expect(out).toContain('"../skills/one/SKILL.md": "# one"');
    expect(out).toContain('"../skills/one/references/a.txt": () => Promise.resolve("ref")');
    expect(out).not.toContain('b.png');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('inlines the real skill catalog globs', () => {
    const file = path.resolve(__dirname, '../services/agentSkillCatalog.ts');
    const out = inlineImportMetaGlob(fs.readFileSync(file, 'utf8'), path.dirname(file));
    expect(out).not.toContain('import.meta.glob(');
    expect(out).toMatch(/"\.\.\/\.agents\/skills\/[^"]+\/SKILL\.md": "/);
  });
});
