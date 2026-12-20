// 外部 Agent 委派（BYOA）启动参数（2026-12-10）：
// - codex 加 `--sandbox workspace-write`，才能往授权目录（-C）里写产物；
// - claude 的 --print + stream-json 必须带 --verbose（2.1.337 缺了直接报错退出），acceptEdits 让它不用人点就能写文件；
// - 标准输入关掉（stdio[0] = 'ignore'），否则 codex 会一直等输入结束、最后超时。
// 本地访问 P0（2026-12-20）：只认 grantId + Runtime 签发的一次性批准凭证；claude 另加 --disallowedTools Bash WebFetch WebSearch，
// 让它只能在授权文件夹（cwd）里改文件，不能经 shell / 联网逃出授权目录。
import { spawn, type SpawnOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { delegateToExternalAgent } from '../agent/external-agent-bridge.js';
import { FolderGrantStore } from '../agent/folder-grants.js';
import { ApprovalTokenStore } from '../agent/approval-tokens.js';

function approvedInput(input: { agent: string; prompt: string; timeoutMs: number }, dir: string) {
  const grants = new FolderGrantStore();
  const approvals = new ApprovalTokenStore();
  const grant = grants.issue({ path: dir, modes: ['write', 'exec'] });
  const body = { ...input, grantId: grant.id };
  return { body: { ...body, approvalToken: approvals.issue({ tool: 'local.delegate', args: body, grantId: grant.id }).token }, grants, approvals };
}

type Captured = { bin: string; argv: string[]; opts: SpawnOptions };

function fakeSpawn(captured: Captured[]) {
  return (bin: string, argv: string[], opts: SpawnOptions) => {
    captured.push({ bin, argv, opts });
    // 子进程如果去读标准输入：stdin 被关掉时立刻读到结束；没关就会一直挂着（由用例的时限兜住）。
    return spawn(process.execPath, [
      '-e',
      'process.stdin.resume(); process.stdin.on("end", () => { require("fs").writeFileSync(process.env.IRIS_OUTPUT_DIR + "/notes.md", "# ok\\n"); console.log(JSON.stringify({ type: "agent_message", message: "done" })); });',
    ], opts);
  };
}

describe('external agent bridge argv + stdio', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-byoa-argv-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('codex: exec --json --skip-git-repo-check --sandbox workspace-write -C <dir> <prompt>, stdin closed', async () => {
    const captured: Captured[] = [];
    const { body, grants, approvals } = approvedInput({ agent: 'codex', prompt: '写一份分镜说明', timeoutMs: 8000 }, dir);
    const result = await delegateToExternalAgent(body, { grants, approvals, spawnImpl: fakeSpawn(captured) });
    expect(captured).toHaveLength(1);
    const { bin, argv, opts } = captured[0];
    expect(bin).toBe('codex');
    expect(argv.slice(0, 7)).toEqual(['exec', '--json', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-C', fs.realpathSync(dir)]);
    expect(argv).toHaveLength(8);
    expect(argv[7]).toContain('写一份分镜说明');
    expect(argv[7]).toContain('Markdown (.md)/CSV');
    expect(opts.stdio).toEqual(['ignore', 'pipe', 'pipe']);
    expect(opts.shell).toBe(false);
    expect(result.ok).toBe(true);
    expect(result.protocol).toBe('codex-exec-jsonl');
    expect(result.artifacts.map(a => a.filename)).toEqual(['notes.md']);
  });

  it('claude: -p <prompt> --output-format stream-json --verbose --permission-mode acceptEdits --disallowedTools Bash WebFetch WebSearch, cwd = grant, stdin closed', async () => {
    const captured: Captured[] = [];
    const { body, grants, approvals } = approvedInput({ agent: 'claude', prompt: '整理成表格', timeoutMs: 8000 }, dir);
    const result = await delegateToExternalAgent(body, { grants, approvals, spawnImpl: fakeSpawn(captured) });
    expect(captured).toHaveLength(1);
    const { bin, argv, opts } = captured[0];
    expect(bin).toBe('claude');
    expect(argv[0]).toBe('-p');
    expect(argv[1]).toContain('整理成表格');
    expect(argv.slice(2)).toEqual(['--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', '--disallowedTools', 'Bash', 'WebFetch', 'WebSearch']);
    expect(opts.cwd).toBe(fs.realpathSync(dir));
    expect(opts.stdio).toEqual(['ignore', 'pipe', 'pipe']);
    expect(result.ok).toBe(true);
    expect(result.protocol).toBe('claude-print-stream-json');
  });
});
