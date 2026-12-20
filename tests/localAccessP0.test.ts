// 本地访问 P0（2026-12-20）：文件夹授权、一次性批准凭证、受控执行拒绝伪造批准、工具可见性、审批分级、急停与审计。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FolderGrantStore } from '../agent/folder-grants.js';
import { ApprovalTokenStore, localActionArgsHash } from '../agent/approval-tokens.js';
import { LocalAuditLog } from '../agent/local-audit-log.js';
import { LocalAccessController } from '../agent/local-access.js';
import { LocalProcessTracker, runControlledLocalExec } from '../agent/local-exec-runner.js';
import { delegateToExternalAgent } from '../agent/external-agent-bridge.js';
import { getLocalAccessToolSpecs, LOCAL_ACCESS_TOOL_NAMES, getAgentToolSpecs } from '../tools/iris/agent-tools.js';
import { resolveToolApproval, toolApprovalFor } from '../services/agentToolPolicy';
import { createLocalAccessAgentTools } from '../services/localAccessAgentTools';
import { LocalApprovalBroker } from '../services/localApprovalBroker';

const NODE_RUNTIMES = { node: { installed: true, binary: process.execPath } };

let root: string;
let outside: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'iris-p0-grant-')));
  outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'iris-p0-outside-')));
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'top secret');
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
});

describe('folder grants', () => {
  it('issues a realpath grant with normalized modes and persists it', () => {
    const storePath = path.join(root, '.state', 'grants.json');
    const store = new FolderGrantStore({ storePath });
    const grant = store.issue({ path: root, modes: ['exec'] });
    expect(grant.path).toBe(root);
    expect(grant.modes).toEqual(['read', 'write', 'exec']);
    expect(new FolderGrantStore({ storePath }).get(grant.id)?.path).toBe(root);
  });

  it('rejects .., absolute escapes and symlink escapes', () => {
    const store = new FolderGrantStore();
    const grant = store.issue({ path: root, modes: ['read'] });
    expect(() => store.resolveInside(grant, '../x')).toThrow(expect.objectContaining({ code: 'PATH_OUTSIDE_AUTHORIZED_DIR' }));
    expect(() => store.resolveInside(grant, path.join(outside, 'secret.txt'))).toThrow(expect.objectContaining({ code: 'PATH_OUTSIDE_AUTHORIZED_DIR' }));
    fs.symlinkSync(outside, path.join(root, 'link'));
    expect(() => store.resolveInside(grant, 'link/secret.txt')).toThrow(expect.objectContaining({ code: 'PATH_OUTSIDE_AUTHORIZED_DIR' }));
    expect(() => store.resolveInside(grant, 'link/new/file.txt')).toThrow(expect.objectContaining({ code: 'PATH_OUTSIDE_AUTHORIZED_DIR' }));
    expect(() => store.resolveInside(grant, 'a\0b')).toThrow(expect.objectContaining({ code: 'PATH_INVALID' }));
    expect(store.resolveInside(grant, 'sub/new.txt')).toBe(path.join(root, 'sub', 'new.txt'));
  });

  it('expires, enforces modes, and refuses filesystem root', () => {
    let now = 1_000_000;
    const store = new FolderGrantStore({ now: () => now });
    const grant = store.issue({ path: root, modes: ['read'], ttlMs: 60_000 });
    expect(() => store.require(grant.id, 'write')).toThrow(expect.objectContaining({ code: 'GRANT_MODE_DENIED' }));
    expect(store.require(grant.id, 'read').id).toBe(grant.id);
    now += 60_001;
    expect(() => store.require(grant.id, 'read')).toThrow(expect.objectContaining({ code: 'GRANT_EXPIRED' }));
    expect(() => store.require('', 'read')).toThrow(expect.objectContaining({ code: 'GRANT_REQUIRED' }));
    expect(() => store.issue({ path: path.parse(root).root })).toThrow(expect.objectContaining({ code: 'GRANT_PATH_TOO_BROAD' }));
    expect(() => store.issue({ path: 'relative/dir' })).toThrow(expect.objectContaining({ code: 'GRANT_PATH_INVALID' }));
  });

  it('voids a grant whose folder was replaced by a symlink', () => {
    const store = new FolderGrantStore();
    const target = path.join(root, 'project');
    fs.mkdirSync(target);
    const grant = store.issue({ path: target, modes: ['read'] });
    fs.rmSync(target, { recursive: true });
    fs.symlinkSync(outside, target);
    expect(() => store.require(grant.id, 'read')).toThrow(expect.objectContaining({ code: 'GRANT_PATH_CHANGED' }));
    expect(store.get(grant.id)).toBeNull();
  });
});

