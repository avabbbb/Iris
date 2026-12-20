// @vitest-environment node
// 本地访问加固（2026-12-20）：原生确认才可签写/执行批准、OS 级沙箱计划（按平台 mock）、联网单独批准、运行时状态端点。
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FolderGrantStore } from '../agent/folder-grants.js';
import { ApprovalTokenStore } from '../agent/approval-tokens.js';
import { LocalAccessController, launcherSecretMatches } from '../agent/local-access.js';
import { LocalProcessTracker, runControlledLocalExec } from '../agent/local-exec-runner.js';
import { createLauncherSecretSource } from '../agent/launcher-secret.js';
import {
  buildBwrapArgs,
  buildMacosProfile,
  buildRestrictedEnv,
  buildSandboxPlan,
  buildWindowsJobScript,
  probeSandboxAvailability,
  quoteWindowsArg,
  sandboxAuditSummary,
} from '../agent/local-exec-sandbox.js';

const NODE_RUNTIMES = { node: { installed: true, binary: process.execPath } };
const SECRET = 'k'.repeat(64);
let root: string;
let outside: string;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'iris-harden-')));
  outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'iris-harden-out-')));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
});

describe('sandbox plan per platform (pure, mocked platform)', () => {
  const base = { binary: '/opt/rt/bin/python3', args: ['make.py', '--out', 'a b'], grantDir: '/Users/me/proj', tmpDir: '/private/tmp/iris-exec-1' };

  it('macOS: sandbox-exec profile limits writes to grant + tmp and denies network by default', () => {
    const plan = buildSandboxPlan({ ...base, platform: 'darwin', available: { sandboxExec: '/usr/bin/sandbox-exec' } });
    expect(plan.kind).toBe('macos-sandbox-exec');
    expect(plan.command).toBe('/usr/bin/sandbox-exec');
    expect(plan.args[0]).toBe('-p');
    expect(plan.args.slice(2)).toEqual([base.binary, ...base.args]);
    const profile = plan.args[1];
    expect(profile).toContain('(deny default)');
    expect(profile).toContain('(allow file-read* file-write* (subpath "/Users/me/proj") (subpath "/private/tmp/iris-exec-1"))');
    expect(profile).toContain('(deny network*)');
    expect(profile).not.toContain('(allow network*)');
    expect(profile).toContain('(subpath "/opt/rt")'); // runtime prefix readable
    expect(profile).not.toMatch(/subpath "\/Users"\)/); // the rest of home is not readable
    expect(plan.networkIsolated).toBe(true);
    expect(plan.processGroup).toBe(true);
    const net = buildSandboxPlan({ ...base, platform: 'darwin', allowNetwork: true, available: { sandboxExec: '/usr/bin/sandbox-exec' } });
    expect(net.args[1]).toContain('(allow network*)');
    expect(net.networkIsolated).toBe(false);
  });

  it('macOS: profile string escaping cannot break out of the subpath literal', () => {
    const profile = buildMacosProfile({ grantDir: '/x/"))(allow file-write* (subpath "/', tmpDir: '/t', binary: '/usr/bin/python3' });
    expect(profile).toContain('(subpath "/x/\\"))(allow file-write* (subpath \\"/")');
  });

  it('Linux: bwrap unshares everything (incl. network), binds only grant + tmp read-write', () => {
    const plan = buildSandboxPlan({ ...base, platform: 'linux', grantDir: '/home/me/proj', tmpDir: '/tmp/iris-exec-1', binary: '/usr/bin/python3', available: { bwrap: '/usr/bin/bwrap' } });
    expect(plan.kind).toBe('linux-bwrap');
    expect(plan.command).toBe('/usr/bin/bwrap');
    expect(plan.args).toContain('--unshare-all');
    expect(plan.args).not.toContain('--share-net');
    expect(plan.args).toContain('--die-with-parent');
    const binds = plan.args.flatMap((arg: string, i: number) => (arg === '--bind' ? [plan.args[i + 1]] : []));
    expect(binds.sort()).toEqual(['/home/me/proj', '/tmp/iris-exec-1']);
    expect(plan.args).not.toContain('/home/me');
    const sep = plan.args.indexOf('--');
    expect(plan.args.slice(sep + 1)).toEqual(['/usr/bin/python3', ...base.args]);
    expect(plan.args[plan.args.indexOf('--chdir') + 1]).toBe('/home/me/proj');
    const net = buildBwrapArgs({ binary: '/usr/bin/node', grantDir: '/g', tmpDir: '/t', allowNetwork: true });
    expect(net.args).toContain('--share-net');
    expect(net.args).toContain('/etc/resolv.conf');
    const nvm = buildBwrapArgs({ binary: '/home/me/.nvm/versions/node/v22/bin/node', grantDir: '/g', tmpDir: '/t' });
    expect(nvm.args.join(' ')).toContain('--ro-bind /home/me/.nvm/versions/node/v22 /home/me/.nvm/versions/node/v22');
  });

  it('Linux without bwrap: falls back with a clear audit note, or refuses in required mode', () => {
    const plan = buildSandboxPlan({ ...base, platform: 'linux', available: {} });
    expect(plan.kind).toBe('none');
    expect(plan.degraded).toBe(true);
    expect(plan.notes.join(' ')).toContain('LINUX_NO_BWRAP');
    expect(plan.notes.join(' ')).toContain('NETWORK_NOT_ENFORCED');
    expect(sandboxAuditSummary(plan)?.notes).toEqual(['LINUX_NO_BWRAP', 'NETWORK_NOT_ENFORCED']);
    const required = buildSandboxPlan({ ...base, platform: 'linux', available: {}, mode: 'required' });
    expect(required.refused).toBe(true);
    const off = buildSandboxPlan({ ...base, platform: 'linux', available: { bwrap: '/usr/bin/bwrap' }, mode: 'off' });
    expect(off.kind).toBe('none');
    expect(off.notes[0]).toContain('SANDBOX_DISABLED_DEV');
  });

  it('Windows: PowerShell wrapper enters a kill-on-close Job Object with process / memory limits', () => {
    const plan = buildSandboxPlan({ platform: 'win32', binary: 'C:\\Python\\python.exe', args: ['a b.py', 'x"y'], grantDir: 'C:\\proj', tmpDir: 'C:\\Temp\\iris-1', available: { powershell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' } });
    expect(plan.kind).toBe('windows-job');
    expect(plan.processGroup).toBe(false);
    const encoded = plan.args[plan.args.indexOf('-EncodedCommand') + 1];
    const script = Buffer.from(encoded, 'base64').toString('utf16le');
    expect(script).toBe(buildWindowsJobScript());
    expect(script).toContain('0x2000'); // KILL_ON_JOB_CLOSE
    expect(script).toContain('ActiveProcessLimit');
    expect(script).toContain('AssignProcessToJobObject(Handle, GetCurrentProcess())');
    expect(Buffer.from(plan.env.IRIS_SANDBOX_FILE, 'base64').toString('utf8')).toBe('C:\\Python\\python.exe');
    expect(Buffer.from(plan.env.IRIS_SANDBOX_ARGS, 'base64').toString('utf8')).toBe('"a b.py" "x\\"y"');
    expect(plan.notes.join(' ')).toContain('WINDOWS_NETWORK_NOT_ISOLATED');
    expect(plan.env.TEMP).toBe('C:\\Temp\\iris-1');
  });

  it('Windows argument quoting follows CommandLineToArgvW rules', () => {
    expect(quoteWindowsArg('plain')).toBe('plain');
    expect(quoteWindowsArg('')).toBe('""');
    expect(quoteWindowsArg('a b')).toBe('"a b"');
    expect(quoteWindowsArg('C:\\dir with space\\')).toBe('"C:\\dir with space\\\\"');
    expect(quoteWindowsArg('say "hi"')).toBe('"say \\"hi\\""');
  });

  it('restricted env is a whitelist: secrets and custom vars are dropped, proxies black-holed when offline', () => {
    const env = buildRestrictedEnv({ platform: 'linux', baseEnv: { PATH: '/usr/bin', OPENAI_API_KEY: 'x', MY_VAR: 'y', LANG: 'C.UTF-8' }, tmpDir: '/t' });
    expect(env.PATH).toBe('/usr/bin');
    expect(env.LANG).toBe('C.UTF-8');
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.MY_VAR).toBeUndefined();
    expect(env.HOME).toBe('/t');
    expect(env.https_proxy).toBe('http://127.0.0.1:9');
    const online = buildRestrictedEnv({ platform: 'linux', baseEnv: {}, tmpDir: '/t', allowNetwork: true });
    expect(online.https_proxy).toBeUndefined();
    const win = buildRestrictedEnv({ platform: 'win32', baseEnv: { Path: 'C:\\Windows', SYSTEMROOT: 'C:\\Windows', GITHUB_TOKEN: 'x' }, tmpDir: 'C:\\t' });
    expect(win.PATH).toBe('C:\\Windows');
    expect(win.GITHUB_TOKEN).toBeUndefined();
    expect(win.USERPROFILE).toBe('C:\\t');
  });

  it('probe detects tools per platform via injected fs / spawn', () => {
    expect(probeSandboxAvailability({ platform: 'darwin', existsImpl: p => p === '/usr/bin/sandbox-exec', refresh: true }).sandboxExec).toBe('/usr/bin/sandbox-exec');
    const broken = probeSandboxAvailability({ platform: 'linux', existsImpl: p => p === '/usr/bin/bwrap', spawnSyncImpl: (() => ({ status: 1 })) as never, refresh: true });
    expect(broken.bwrap).toBeNull();
    expect(broken.notes[0]).toContain('failed');
    expect(probeSandboxAvailability({ platform: 'linux', existsImpl: p => p === '/usr/bin/bwrap', spawnSyncImpl: (() => ({ status: 0 })) as never, refresh: true }).bwrap).toBe('/usr/bin/bwrap');
    probeSandboxAvailability({ refresh: true });
  });
});

function fakeChild() {
  const child = new EventEmitter() as EventEmitter & { pid: number; kill: () => boolean; stdout: PassThrough; stderr: PassThrough };
  child.pid = 999999;
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => true;
  setTimeout(() => child.emit('close', 0), 10);
  return child;
}

describe('runner applies the sandbox plan and the separate network approval', () => {
  it('spawns through the plan (bwrap mocked), detached, with whitelisted env', async () => {
    const grants = new FolderGrantStore();
    const approvals = new ApprovalTokenStore();
    const grant = grants.issue({ path: root, modes: ['exec'] });
    const body = { runtime: 'node', args: ['-e', '1'], grantId: grant.id };
    const { token } = approvals.issue({ tool: 'local.exec', args: body, grantId: grant.id });
    const calls: Array<{ cmd: string; argv: string[]; opts: Record<string, unknown> }> = [];
    const result = await runControlledLocalExec({ ...body, approvalToken: token }, {
      grants, approvals, probedRuntimes: NODE_RUNTIMES,
      sandbox: { platform: 'linux', available: { bwrap: '/usr/bin/bwrap' }, mode: 'auto' },
      spawnImpl: (cmd: string, argv: string[], opts: Record<string, unknown>) => { calls.push({ cmd, argv, opts }); return fakeChild(); },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].cmd).toBe('/usr/bin/bwrap');
    expect(calls[0].argv).toContain('--unshare-all');
    expect(calls[0].opts.detached).toBe(true);
    expect((calls[0].opts.env as Record<string, string>).IRIS_NETWORK).toBe('off');
    expect(Object.keys(calls[0].opts.env as object).some(k => /TOKEN|SECRET|KEY/.test(k))).toBe(false);
    expect(result.sandbox).toMatchObject({ kind: 'linux-bwrap', networkIsolated: true });
    expect(result.network).toBe(false);
    // per-run tmp dir is removed afterwards
    const tmpBind = calls[0].argv[calls[0].argv.indexOf('--bind') + 1];
    expect(fs.existsSync(tmpBind)).toBe(false);
  });

  it('allowNetwork needs a token issued with its own network confirmation', async () => {
    const grants = new FolderGrantStore();
    const approvals = new ApprovalTokenStore();
    const grant = grants.issue({ path: root, modes: ['exec'] });
    const body = { runtime: 'node', args: ['-e', '1'], grantId: grant.id, allowNetwork: true };
    const opts = { grants, approvals, probedRuntimes: NODE_RUNTIMES, sandbox: { platform: 'linux', available: { bwrap: '/usr/bin/bwrap' } }, spawnImpl: () => fakeChild() };
    // token for the offline variant does not cover the online one
    const offline = approvals.issue({ tool: 'local.exec', args: { ...body, allowNetwork: false }, grantId: grant.id });
    await expect(runControlledLocalExec({ ...body, approvalToken: offline.token }, opts)).rejects.toMatchObject({ code: 'APPROVAL_TOKEN_MISMATCH' });
    // matching args but no network confirmation on the token
    const noNet = approvals.issue({ tool: 'local.exec', args: body, grantId: grant.id });
    await expect(runControlledLocalExec({ ...body, approvalToken: noNet.token }, opts)).rejects.toMatchObject({ code: 'NETWORK_APPROVAL_REQUIRED' });
    const withNet = approvals.issue({ tool: 'local.exec', args: body, grantId: grant.id, network: true });
    const calls: string[][] = [];
    const ok = await runControlledLocalExec({ ...body, approvalToken: withNet.token }, { ...opts, spawnImpl: (_c: string, argv: string[]) => { calls.push(argv); return fakeChild(); } });
    expect(ok.network).toBe(true);
    expect(calls[0]).toContain('--share-net');
  });

  it('ffmpeg network protocols stay blocked unless allowNetwork; pipe/file always blocked', async () => {
    const grants = new FolderGrantStore();
    const approvals = new ApprovalTokenStore();
    const grant = grants.issue({ path: root, modes: ['exec'] });
    const ff = { ffmpeg: { installed: true, binary: '/usr/bin/ffmpeg' } };
    const opts = { grants, approvals, probedRuntimes: ff, sandbox: { platform: 'linux', available: {} }, spawnImpl: () => fakeChild() };
    await expect(runControlledLocalExec({ runtime: 'ffmpeg', args: ['-i', 'https://x/y.mp4'], grantId: grant.id }, opts)).rejects.toMatchObject({ code: 'UNSAFE_MEDIA_PROTOCOL' });
    await expect(runControlledLocalExec({ runtime: 'ffmpeg', args: ['-i', 'pipe:0'], grantId: grant.id, allowNetwork: true }, opts)).rejects.toMatchObject({ code: 'UNSAFE_MEDIA_PROTOCOL' });
    const body = { runtime: 'ffmpeg', args: ['-i', 'https://x/y.mp4', 'out.mp4'], grantId: grant.id, allowNetwork: true };
    const { token } = approvals.issue({ tool: 'local.exec', args: body, grantId: grant.id, network: true });
    expect((await runControlledLocalExec({ ...body, approvalToken: token }, opts)).ok).toBe(true);
  });

  it('required mode refuses to run without a sandbox and does not burn the token', async () => {
    const grants = new FolderGrantStore();
    const approvals = new ApprovalTokenStore();
    const grant = grants.issue({ path: root, modes: ['exec'] });
    const body = { runtime: 'node', args: ['-e', '1'], grantId: grant.id };
    const { token } = approvals.issue({ tool: 'local.exec', args: body, grantId: grant.id });
    await expect(runControlledLocalExec({ ...body, approvalToken: token }, { grants, approvals, probedRuntimes: NODE_RUNTIMES, sandbox: { platform: 'linux', available: {}, mode: 'required' }, spawnImpl: () => fakeChild() }))
      .rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(approvals.size).toBe(1);
  });
});

const bwrapWorks = process.platform === 'linux' && fs.existsSync('/usr/bin/bwrap')
  && spawnSync('/usr/bin/bwrap', ['--unshare-all', '--die-with-parent', '--ro-bind', '/', '/', '--', '/bin/true']).status === 0;

describe.skipIf(!bwrapWorks)('real bwrap sandbox on this Linux host', () => {
  it('child can write in the grant but cannot read outside it or reach the network', async () => {
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'top secret');
    const grants = new FolderGrantStore();
    const approvals = new ApprovalTokenStore();
    const grant = grants.issue({ path: root, modes: ['exec'] });
    const script = [
      "const fs=require('fs'); const os=require('os'); const out={};",
      `try { out.read = fs.readFileSync(${JSON.stringify(path.join(outside, 'secret.txt'))}, 'utf8'); } catch (e) { out.readError = e.code; }`,
      "out.ifaces = Object.keys(os.networkInterfaces());",
      "out.home = process.env.HOME; out.sandbox = process.env.IRIS_SANDBOX;",
      "fs.writeFileSync('probe.json', JSON.stringify(out));",
    ].join('\n');
    const body = { runtime: 'node', args: ['-e', script], grantId: grant.id };
    const { token } = approvals.issue({ tool: 'local.exec', args: body, grantId: grant.id });
    const result = await runControlledLocalExec({ ...body, approvalToken: token }, { grants, approvals, probedRuntimes: NODE_RUNTIMES, sandbox: { mode: 'auto' } });
    expect(result.ok).toBe(true);
    expect(result.sandbox?.kind).toBe('linux-bwrap');
    const probe = JSON.parse(fs.readFileSync(path.join(root, 'probe.json'), 'utf8'));
    expect(probe.read).toBeUndefined();
    expect(probe.readError).toBe('ENOENT');
    expect(probe.ifaces.filter((name: string) => name !== 'lo')).toEqual([]);
    expect(probe.sandbox).toBe('linux-bwrap');
    expect(probe.home).toMatch(/iris-exec-/);
  });
});

