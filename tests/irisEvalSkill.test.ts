// skills/iris-eval/SKILL.md 只能提到仓库里真实存在的 npm 脚本、脚本路径和文件。
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const skill = readFileSync(resolve(root, 'skills/iris-eval/SKILL.md'), 'utf8');
const audit = readFileSync(resolve(root, 'skills/iris-eval/references/audit.md'), 'utf8');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };

describe('iris-eval skill', () => {
  it('only names npm scripts that exist', () => {
    const scripts = [...skill.matchAll(/npm run ([a-z0-9:-]+)/g)].map(match => match[1]);
    expect(scripts).toEqual(expect.arrayContaining(['eval:chat:estimate', 'eval:review', 'eval:review:seed']));
    for (const name of scripts) expect(pkg.scripts[name], `missing npm script ${name}`).toBeTruthy();
  });

  it('only names eval:review subcommands the CLI handles', () => {
    const cli = readFileSync(resolve(root, 'scripts/eval-review.mjs'), 'utf8');
    const table = cli.match(/const commands = \{([^}]*)\}/)?.[1] ?? '';
    const keys = new Set([...table.matchAll(/'?([a-z-]+)'?\s*(?::|,|$)/g)].map(match => match[1]));
    const used = [...skill.matchAll(/npm run eval:review -- ([a-z-]+)/g)].map(match => match[1]);
    expect(used.length).toBeGreaterThan(2);
    for (const name of used) expect(keys.has(name), `eval:review has no subcommand ${name}`).toBe(true);
  });

  it('only names script and source paths that exist', () => {
    const paths = new Set<string>();
    for (const text of [skill, audit]) {
      for (const match of text.matchAll(/`((?:scripts|types|eval|docs|skills)\/[^`\s]+)`/g)) paths.add(match[1]);
      for (const match of text.matchAll(/node (scripts\/[\w./-]+)/g)) paths.add(match[1]);
    }
    expect(paths.size).toBeGreaterThan(3);
    for (const path of paths) {
      // eval/review-data/ is the gitignored local store: its directory, not its files, must be configured.
      if (path.startsWith('eval/review-data')) continue;
      expect(existsSync(resolve(root, path)), `missing path ${path}`).toBe(true);
    }
    expect(readFileSync(resolve(root, 'eval/review/store.mjs'), 'utf8')).toContain("'patterns.json'");
    expect(readFileSync(resolve(root, 'eval/review/trace.mjs'), 'utf8')).toContain('chat?.expectedSkills');
  });

  it('names only eval-chat flags the script reads', () => {
    const source = readFileSync(resolve(root, 'scripts/eval-chat.mjs'), 'utf8');
    // Ablation switches (--skills, --tool-loading, …) are read through resolveSwitches(args) from eval/lib/ablation.mjs.
    const ablation = readFileSync(resolve(root, 'eval/lib/ablation.mjs'), 'utf8');
    for (const match of skill.matchAll(/scripts\/eval-chat\.mjs ([^`\n]+)/g)) {
      for (const flag of match[1].matchAll(/--([a-z-]+)/g)) {
        if (ablation.includes(`flag: '${flag[1]}'`)) { expect(source, `--${flag[1]}`).toContain('resolveSwitches({ args'); continue; }
        expect(source, `--${flag[1]}`).toMatch(new RegExp(`args(?:\\.${flag[1]}\\b|\\['${flag[1]}'\\])`));
      }
    }
  });

  it('keeps the Apache-2.0 attribution', () => {
    expect(skill).toContain('github.com/ai-evals-course/evals-skills');
    expect(skill).toContain('Apache-2.0');
    expect(existsSync(resolve(root, 'third_party/evals-skills/LICENSE'))).toBe(true);
  });
});