describe('approval tokens', () => {
  const args = { runtime: 'node', args: ['-e', '1'] };

  it('is single-use and bound to tool + args + grant', () => {
    const store = new ApprovalTokenStore();
    const { token } = store.issue({ tool: 'local.exec', args, grantId: 'g1' });
    expect(store.consume({ token, tool: 'local.exec', args: { ...args, label: 'ignored', projectId: 'p' }, grantId: 'g1' }).argsHash)
      .toBe(localActionArgsHash('local.exec', args));
    expect(() => store.consume({ token, tool: 'local.exec', args, grantId: 'g1' })).toThrow(expect.objectContaining({ code: 'APPROVAL_TOKEN_USED' }));
  });

  it('expires after 60s', () => {
    let now = 0;
    const store = new ApprovalTokenStore({ now: () => now });
    const { token } = store.issue({ tool: 'local.exec', args, grantId: 'g1' });
    now = 60_001;
    expect(() => store.consume({ token, tool: 'local.exec', args, grantId: 'g1' })).toThrow(expect.objectContaining({ code: 'APPROVAL_TOKEN_EXPIRED' }));
  });

  it('rejects args / grant / tool mismatches and forged tokens', () => {
    const store = new ApprovalTokenStore();
    const issue = () => store.issue({ tool: 'local.exec', args, grantId: 'g1' }).token;
    expect(() => store.consume({ token: issue(), tool: 'local.exec', args: { ...args, args: ['-e', '2'] }, grantId: 'g1' })).toThrow(expect.objectContaining({ code: 'APPROVAL_TOKEN_MISMATCH' }));
    expect(() => store.consume({ token: issue(), tool: 'local.exec', args, grantId: 'g2' })).toThrow(expect.objectContaining({ code: 'APPROVAL_TOKEN_MISMATCH' }));
    expect(() => store.consume({ token: issue(), tool: 'local.delegate', args, grantId: 'g1' })).toThrow(expect.objectContaining({ code: 'APPROVAL_TOKEN_MISMATCH' }));
    const other = new ApprovalTokenStore();
    expect(() => other.consume({ token: issue(), tool: 'local.exec', args, grantId: 'g1' })).toThrow(expect.objectContaining({ code: 'APPROVAL_TOKEN_INVALID' }));
    const [payload] = issue().split('.');
    expect(() => store.consume({ token: `${payload}.AAAA`, tool: 'local.exec', args, grantId: 'g1' })).toThrow(expect.objectContaining({ code: 'APPROVAL_TOKEN_INVALID' }));
    expect(() => store.consume({ token: undefined, tool: 'local.exec', args, grantId: 'g1' })).toThrow(expect.objectContaining({ code: 'APPROVAL_TOKEN_REQUIRED' }));
  });
});