describe('native confirmation gate for write / exec approvals', () => {
  const rust = { channel: 'launcher', launcherSecret: SECRET };
  const cliNoSecret = { channel: 'launcher' };
  const wrongSecret = { channel: 'launcher', launcherSecret: 'x'.repeat(64) };
  const desktopWebView = { channel: 'browser', origin: 'tauri://localhost', appOrigin: true };
  const loopbackPage = { channel: 'browser', origin: 'http://127.0.0.1:5173', loopbackOrigin: true };
  const pageWithSecretHeader = { channel: 'browser', origin: 'tauri://localhost', appOrigin: true, launcherSecret: SECRET };

  it('only the Rust launcher with the secret AND nativeConfirmed can mint write/exec tokens', () => {
    const ctrl = new LocalAccessController({ launcherSecret: SECRET });
    const grant = ctrl.issueGrant({ path: root, modes: ['write', 'exec'] }, rust);
    for (const tool of ['local.fs.write', 'local.exec', 'local.delegate']) {
      const body = { tool, args: { path: 'a.txt', content: 'x', runtime: 'node', args: [], agent: 'codex', prompt: 'p' }, grantId: grant.id, nativeConfirmed: true };
      for (const actor of [cliNoSecret, wrongSecret, desktopWebView, loopbackPage, pageWithSecretHeader]) {
        expect(() => ctrl.issueApproval(body, actor)).toThrow(expect.objectContaining({ code: 'APPROVAL_ISSUE_FORBIDDEN' }));
      }
      expect(() => ctrl.issueApproval({ ...body, nativeConfirmed: false }, rust)).toThrow(expect.objectContaining({ code: 'APPROVAL_NATIVE_CONFIRM_REQUIRED' }));
      expect(ctrl.issueApproval(body, rust)).toMatchObject({ nativeConfirmed: true });
    }
    const audit = ctrl.audit.tail(50).filter(e => e.action === 'approval.issue' && e.result.ok);
    expect(audit).toHaveLength(3);
    expect(audit.every(e => e.actor === 'launcher:native' && e.result.nativeConfirmed === true)).toBe(true);
  });

  it('network needs its own confirmation flag; the token then carries network=true', () => {
    const ctrl = new LocalAccessController({ launcherSecret: () => SECRET });
    const grant = ctrl.issueGrant({ path: root, modes: ['exec'] }, rust);
    const args = { runtime: 'node', args: ['-e', '1'], allowNetwork: true };
    expect(() => ctrl.issueApproval({ tool: 'local.exec', args, grantId: grant.id, nativeConfirmed: true }, rust)).toThrow(expect.objectContaining({ code: 'APPROVAL_NETWORK_CONFIRM_REQUIRED' }));
    const issued = ctrl.issueApproval({ tool: 'local.exec', args, grantId: grant.id, nativeConfirmed: true, networkConfirmed: true }, rust);
    expect(issued.network).toBe(true);
    const offline = ctrl.issueApproval({ tool: 'local.exec', args: { ...args, allowNetwork: false }, grantId: grant.id, nativeConfirmed: true }, rust);
    expect(offline.network).toBe(false);
  });

  it('elevated grants need the secret; read grants and reads need no native confirmation', () => {
    const ctrl = new LocalAccessController({ launcherSecret: SECRET });
    expect(() => ctrl.issueGrant({ path: root, modes: ['exec'] }, cliNoSecret)).toThrow(expect.objectContaining({ code: 'GRANT_ELEVATED_FORBIDDEN' }));
    expect(() => ctrl.issueGrant({ path: root, modes: ['read', 'write'] }, wrongSecret)).toThrow(expect.objectContaining({ code: 'GRANT_ELEVATED_FORBIDDEN' }));
    const read = ctrl.issueGrant({ path: root, modes: ['read'] }, cliNoSecret);
    fs.writeFileSync(path.join(root, 'r.txt'), 'hi');
    expect(ctrl.fsRead({ grantId: read.id, path: 'r.txt' }, desktopWebView).content).toBe('hi');
    expect(ctrl.issueGrant({ path: root, modes: ['write'] }, rust).issuedBy).toBe('launcher');
  });

  it('no launcher secret configured (foreign / CLI-started agent): nobody can mint write/exec tokens outside dev mode', () => {
    const ctrl = new LocalAccessController();
    expect(ctrl.nativeConfirmStatus()).toEqual({ launcherSecretConfigured: false, devMode: false });
    expect(launcherSecretMatches(null, '')).toBe(false);
    expect(launcherSecretMatches('short', 'short')).toBe(false);
    const dev = new LocalAccessController({ devMode: true });
    const grant = dev.issueGrant({ path: root, modes: ['exec'] }, cliNoSecret);
    expect(grant.issuedBy).toBe('launcher:dev');
    const issued = dev.issueApproval({ tool: 'local.exec', args: { runtime: 'node', args: [], allowNetwork: true }, grantId: grant.id }, cliNoSecret);
    expect(issued).toMatchObject({ devOnly: true, network: true, nativeConfirmed: false });
    // dev mode still never lets an online page or the desktop WebView mint tokens
    expect(() => dev.issueApproval({ tool: 'local.exec', args: {}, grantId: grant.id }, desktopWebView)).toThrow(expect.objectContaining({ code: 'APPROVAL_ISSUE_FORBIDDEN' }));
    expect(dev.audit.tail(10).find(e => e.action === 'approval.issue' && e.result.ok)?.result.devOnly).toBe(true);
  });
});

