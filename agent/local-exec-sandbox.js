/**
 * 本地执行子进程的 OS 级沙箱（`agent/local-exec-sandbox.js`，本地访问加固，2026-12-20）。
 *
 * buildSandboxPlan() 只做“纯计算”：给定平台、可执行文件、参数、授权目录、临时目录、是否联网，
 * 生成真正要 spawn 的 command/args/env 和一条审计说明。不碰文件系统，方便按平台做单测（mock platform）。
 *
 *   - macOS：`/usr/bin/sandbox-exec -p <profile>`。deny default；写入只允许 授权目录 + 本次临时目录；
 *     读取只允许 系统目录 + 运行时所在前缀 + 授权目录 + 临时目录（用户主目录其余部分读不到）；
 *     默认 `(deny network*)`，allowNetwork 时才放开。
 *   - Linux：bubblewrap（bwrap）可用时 `--unshare-all`（含网络命名空间）、`--die-with-parent`、
 *     只读挂系统目录、读写挂 授权目录 + 临时目录，其余文件系统不可见；allowNetwork 时 `--share-net`。
 *     没有 bwrap（或用户命名空间被禁用）→ 退化为无 OS 沙箱运行，并在审计里写明 `LINUX_NO_BWRAP`。
 *   - Windows：经 PowerShell 小包装把自身放进 Job Object（KILL_ON_JOB_CLOSE + 活动进程数上限 + 内存上限）
 *     再启动目标程序，子孙进程都在 Job 里，包装进程被杀 / 退出即全部结束。Windows 下网络隔离需要
 *     AppContainer / WFP，这里做不到 → 审计写明 `WINDOWS_NETWORK_NOT_ISOLATED`。
 *   - 所有平台：环境变量改为白名单（PATH/LANG/TZ…），HOME/TMP 指向本次临时目录；不联网时额外把代理变量
 *     指向黑洞地址（只是兜底，真正的隔离靠上面的沙箱）。
 *
 * 模式（IRIS_LOCAL_EXEC_SANDBOX）：auto（默认，能用就用、不能用就记审计后退化）/ required（不能沙箱就拒绝执行）
 * / off（仅开发：完全不套沙箱，审计记 `SANDBOX_DISABLED_DEV`）。
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const SANDBOX_KINDS = Object.freeze(['macos-sandbox-exec', 'linux-bwrap', 'windows-job', 'none']);
export const SANDBOX_MODES = Object.freeze(['auto', 'required', 'off']);
export const WINDOWS_JOB_LIMITS = Object.freeze({ activeProcesses: 32, jobMemoryBytes: 4 * 1024 * 1024 * 1024 });
const BLACKHOLE_PROXY = 'http://127.0.0.1:9';

const ENV_PASSTHROUGH_POSIX = ['PATH', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ', 'TERM'];
const ENV_PASSTHROUGH_WIN = ['PATH', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'windir', 'WINDIR', 'COMSPEC', 'ComSpec', 'SystemDrive', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS', 'LANG', 'TZ'];

export function normalizeSandboxMode(value) {
  const mode = String(value || '').trim().toLowerCase();
  return SANDBOX_MODES.includes(mode) ? mode : 'auto';
}

/**
 * 白名单环境：不继承任何密钥 / 令牌 / 用户自定义变量。
 */