describe('controlled local exec runner', () => {
  const setup = () => {
    const grants = new FolderGrantStore();
    const approvals = new ApprovalTokenStore();
    const grant = grants.issue({ path: root, modes: ['exec'] });
    return { grants, approvals, grant };
  };
  const input = (grantId: string) => ({ runtime: 'node', args: ['-e', 'require("fs").writeFileSync("out.json", "{}")'], grantId });

  it('fails closed without grant/approval stores', async () => {
    await expect(runControlledLocalExec({ ...input('x'), approved: true })).rejects.toMatchObject({ code: 'LOCAL_ACCESS_NOT_CONFIGURED' });
  });

  it('rejects missing, self-reported and forged approvals, and raw authorizedDir', async () => {
    const { grants, approvals, grant } = setup();
    const opts = { grants, approvals, probedRuntimes: NODE_RUNTIMES };
    await expect(runControlledLocalExec({ ...input(grant.id), approved: true }, opts)).rejects.toMatchObject({ code: 'APPROVAL_TOKEN_REQUIRED', status: 403 });
    await expect(runControlledLocalExec({ ...input(grant.id), approvalToken: 'eyJmYWtlIjoxfQ.forged' }, opts)).rejects.toMatchObject({ code: 'APPROVAL_TOKEN_INVALID' });
    const forger = new ApprovalTokenStore();
    const forged = forger.issue({ tool: 'local.exec', args: input(grant.id), grantId: grant.id }).token;
    await expect(runControlledLocalExec({ ...input(grant.id), approvalToken: forged }, opts)).rejects.toMatchObject({ code: 'APPROVAL_TOKEN_INVALID' });
    await expect(runControlledLocalExec({ ...input(grant.id), authorizedDir: root, approved: true }, opts)).rejects.toMatchObject({ code: 'RAW_PATH_NOT_ALLOWED' });
    await expect(runControlledLocalExec({ ...input('grant_missing') }, opts)).rejects.toMatchObject({ code: 'GRANT_NOT_FOUND' });
    expect(fs.existsSync(path.join(root, 'out.json'))).toBe(false);
  });

  it('runs once with a valid token, then the token is spent', async () => {
    const { grants, approvals, grant } = setup();
    const opts = { grants, approvals, probedRuntimes: NODE_RUNTIMES };
    const body = input(grant.id);
    const { token } = approvals.issue({ tool: 'local.exec', args: body, grantId: grant.id });
    const result = await runControlledLocalExec({ ...body, approvalToken: token }, opts);
    expect(result.ok).toBe(true);
    expect(result.artifacts.map(a => a.filename)).toEqual(['out.json']);
    await expect(runControlledLocalExec({ ...body, approvalToken: token }, opts)).rejects.toMatchObject({ code: 'APPROVAL_TOKEN_USED' });
  });

  it('rejects args that escape through a symlink', async () => {
    const { grants, approvals, grant } = setup();
    fs.symlinkSync(outside, path.join(root, 'link'));
    const body = { runtime: 'node', args: ['link/secret.txt'], grantId: grant.id };
    const { token } = approvals.issue({ tool: 'local.exec', args: body, grantId: grant.id });
    await expect(runControlledLocalExec({ ...body, approvalToken: token }, { grants, approvals, probedRuntimes: NODE_RUNTIMES }))
      .rejects.toMatchObject({ code: 'PATH_OUTSIDE_AUTHORIZED_DIR' });
  });

  it('delegation needs write+exec grant and a token; claude is denied Bash / network tools', async () => {
    const grants = new FolderGrantStore();
    const approvals = new ApprovalTokenStore();
    const readOnly = grants.issue({ path: root, modes: ['read'] });
    await expect(delegateToExternalAgent({ agent: 'claude', prompt: 'x', grantId: readOnly.id }, { grants, approvals }))
      .rejects.toMatchObject({ code: 'GRANT_MODE_DENIED' });
    const grant = grants.issue({ path: root, modes: ['write', 'exec'] });
    let captured: string[] = [];
    const body = { agent: 'claude', prompt: '整理', grantId: grant.id, timeoutMs: 8000 };
    const { token } = approvals.issue({ tool: 'local.delegate', args: body, grantId: grant.id });
    await delegateToExternalAgent({ ...body, approvalToken: token }, {
      grants,
      approvals,
      spawnImpl: (_bin: string, argv: string[], opts: Record<string, unknown>) => {
        captured = argv;
        return spawn(process.execPath, ['-e', 'console.log(JSON.stringify({type:"result",result:"ok"}))'], opts);
      },
    });
    expect(captured.slice(-4)).toEqual(['--disallowedTools', 'Bash', 'WebFetch', 'WebSearch']);
    expect(captured[1]).toContain('Work only inside the current working directory');
  });
});

