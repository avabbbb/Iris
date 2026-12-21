// skills/iris-eval 只能提到仓库里真实存在的 npm 脚本、子命令、参数和文件；三份副本逐字一致；
// 结构按 Anthropic skill-creator 的要求（frontmatter、精简 SKILL.md、references 渐进披露、evals 文件）。
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const skillDir = resolve(root, 'skills/iris-eval');
const skill = readFileSync(join(skillDir, 'SKILL.md'), 'utf8');
const referenceFiles = readdirSync(join(skillDir, 'references')).filter(name => name.endsWith('.md'));
const references = Object.fromEntries(referenceFiles.map(name => [name, readFileSync(join(skillDir, 'references', name), 'utf8')]));
const texts = [skill, ...Object.values(references)];
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };

function tree(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (current: string) => {
    for (const name of readdirSync(current)) {
      const full = join(current, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.set(relative(dir, full), readFileSync(full, 'utf8').replace(/\r\n/g, '\n'));
    }
  };
  walk(dir);
  return out;
}

describe('iris-eval skill', () => {
  it('has skill-creator frontmatter: kebab-case name, a trigger-rich description under 1024 chars, no angle brackets', () => {
    const front = skill.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
    const keys = [...front.matchAll(/^([a-z-]+):/gm)].map(match => match[1]);
    expect(keys.every(key => ['name', 'description', 'license', 'allowed-tools', 'metadata', 'compatibility'].includes(key))).toBe(true);
    expect(front).toMatch(/^name: iris-eval$/m);
    const description = front.match(/^description: (.*)$/m)?.[1] ?? '';
    expect(description.length).toBeGreaterThan(200);
    expect(description.length).toBeLessThanOrEqual(1024);
    expect(description).not.toMatch(/[<>]/);
    expect(description).toMatch(/Use this skill whenever/);
    expect(description).toMatch(/Do NOT use/);
  });

  it('keeps SKILL.md lean and points at every reference file (progressive disclosure)', () => {
    expect(skill.split('\n').length).toBeLessThan(200);
    expect(referenceFiles.sort()).toEqual(['audit.md', 'checks-and-judges.md', 'creative-briefs.md', 'error-analysis.md', 'experiments.md', 'tasks-and-traces.md', 'token-efficiency.md']);
    for (const name of referenceFiles) expect(skill, `SKILL.md does not point at references/${name}`).toContain(`references/${name}`);
    // Reference files over ~60 lines open with a table of contents.
    for (const [name, text] of Object.entries(references)) if (text.split('\n').length > 60) expect(text, name).toMatch(/## Contents/);
  });

  it('the three copies are identical (.agents and .claude snapshot skills/)', () => {
    const canonical = tree(skillDir);
    for (const copy of ['.agents/skills/iris-eval', '.claude/skills/iris-eval']) expect(tree(resolve(root, copy)), copy).toEqual(canonical);
  });

  it('only names npm scripts that exist', () => {
    const scripts = texts.flatMap(text => [...text.matchAll(/npm run ([a-z0-9:-]+)/g)].map(match => match[1]));
    expect(scripts).toEqual(expect.arrayContaining(['eval:chat:estimate', 'eval:review', 'eval:review:seed', 'eval:experiment', 'eval:prefix-cache', 'eval:mutation', 'eval:coverage', 'eval:analyze']));
    for (const name of scripts) expect(pkg.scripts[name], `missing npm script ${name}`).toBeTruthy();
  });

  it('only names eval:review and eval:experiment subcommands the CLIs handle', () => {
    const cli = readFileSync(resolve(root, 'scripts/eval-review.mjs'), 'utf8');
    const table = cli.match(/const commands = \{([^}]*)\}/)?.[1] ?? '';
    const keys = new Set([...table.matchAll(/'?([a-z-]+)'?\s*(?::|,|$)/g)].map(match => match[1]));
    const used = texts.flatMap(text => [...text.matchAll(/npm run eval:review -- ([a-z-]+)/g)].map(match => match[1]));
    expect(used.length).toBeGreaterThan(5);
    for (const name of used) expect(keys.has(name), `eval:review has no subcommand ${name}`).toBe(true);
    const experiment = readFileSync(resolve(root, 'scripts/eval-experiment.mjs'), 'utf8');
    for (const text of texts) {
      for (const match of text.matchAll(/npm run eval:experiment -- ([a-z|]+)/g)) {
        for (const sub of match[1].split('|')) expect(experiment, `eval:experiment ${sub}`).toContain(`'${sub}'`);
      }
    }
  });

  it('only names script and source paths that exist', () => {
    const paths = new Set<string>();
    for (const text of texts) {
      for (const match of text.matchAll(/`((?:scripts|types|eval|docs|skills|third_party)\/[^`\s]+)`/g)) paths.add(match[1]);
      for (const match of text.matchAll(/node (scripts\/[\w./-]+)/g)) paths.add(match[1]);
    }
    expect(paths.size).toBeGreaterThan(10);
    for (const path of paths) {
      // eval/review-data/ is the gitignored local store: its directory, not its files, must be configured.
      if (path.startsWith('eval/review-data')) continue;
      // A glob (eval/tasks/chat/*.json) names a directory that must exist.
      const concrete = path.includes('*') ? path.slice(0, path.indexOf('*')) : path;
      expect(existsSync(resolve(root, concrete)), `missing path ${path}`).toBe(true);
    }
    for (const name of referenceFiles) expect(existsSync(join(skillDir, 'references', name))).toBe(true);
    expect(readFileSync(resolve(root, 'eval/review/store.mjs'), 'utf8')).toContain("'patterns.json'");
    expect(readFileSync(resolve(root, 'eval/review/trace.mjs'), 'utf8')).toContain('chat?.expectedSkills');
  });

  it('names only eval-chat flags the script reads', () => {
    const source = readFileSync(resolve(root, 'scripts/eval-chat.mjs'), 'utf8');
    // Ablation switches (--skills, --tool-loading, …) are read through resolveSwitches(args) from eval/lib/ablation.mjs.
    const ablation = readFileSync(resolve(root, 'eval/lib/ablation.mjs'), 'utf8');
    const flags = new Set<string>();
    for (const text of texts) {
      for (const match of text.matchAll(/scripts\/eval-chat\.mjs ([^`\n]+)/g)) for (const flag of match[1].matchAll(/--([a-z-]+)/g)) flags.add(flag[1]);
      for (const match of text.matchAll(/`--([a-z-]+)(?: [^`]*)?`/g)) if (/budget|tool-loading|tasks-file|traces/.test(match[1])) flags.add(match[1]);
    }
    expect(flags.size).toBeGreaterThan(4);
    for (const flag of flags) {
      if (ablation.includes(`flag: '${flag}'`)) { expect(source, `--${flag}`).toContain('resolveSwitches({ args'); continue; }
      expect(source, `--${flag}`).toMatch(new RegExp(`args(?:\\.${flag}\\b|\\['${flag}'\\])`));
    }
  });

  it('describes what exists: verdict states, workbench tabs, gate verdicts, experiment config keys', () => {
    const all = texts.join('\n');
    for (const state of ['pass', 'fail', 'unknown', 'blocked', 'pending']) expect(skill).toContain(state);
    expect(skill).toContain('未完成评测');
    expect(readFileSync(resolve(root, 'eval/lib/verdict.mjs'), 'utf8')).toContain("['pass', 'fail', 'unknown', 'blocked', 'pending']");
    const workbench = readFileSync(resolve(root, 'components/evalReview/EvalReviewWorkbench.tsx'), 'utf8');
    for (const tab of ['队列', '轨迹', '进度', '分析', '实验', '生成']) {
      expect(skill).toContain(tab);
      expect(workbench).toContain(`'${tab}'`);
    }
    const gate = readFileSync(resolve(root, 'eval/lib/quality-gate.mjs'), 'utf8');
    for (const label of ['有效优化', '质量换成本', '成本换质量', '没有结论', '不算优化']) {
      expect(references['experiments.md']).toContain(label);
      expect(gate).toContain(label);
    }
    const config = JSON.parse(readFileSync(resolve(root, 'eval/experiments/phase1-pilot.json'), 'utf8'));
    expect(config.gate.epsilon).toBe(0.05);
    for (const key of ['gate.baseline', 'gate.epsilon', 'gate.lock.json', 'attention']) expect(all).toContain(key);
    // Vendor numbers are labelled as such wherever they appear.
    expect(references['token-efficiency.md']).toMatch(/0\.111[\s\S]{0,40}|vendor numbers, not verified/);
    expect(references['token-efficiency.md']).toContain('vendor numbers, not verified');
    expect(skill).toContain('vendor-reported');
  });

  it('ships skill-creator eval files: task prompts with expectations and balanced trigger queries', () => {
    const evals = JSON.parse(readFileSync(join(skillDir, 'evals', 'evals.json'), 'utf8'));
    expect(evals.skill_name).toBe('iris-eval');
    expect(evals.evals.length).toBeGreaterThanOrEqual(3);
    for (const entry of evals.evals) {
      expect(Number.isInteger(entry.id)).toBe(true);
      expect(entry.prompt.length).toBeGreaterThan(10);
      expect(entry.expectations.length).toBeGreaterThan(1);
    }
    const triggers = JSON.parse(readFileSync(join(skillDir, 'evals', 'trigger-queries.json'), 'utf8'));
    const yes = triggers.queries.filter((query: { should_trigger: boolean }) => query.should_trigger).length;
    const no = triggers.queries.length - yes;
    expect(yes).toBeGreaterThanOrEqual(8);
    expect(no).toBeGreaterThanOrEqual(8);
    expect(triggers.note).toMatch(/Not run yet/);
  });

  it('keeps the Apache-2.0 attribution', () => {
    expect(skill).toContain('github.com/ai-evals-course/evals-skills');
    expect(skill).toContain('Apache-2.0');
    expect(existsSync(resolve(root, 'third_party/evals-skills/LICENSE'))).toBe(true);
  });
});