export function buildRestrictedEnv({ platform, baseEnv = {}, tmpDir, allowNetwork = false, sandboxKind = 'none' }) {
  const win = platform === 'win32';
  const keys = win ? ENV_PASSTHROUGH_WIN : ENV_PASSTHROUGH_POSIX;
  const env = {};
  // Windows 环境变量名大小写不敏感：按不区分大小写查找。
  const lookup = name => {
    if (!win) return baseEnv[name];
    const hit = Object.keys(baseEnv).find(key => key.toLowerCase() === name.toLowerCase());
    return hit ? baseEnv[hit] : undefined;
  };
  for (const key of keys) {
    const value = lookup(key);
    if (typeof value === 'string' && value && env[key] === undefined) {
      if (win && Object.keys(env).some(existing => existing.toLowerCase() === key.toLowerCase())) continue;
      env[key] = value;
    }
  }
  if (!env.PATH && !win) env.PATH = '/usr/local/bin:/usr/bin:/bin';
  if (win) {
    env.TEMP = tmpDir;
    env.TMP = tmpDir;
    env.USERPROFILE = tmpDir;
    env.HOME = tmpDir;
  } else {
    env.HOME = tmpDir;
    env.TMPDIR = tmpDir;
  }
  env.PYTHONDONTWRITEBYTECODE = '1';
  env.PYTHONNOUSERSITE = '1';
  env.NO_COLOR = '1';
  env.IRIS_SANDBOX = sandboxKind;
  env.IRIS_NETWORK = allowNetwork ? 'allowed' : 'off';
  if (!allowNetwork) {
    for (const key of ['http_proxy', 'https_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'all_proxy']) env[key] = BLACKHOLE_PROXY;
    env.NO_PROXY = '';
    env.no_proxy = '';
  }
  return env;
}

/** sandbox-exec profile 字符串字面量转义。 */
export function sbplString(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

const MACOS_SYSTEM_READ_PATHS = ['/usr', '/bin', '/sbin', '/System', '/Library', '/opt/homebrew', '/usr/local', '/private/etc', '/private/var/db/timezone', '/dev'];

/** 运行时安装前缀（如 /Users/x/.nvm/versions/node/v22/bin/node → …/v22）。系统目录下的不用另加。 */
export function runtimePrefix(binary, pathImpl = path.posix) {
  if (!binary || !pathImpl.isAbsolute(binary)) return null;
  const dir = pathImpl.dirname(binary);
  const prefix = pathImpl.basename(dir) === 'bin' ? pathImpl.dirname(dir) : dir;
  return prefix === '/' ? null : prefix;
}

export function buildMacosProfile({ grantDir, tmpDir, binary, allowNetwork = false, extraReadPaths = [] }) {
  const readPaths = [...MACOS_SYSTEM_READ_PATHS];
  const prefix = runtimePrefix(binary);
  if (prefix && !readPaths.some(p => prefix === p || prefix.startsWith(`${p}/`))) readPaths.push(prefix);
  for (const extra of extraReadPaths) if (extra && !readPaths.includes(extra)) readPaths.push(extra);
  const lines = [
    '(version 1)',
    '(deny default)',
    '(allow process-fork)',
    '(allow process-exec)',
    '(allow signal (target same-sandbox))',
    '(allow sysctl-read)',
    '(allow mach-lookup)',
    '(allow ipc-posix-shm)',
    '(allow file-read-metadata)',
    `(allow file-read* ${readPaths.map(p => `(subpath ${sbplString(p)})`).join(' ')})`,
    `(allow file-read* file-write* (subpath ${sbplString(grantDir)}) (subpath ${sbplString(tmpDir)}))`,
    '(allow file-write* (literal "/dev/null") (literal "/dev/zero") (literal "/dev/dtracehelper"))',
    allowNetwork ? '(allow network*)' : '(deny network*)',
  ];
  return `${lines.join('\n')}\n`;
}

const LINUX_RO_SYSTEM = ['/usr', '/bin', '/sbin', '/lib', '/lib32', '/lib64', '/libx32', '/etc/alternatives', '/etc/ld.so.cache', '/etc/ld.so.conf', '/etc/ld.so.conf.d', '/etc/localtime', '/etc/ssl', '/etc/ca-certificates', '/etc/passwd', '/etc/group'];
const LINUX_NET_FILES = ['/etc/resolv.conf', '/etc/hosts', '/etc/nsswitch.conf', '/etc/host.conf', '/etc/gai.conf'];

export function buildBwrapArgs({ bwrapPath = 'bwrap', binary, args = [], grantDir, tmpDir, allowNetwork = false }) {
  const out = ['--unshare-all'];
  if (allowNetwork) out.push('--share-net');
  out.push('--die-with-parent', '--new-session', '--cap-drop', 'ALL');
  for (const p of LINUX_RO_SYSTEM) out.push('--ro-bind-try', p, p);
  if (allowNetwork) for (const p of LINUX_NET_FILES) out.push('--ro-bind-try', p, p);
  const prefix = runtimePrefix(binary);
  if (prefix && !LINUX_RO_SYSTEM.some(p => prefix === p || prefix.startsWith(`${p}/`))) out.push('--ro-bind', prefix, prefix);
  out.push('--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp');
  out.push('--bind', tmpDir, tmpDir);
  out.push('--bind', grantDir, grantDir);
  out.push('--chdir', grantDir);
  out.push('--', binary, ...args);
  return { command: bwrapPath, args: out };
}

/** Windows 命令行参数转义（CommandLineToArgvW 规则）。 */
export function quoteWindowsArg(arg) {
  const value = String(arg);
  if (value && !/[\s"]/u.test(value)) return value;
  let out = '"';
  let backslashes = 0;
  for (const ch of value) {
    if (ch === '\\') { backslashes += 1; continue; }
    if (ch === '"') { out += '\\'.repeat(backslashes * 2 + 1) + '"'; backslashes = 0; continue; }
    out += '\\'.repeat(backslashes) + ch;
    backslashes = 0;
  }
  return `${out}${'\\'.repeat(backslashes * 2)}"`;
}

export function buildWindowsCommandLine(binary, args = []) {
  return [binary, ...args].map(quoteWindowsArg).join(' ');
}

/**
 * PowerShell 包装脚本：先把自己放进 Job Object（子孙进程自动继承），再启动目标程序并等待退出码。
 * 目标程序与命令行经环境变量（base64）传入，脚本本身不拼接任何用户输入。
 */
export function buildWindowsJobScript(limits = WINDOWS_JOB_LIMITS) {
  const csharp = `
using System;
using System.Runtime.InteropServices;
public static class IrisJob {
  [StructLayout(LayoutKind.Sequential)] struct BASIC { public long PerProcessUserTimeLimit; public long PerJobUserTimeLimit; public uint LimitFlags; public UIntPtr MinimumWorkingSetSize; public UIntPtr MaximumWorkingSetSize; public uint ActiveProcessLimit; public UIntPtr Affinity; public uint PriorityClass; public uint SchedulingClass; }
  [StructLayout(LayoutKind.Sequential)] struct IOC { public ulong a; public ulong b; public ulong c; public ulong d; public ulong e; public ulong f; }
  [StructLayout(LayoutKind.Sequential)] struct EXT { public BASIC Basic; public IOC Io; public UIntPtr ProcessMemoryLimit; public UIntPtr JobMemoryLimit; public UIntPtr PeakProcessMemoryUsed; public UIntPtr PeakJobMemoryUsed; }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr a, string n);
  [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr j, int c, ref EXT i, uint l);
  [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  public static IntPtr Handle;
  public static void Enter(uint maxProcs, ulong jobMem) {
    Handle = CreateJobObject(IntPtr.Zero, null);
    if (Handle == IntPtr.Zero) throw new Exception("CreateJobObject failed");
    EXT info = new EXT();
    // KILL_ON_JOB_CLOSE 0x2000 | ACTIVE_PROCESS 0x8 | JOB_MEMORY 0x200 | DIE_ON_UNHANDLED_EXCEPTION 0x400
    info.Basic.LimitFlags = 0x2000 | 0x8 | 0x200 | 0x400;
    info.Basic.ActiveProcessLimit = maxProcs;
    info.JobMemoryLimit = new UIntPtr(jobMem);
    if (!SetInformationJobObject(Handle, 9, ref info, (uint)Marshal.SizeOf(typeof(EXT)))) throw new Exception("SetInformationJobObject failed");
    if (!AssignProcessToJobObject(Handle, GetCurrentProcess())) throw new Exception("AssignProcessToJobObject failed");
  }
}`;
  return [
    "$ErrorActionPreference = 'Stop'",
    `Add-Type -TypeDefinition @'\n${csharp}\n'@`,
    `[IrisJob]::Enter(${limits.activeProcesses}, ${limits.jobMemoryBytes})`,
    '$file = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:IRIS_SANDBOX_FILE))',
    '$cmdline = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:IRIS_SANDBOX_ARGS))',
    'Remove-Item Env:IRIS_SANDBOX_FILE, Env:IRIS_SANDBOX_ARGS',
    '$psi = New-Object System.Diagnostics.ProcessStartInfo',
    '$psi.FileName = $file',
    '$psi.Arguments = $cmdline',
    '$psi.UseShellExecute = $false',
    '$psi.WorkingDirectory = (Get-Location).Path',
    '$p = [System.Diagnostics.Process]::Start($psi)',
    '$p.WaitForExit()',
    'exit $p.ExitCode',
  ].join('\n');
}

export function encodePowerShell(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

/**
 * 生成沙箱执行计划（纯函数）。
 * available: { sandboxExec?: string|null, bwrap?: string|null, powershell?: string|null }
 *   —— 由 probeSandboxAvailability() 在真实机器上探测，单测里直接给。
 */
export function buildSandboxPlan({
  platform = process.platform,
  binary,
  args = [],
  grantDir,
  tmpDir,
  allowNetwork = false,
  baseEnv = {},
  available = {},
  mode = 'auto',
}) {
  const sandboxMode = normalizeSandboxMode(mode);
  const notes = [];
  const plan = (kind, command, commandArgs, extra = {}) => ({
    kind,
    command,
    args: commandArgs,
    env: { ...buildRestrictedEnv({ platform, baseEnv, tmpDir, allowNetwork, sandboxKind: kind }), ...(extra.env || {}) },
    networkIsolated: Boolean(extra.networkIsolated),
    filesystemIsolated: Boolean(extra.filesystemIsolated),
    processGroup: platform !== 'win32',
    degraded: kind === 'none' || Boolean(extra.degraded),
    notes,
    mode: sandboxMode,
  });

  if (sandboxMode === 'off') {
    notes.push('SANDBOX_DISABLED_DEV: IRIS_LOCAL_EXEC_SANDBOX=off（仅限开发），子进程没有 OS 级隔离。');
    return plan('none', binary, [...args]);
  }

  if (platform === 'darwin') {
    if (available.sandboxExec) {
      const profile = buildMacosProfile({ grantDir, tmpDir, binary, allowNetwork });
      return plan('macos-sandbox-exec', available.sandboxExec, ['-p', profile, binary, ...args], { networkIsolated: !allowNetwork, filesystemIsolated: true });
    }
    notes.push('MACOS_NO_SANDBOX_EXEC: 找不到 /usr/bin/sandbox-exec，子进程没有 OS 级隔离。');
  } else if (platform === 'linux') {
    if (available.bwrap) {
      const built = buildBwrapArgs({ bwrapPath: available.bwrap, binary, args, grantDir, tmpDir, allowNetwork });
      return plan('linux-bwrap', built.command, built.args, { networkIsolated: !allowNetwork, filesystemIsolated: true });
    }
    notes.push('LINUX_NO_BWRAP: 未找到可用的 bubblewrap（bwrap 未安装或用户命名空间被禁用），子进程没有文件系统 / 网络隔离；仅做了环境白名单与进程组清理。');
  } else if (platform === 'win32') {
    if (available.powershell) {
      notes.push('WINDOWS_NETWORK_NOT_ISOLATED: Windows 下断网需要 AppContainer / 防火墙规则，当前只能用代理黑洞兜底。');
      notes.push('WINDOWS_FS_NOT_ISOLATED: Job Object 只限制进程数 / 内存并保证子孙进程随之结束，不限制文件访问。');
      return plan('windows-job', available.powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodePowerShell(buildWindowsJobScript())], {
        degraded: true,
        env: {
          IRIS_SANDBOX_FILE: Buffer.from(String(binary), 'utf8').toString('base64'),
          IRIS_SANDBOX_ARGS: Buffer.from(args.map(quoteWindowsArg).join(' '), 'utf8').toString('base64'),
        },
      });
    }
    notes.push('WINDOWS_NO_POWERSHELL: 找不到 powershell.exe，无法建立 Job Object。');
  } else {
    notes.push(`UNSUPPORTED_PLATFORM: ${platform} 没有 OS 级沙箱实现。`);
  }
  if (!allowNetwork) notes.push('NETWORK_NOT_ENFORCED: 未能在 OS 层断网，只设置了代理黑洞（兜底）。');
  if (sandboxMode === 'required') {
    return { kind: 'unavailable', mode: sandboxMode, notes, degraded: true, refused: true };
  }
  return plan('none', binary, [...args]);
}

/** 审计里用的简短摘要（不含 profile 原文 / 参数）。 */
export function sandboxAuditSummary(plan) {
  if (!plan) return null;
  return {
    kind: plan.kind,
    mode: plan.mode,
    networkIsolated: Boolean(plan.networkIsolated),
    filesystemIsolated: Boolean(plan.filesystemIsolated),
    degraded: Boolean(plan.degraded),
    notes: (plan.notes || []).map(note => String(note).split(':')[0]),
  };
}

let cachedAvailability = null;

/**
 * 在真实机器上探测可用的沙箱工具（结果缓存）。bwrap 要真的跑一次空命令：容器 / 禁用用户命名空间时
 * 二进制存在但无法使用。
 */
export function probeSandboxAvailability({ platform = process.platform, spawnSyncImpl = spawnSync, existsImpl = fs.existsSync, refresh = false } = {}) {
  if (cachedAvailability && !refresh && cachedAvailability.platform === platform) return cachedAvailability;
  const result = { platform, sandboxExec: null, bwrap: null, powershell: null, notes: [] };
  if (platform === 'darwin') {
    if (existsImpl('/usr/bin/sandbox-exec')) result.sandboxExec = '/usr/bin/sandbox-exec';
  } else if (platform === 'linux') {
    for (const candidate of ['/usr/bin/bwrap', '/bin/bwrap', '/usr/local/bin/bwrap']) {
      if (!existsImpl(candidate)) continue;
      try {
        const probe = spawnSyncImpl(candidate, ['--unshare-all', '--die-with-parent', '--ro-bind', '/', '/', '--', '/bin/true'], { timeout: 4000, stdio: 'ignore' });
        if (probe.status === 0) { result.bwrap = candidate; break; }
        result.notes.push(`bwrap at ${candidate} failed (status ${probe.status})`);
      } catch (error) {
        result.notes.push(`bwrap at ${candidate} failed (${error?.message || error})`);
      }
    }
  } else if (platform === 'win32') {
    const root = process.env.SystemRoot || process.env.SYSTEMROOT || 'C:\\Windows';
    const candidate = path.win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    result.powershell = existsImpl(candidate) ? candidate : null;
  }
  cachedAvailability = result;
  return result;
}