describe('local access controller: fs, channels, audit, kill switch', () => {
  // 加固后：launcher = 持有启动器密钥的 Tauri Rust 进程（原生确认后才申请写/执行凭证）。
  const SECRET = 'r'.repeat(64);
  const launcher = { channel: 'launcher', launcherSecret: SECRET };
  const webPage = { channel: 'browser', origin: 'https://iris.avabbbb.com', loopbackOrigin: false };

  it('only the launcher issues grants; approvals refused for https pages', () => {
    const ctrl = new LocalAccessController({ launcherSecret: SECRET });
    expect(() => ctrl.issueGrant({ path: root, modes: ['read'] }, webPage)).toThrow(expect.objectContaining({ code: 'GRANT_ISSUE_FORBIDDEN' }));
    const grant = ctrl.issueGrant({ path: root, modes: ['write'] }, launcher);
    expect(() => ctrl.issueApproval({ tool: 'local.fs.write', args: {}, grantId: grant.id }, webPage)).toThrow(expect.objectContaining({ code: 'APPROVAL_ISSUE_FORBIDDEN' }));
    expect(() => ctrl.issueApproval({ nativeConfirmed: true, tool: 'local.exec', args: {}, grantId: grant.id }, launcher)).toThrow(expect.objectContaining({ code: 'GRANT_MODE_DENIED' }));
    // 加固：loopback 开发页只在开发模式下能签。
    const loopbackPage = { channel: 'browser', origin: 'http://127.0.0.1:5173', loopbackOrigin: true };
    expect(() => ctrl.issueApproval({ tool: 'local.fs.write', args: {}, grantId: grant.id }, loopbackPage)).toThrow(expect.objectContaining({ code: 'APPROVAL_ISSUE_FORBIDDEN' }));
    const dev = new LocalAccessController({ devMode: true });
    const devGrant = dev.issueGrant({ path: root, modes: ['write'] }, { channel: 'launcher' });
    expect(dev.issueApproval({ tool: 'local.fs.write', args: {}, grantId: devGrant.id }, loopbackPage)).toMatchObject({ devOnly: true, nativeConfirmed: false });
  });

  it('online web pages cannot read, write or execute even with a valid grant; desktop WebView can read', async () => {
    const ctrl = new LocalAccessController({ launcherSecret: SECRET });
    const grant = ctrl.issueGrant({ path: root, modes: ['exec'] }, launcher);
    expect(() => ctrl.fsList({ grantId: grant.id }, webPage)).toThrow(expect.objectContaining({ code: 'LOCAL_ACCESS_ORIGIN_FORBIDDEN' }));
    expect(() => ctrl.fsWrite({ grantId: grant.id, path: 'x', content: '' }, webPage)).toThrow(expect.objectContaining({ code: 'LOCAL_ACCESS_ORIGIN_FORBIDDEN' }));
    await expect(ctrl.runExec({ runtime: 'node', args: [], grantId: grant.id }, webPage)).rejects.toMatchObject({ code: 'LOCAL_ACCESS_ORIGIN_FORBIDDEN' });
    await expect(ctrl.delegate({ agent: 'codex', prompt: 'x', grantId: grant.id }, webPage)).rejects.toMatchObject({ code: 'LOCAL_ACCESS_ORIGIN_FORBIDDEN' });
    const desktop = { channel: 'browser', origin: 'tauri://localhost', appOrigin: true };
    expect(ctrl.fsList({ grantId: grant.id }, desktop).ok).toBe(true);
    expect(() => ctrl.issueApproval({ tool: 'local.exec', args: {}, grantId: grant.id }, desktop)).toThrow(expect.objectContaining({ code: 'APPROVAL_ISSUE_FORBIDDEN' }));
  });

  it('reads / lists inside the grant, writes only with a matching token, and blocks symlink escape', () => {
    const ctrl = new LocalAccessController({ launcherSecret: SECRET });
    const grant = ctrl.issueGrant({ path: root, modes: ['write'] }, launcher);
    fs.writeFileSync(path.join(root, 'a.txt'), 'hello');
    fs.symlinkSync(outside, path.join(root, 'link'));
    expect(ctrl.fsList({ grantId: grant.id }, launcher).entries.map((e: { name: string }) => e.name)).toEqual(['a.txt', 'link']);
    expect(ctrl.fsRead({ grantId: grant.id, path: 'a.txt' }, launcher).content).toBe('hello');
    expect(() => ctrl.fsRead({ grantId: grant.id, path: 'link/secret.txt' }, launcher)).toThrow(expect.objectContaining({ code: 'PATH_OUTSIDE_AUTHORIZED_DIR' }));
    const body = { grantId: grant.id, path: 'notes/out.md', content: '# hi' };
    expect(() => ctrl.fsWrite(body, launcher)).toThrow(expect.objectContaining({ code: 'APPROVAL_TOKEN_REQUIRED' }));
    const { token } = ctrl.issueApproval({ nativeConfirmed: true, tool: 'local.fs.write', args: body, grantId: grant.id }, launcher);
    expect(() => ctrl.fsWrite({ ...body, content: '# tampered', approvalToken: token }, launcher)).toThrow(expect.objectContaining({ code: 'APPROVAL_TOKEN_MISMATCH' }));
    const { token: fresh } = ctrl.issueApproval({ nativeConfirmed: true, tool: 'local.fs.write', args: body, grantId: grant.id }, launcher);
    expect(ctrl.fsWrite({ ...body, approvalToken: fresh }, launcher).bytes).toBe(4);
    expect(fs.readFileSync(path.join(root, 'notes', 'out.md'), 'utf8')).toBe('# hi');
    const escapeBody = { grantId: grant.id, path: 'link/pwned.txt', content: 'x' };
    const { token: escapeToken } = ctrl.issueApproval({ nativeConfirmed: true, tool: 'local.fs.write', args: escapeBody, grantId: grant.id }, launcher);
    expect(() => ctrl.fsWrite({ ...escapeBody, approvalToken: escapeToken }, launcher)).toThrow(expect.objectContaining({ code: 'PATH_OUTSIDE_AUTHORIZED_DIR' }));
    expect(fs.existsSync(path.join(outside, 'pwned.txt'))).toBe(false);
  });

  it('kill switch kills running children and revokes grants, tokens and leases; audit log chains', async () => {
    const auditDir = path.join(root, '.audit-home');
    let leasesRevoked = 0;
    const ctrl = new LocalAccessController({ launcherSecret: SECRET, agentDir: auditDir, onStopAll: () => { leasesRevoked += 1; return 2; } });
    const work = path.join(root, 'work');
    fs.mkdirSync(work);
    const grant = ctrl.issueGrant({ path: work, modes: ['exec'] }, launcher);
    const body = { runtime: 'node', args: ['-e', 'setTimeout(() => {}, 30000)'], grantId: grant.id, timeoutMs: 60000 };
    const { token } = ctrl.issueApproval({ nativeConfirmed: true, tool: 'local.exec', args: body, grantId: grant.id }, launcher);
    const pendingToken = ctrl.issueApproval({ nativeConfirmed: true, tool: 'local.exec', args: { ...body, args: ['-e', '1'] }, grantId: grant.id }, launcher).token;
    const running = ctrl.runExec({ ...body, approvalToken: token }, launcher, { probedRuntimes: NODE_RUNTIMES });
    for (let i = 0; i < 50 && ctrl.processTracker.size === 0; i += 1) await new Promise(resolve => setTimeout(resolve, 20));
    expect(ctrl.processTracker.size).toBe(1);
    const summary = ctrl.stopAll(launcher, 'test');
    expect(summary).toMatchObject({ killedProcesses: 1, grantsRevoked: 1, approvalsRevoked: 1, leasesRevoked: 2 });
    expect(leasesRevoked).toBe(1);
    const result = await running;
    expect(result.ok).toBe(false);
    expect(ctrl.grants.list()).toEqual([]);
    await expect(ctrl.runExec({ ...body, args: ['-e', '1'], approvalToken: pendingToken }, launcher, { probedRuntimes: NODE_RUNTIMES }))
      .rejects.toMatchObject({ code: 'GRANT_NOT_FOUND' });
    const files = fs.readdirSync(path.join(auditDir, 'audit'));
    expect(files).toHaveLength(1);
    const file = path.join(auditDir, 'audit', files[0]);
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    expect(lines.map(l => l.action)).toEqual(['grant.issue', 'approval.issue', 'approval.issue', 'stop_all', 'exec.run', 'exec.run']);
    expect(lines[0].actor).toBe('launcher');
    expect(lines[4].argsHash).toBe(localActionArgsHash('local.exec', body));
    expect(LocalAuditLog.verifyFile(file)).toEqual({ ok: true, lines: 6 });
    const tampered = fs.readFileSync(file, 'utf8').replace('"stop_all"', '"nothing"');
    fs.writeFileSync(file, tampered);
    expect(LocalAuditLog.verifyFile(file).ok).toBe(false);
  });

  it('process tracker kills everything it tracks', () => {
    const tracker = new LocalProcessTracker();
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)']);
    tracker.add(child);
    expect(tracker.killAll()).toBe(1);
    expect(tracker.size).toBe(0);
  });
});