describe('launcher secret handoff', () => {
  it('reads the first stdin line and ignores short / malformed values', async () => {
    const stdin = new PassThrough();
    const env: Record<string, string> = { IRIS_LAUNCHER_SECRET_STDIN: '1' };
    const source = createLauncherSecretSource({ env, stdin: stdin as never, timeoutMs: 1000 });
    stdin.write(`${SECRET}\nrest`);
    await source.ready;
    expect(source.get()).toBe(SECRET);
    expect(env.IRIS_LAUNCHER_SECRET_STDIN).toBeUndefined();
    const bad = new PassThrough();
    const badSource = createLauncherSecretSource({ env: { IRIS_LAUNCHER_SECRET_STDIN: '1' }, stdin: bad as never, timeoutMs: 1000 });
    bad.end('tooshort\n');
    await badSource.ready;
    expect(badSource.get()).toBeNull();
  });

  it('env fallback is read once and removed from process env (children cannot inherit it)', async () => {
    const env: Record<string, string> = { IRIS_LAUNCHER_SECRET: SECRET };
    const source = createLauncherSecretSource({ env, stdin: null as never });
    await source.ready;
    expect(source.get()).toBe(SECRET);
    expect(env.IRIS_LAUNCHER_SECRET).toBeUndefined();
  });
});

