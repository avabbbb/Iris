// 连接页「让你的 Agent 接入 Iris」提示词：只能提到仓库里真实存在的 CLI 命令、参数和 npm 脚本。
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMMAND_REGISTRY } from '../tools/iris/core.js';
import { LINK_CLI_COMMANDS, linkCommandFromArgv } from '../tools/iris/link/agent-commands.js';
import { buildAgentHandoffPrompt, creativeAppList, creativeAppSteps, IRIS_SKILL_PATHS } from '../components/agent/agentHandoffPrompt';

const root = resolve(__dirname, '..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
const cliSource = readFileSync(resolve(root, 'tools/iris/cli.js'), 'utf8');
const kebab = (name: string) => name.replace(/([A-Z])/g, '-$1').toLowerCase();

/** Flags cli.js handles itself for every command (verified in its source below). */
const GLOBAL_FLAGS = new Set(['json', 'idempotency-key', 'pretty']);
/** Flags cli.js handles for one command only (direct file import / export). */
const COMMAND_FLAGS: Record<string, string[]> = { 'workflow.media.import': ['file'], 'workflow.export': ['output'] };

function variants() {
  const base = { origin: 'https://iris.avabbbb.com', projectId: 'grp_1', projectTitle: '示例项目', canvasId: 'canvas_1', canvasTitle: '画布 1' };
  return [
    buildAgentHandoffPrompt({ ...base, hosted: false, language: 'zho' }),
    buildAgentHandoffPrompt({ ...base, hosted: true, language: 'zho' }),
    buildAgentHandoffPrompt({ ...base, hosted: false, language: 'en' }),
    buildAgentHandoffPrompt({ ...base, hosted: true, language: 'en' }),
    buildAgentHandoffPrompt({ origin: 'http://127.0.0.1:37522', hosted: false }),
  ];
}

function cliInvocations(prompt: string) {
  return [...prompt.matchAll(/npm run iris:cli -- ([^\n]+)/g)].map(match => match[1].trim().split(/\s+/));
}

describe('agent handoff prompt', () => {
  it('only mentions Iris CLI commands and flags that exist', () => {
    expect(cliSource).toMatch(/routingCommand === 'ensure'/);
    expect(cliSource).toMatch(/args\.file \|\| args\.filePath/);
    expect(cliSource).toMatch(/args\.output \|\| args\.out/);
    expect(cliSource).toMatch(/idempotency-key/);
    let checked = 0;
    for (const prompt of variants()) {
      for (const tokens of cliInvocations(prompt)) {
        checked += 1;
        const link = linkCommandFromArgv(tokens);
        let command: string;
        let allowed: Set<string>;
        if (link) {
          command = link.command;
          allowed = new Set([...Object.keys(LINK_CLI_COMMANDS[command].args).map(kebab), ...GLOBAL_FLAGS]);
        } else if (tokens[0] === 'ensure') {
          command = 'ensure';
          allowed = new Set(GLOBAL_FLAGS);
        } else {
          command = tokens[0];
          expect(COMMAND_REGISTRY[command], `unknown CLI command in prompt: ${command}`).toBeTruthy();
          allowed = new Set([...Object.keys(COMMAND_REGISTRY[command].args ?? {}).map(kebab), ...GLOBAL_FLAGS, ...(COMMAND_FLAGS[command] ?? [])]);
        }
        for (const token of tokens.filter(entry => entry.startsWith('--'))) {
          const flag = token.slice(2).replace(/[^a-z0-9-]+$/, '');
          expect(allowed.has(flag), `${command} has no flag --${flag}`).toBe(true);
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('only mentions npm scripts that exist and the skill pack that is in the repo', () => {
    for (const prompt of variants()) {
      for (const match of prompt.matchAll(/npm run ([a-z0-9:-]+)/g)) expect(pkg.scripts[match[1]], `missing npm script ${match[1]}`).toBeTruthy();
    }
    for (const path of IRIS_SKILL_PATHS) expect(existsSync(resolve(root, path))).toBe(true);
  });

  it('names the current project and canvas, the rules, and every agent in one prompt', () => {
    const prompt = buildAgentHandoffPrompt({ hosted: false, origin: 'http://127.0.0.1:37522', projectId: 'grp_9', projectTitle: '春促', canvasId: 'cv_9', canvasTitle: '画布 2' });
    expect(prompt).toContain('项目 id grp_9');
    expect(prompt).toContain('画布 id cv_9');
    expect(prompt).toContain('--project-id cv_9');
    expect(prompt).toMatch(/付费生成.*确认/);
    for (const name of ['Codex', 'Claude Code', 'WorkBuddy', 'DeepSeek Harness']) expect(prompt).toContain(name);
    expect(prompt).toContain('skills/iris/SKILL.md');
    // 主线新增的「外部 Agent 做成后一键存成 Skill」：提示词告诉 Agent 这条路，并要求总结里不带路径 / 密钥。
    expect(prompt).toContain('存成 Skill');
    expect(buildAgentHandoffPrompt({ hosted: false, origin: 'x', language: 'en' })).toContain('Save as Skill');
  });

  it('switches to Iris Link on the hosted page', () => {
    const prompt = buildAgentHandoffPrompt({ hosted: true, origin: 'https://iris.avabbbb.com' });
    expect(prompt).toContain('login web --open --url https://iris.avabbbb.com');
    expect(prompt).not.toContain('iris:cli -- ensure');
  });

  it('carries the creative app steps as an optional section', () => {
    const prompt = buildAgentHandoffPrompt({ hosted: false, origin: 'x' });
    for (const app of creativeAppList()) expect(prompt).toContain(app.label);
    expect(prompt).toContain('剪映积分');
    expect(buildAgentHandoffPrompt({ hosted: false, origin: 'x', includeCreativeApps: false })).not.toContain('剪映积分');
    expect(creativeAppSteps(creativeAppList()[0])).toMatch(/^DaVinci Resolve/);
  });
});