describe('tool visibility and approval tiers', () => {
  it('local tools appear only when runtime connected + supported + host allowed, never on other hosts', () => {
    expect(getLocalAccessToolSpecs()).toEqual([]);
    expect(getLocalAccessToolSpecs({ runtimeConnected: true, localAccessSupported: true, hostAllowed: false })).toEqual([]);
    expect(getLocalAccessToolSpecs({ runtimeConnected: false, localAccessSupported: true, hostAllowed: true })).toEqual([]);
    expect(getLocalAccessToolSpecs({ runtimeConnected: true, localAccessSupported: false, hostAllowed: true })).toEqual([]);
    expect(getLocalAccessToolSpecs({ runtimeConnected: true, localAccessSupported: true, hostAllowed: true }).map(s => s.name)).toEqual([...LOCAL_ACCESS_TOOL_NAMES]);
    for (const host of ['builtin', 'local', 'mcp', 'dsh']) {
      expect(getAgentToolSpecs(host).some(spec => LOCAL_ACCESS_TOOL_NAMES.includes(spec.name))).toBe(false);
    }
    expect(createLocalAccessAgentTools({ projectId: 'p', runtimeConnected: false, localAccessSupported: true, hostAllowed: true })).toEqual([]);
    expect(createLocalAccessAgentTools({ projectId: 'p', runtimeConnected: true, localAccessSupported: true, hostAllowed: false })).toEqual([]);
    // 测试环境（jsdom，非 Tauri、非 loopback、未连接）下默认不暴露。
    expect(createLocalAccessAgentTools({ projectId: 'p' })).toEqual([]);
    expect(createLocalAccessAgentTools({ projectId: 'p', runtimeConnected: true, localAccessSupported: true, hostAllowed: true }).map(t => t.name))
      .toEqual([...LOCAL_ACCESS_TOOL_NAMES]);
  });

  it('write/exec always prompt (even yolo / user allow) and are denied in headless delegation; reads auto-allow', () => {
    for (const tool of ['iris_local_write', 'iris_local_exec', 'iris_local_delegate']) {
      const decision = toolApprovalFor(tool, {});
      expect(resolveToolApproval({ mode: 'yolo', tool, decision }).action).toBe('prompt');
      expect(resolveToolApproval({ mode: 'write', tool, decision, userPolicy: { [tool]: 'allow' } }).action).toBe('prompt');
      expect(resolveToolApproval({ mode: 'always-ask', tool, decision, isGranted: () => true }).action).toBe('prompt');
      expect(resolveToolApproval({ mode: 'yolo', tool, decision, headless: true }).action).toBe('deny');
    }
    expect(toolApprovalFor('iris_local_write', {}).tier).toBe('write');
    expect(toolApprovalFor('iris_local_exec', {}).tier).toBe('exec');
    for (const tool of ['iris_local_folders', 'iris_local_list', 'iris_local_read']) {
      expect(resolveToolApproval({ mode: 'always-ask', tool, decision: toolApprovalFor(tool, {}) }).action).toBe('allow');
    }
  });

  it('a local write tool cannot run without a token minted by the confirm card', async () => {
    const calls: Array<{ tool: string; grantId: string }> = [];
    const broker = new LocalApprovalBroker(async request => { calls.push(request); return { ok: true, token: 'tok-1' }; });
    const writes: Array<Record<string, unknown>> = [];
    const client = {
      writeLocalFile: async (request: Record<string, unknown>) => { writes.push(request); return { ok: true as const, path: 'a.md', bytes: 1, sha256: 'x', overwritten: false }; },
    } as never;
    const [writeTool] = createLocalAccessAgentTools({ projectId: 'p', runtimeConnected: true, localAccessSupported: true, hostAllowed: true, broker, client })
      .filter(tool => tool.name === 'iris_local_write');
    const params = { grantId: 'g1', path: 'a.md', content: 'x' };
    await expect(writeTool.execute('c1', params)).rejects.toThrow(/没有经过确认卡批准/);
    expect(writes).toHaveLength(0);
    // 用户在确认卡点「允许」：卡片用同一份参数向 Runtime 申请凭证。
    broker.issueForConfirm({ kind: 'other', command: 'iris_local_write', tool: 'iris_local_write', args: params });
    await writeTool.execute('c2', params);
    expect(calls).toEqual([{ tool: 'local.fs.write', args: params, grantId: 'g1' }]);
    expect(writes[0]).toMatchObject({ approvalToken: 'tok-1', grantId: 'g1', path: 'a.md' });
    await expect(writeTool.execute('c3', params)).rejects.toThrow(/没有经过确认卡批准/);
  });
});