describe('runtime status endpoint (for a future panel)', () => {
  it('reports grants, running processes, last N audit entries and gate status', async () => {
    const ctrl = new LocalAccessController({ launcherSecret: SECRET, agentDir: path.join(root, '.home'), sandboxInfo: () => ({ mode: 'auto', platform: 'linux', bwrap: '/usr/bin/bwrap' }) });
    const grant = ctrl.issueGrant({ path: root, modes: ['exec'] }, { channel: 'launcher', launcherSecret: SECRET });
    const child = new EventEmitter() as EventEmitter & { pid: number; kill: () => boolean };
    child.pid = 4242;
    child.kill = () => true;
    ctrl.processTracker.add(child, { kind: 'local.exec', runtime: 'node', grantId: grant.id, sandbox: 'linux-bwrap', network: false });
    for (let i = 0; i < 30; i += 1) ctrl.fsList({ grantId: grant.id }, { channel: 'launcher' });
    const status = ctrl.runtimeStatus({ auditLimit: 5 });
    expect(status.schemaVersion).toBe('iris.local-access.runtime/1');
    expect(status.grants.map(g => g.id)).toEqual([grant.id]);
    expect(status.processes).toEqual([expect.objectContaining({ pid: 4242, kind: 'local.exec', runtime: 'node', sandbox: 'linux-bwrap', network: false })]);
    expect(status.audit).toHaveLength(5);
    expect(status.audit.at(-1)?.action).toBe('fs.list');
    expect(status.nativeConfirm).toEqual({ launcherSecretConfigured: true, devMode: false });
    expect(status.sandbox).toMatchObject({ platform: 'linux', linuxBwrap: true, macosSandboxExec: false });
    expect(status.auditChain).toMatchObject({ ok: true, lines: 31 });
    child.emit('close');
    expect(ctrl.runtimeStatus().processes).toEqual([]);
  });

  it('HTTP: /local-access/runtime is refused to online pages', async () => {
    const ctrl = new LocalAccessController({ sandboxInfo: () => ({}) });
    const sent: Array<{ status: number; body: Record<string, unknown> }> = [];
    const json = (_res: unknown, status: number, body: Record<string, unknown>) => { sent.push({ status, body }); };
    const request = { method: 'GET' };
    await ctrl.handleHttp(request, {}, new URL('http://127.0.0.1/local-access/runtime'), { readBody: async () => ({}), json, channel: 'browser', origin: 'https://iris.avabbbb.com' });
    expect(sent[0].status).toBe(403);
    await ctrl.handleHttp(request, {}, new URL('http://127.0.0.1/local-access/runtime?audit=3'), { readBody: async () => ({}), json, channel: 'launcher' });
    expect(sent[1].status).toBe(200);
    expect(sent[1].body.schemaVersion).toBe('iris.local-access.runtime/1');
  });

  it('process tracker kills process groups for sandboxed POSIX children', () => {
    const tracker = new LocalProcessTracker();
    const killed: string[] = [];
    const child = new EventEmitter() as EventEmitter & { pid: number; kill: (s: string) => boolean };
    child.pid = 2147483000; // not a real group: process.kill(-pid) throws and is ignored
    child.kill = (signal: string) => { killed.push(signal); return true; };
    tracker.add(child, { processGroup: true });
    expect(tracker.killAll()).toBe(1);
    expect(killed).toEqual(['SIGKILL']);
  });
});
