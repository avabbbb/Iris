#!/usr/bin/env node
// 本机启动器通道的命令行版（没有 Tauri 系统对话框时用，例如开发时单独跑 `npm run iris:agent`）：
//   node agent/folder-grant-cli.js <文件夹> [--modes read,write,exec] [--ttl-hours 8]
//   node agent/folder-grant-cli.js --list
//   node agent/folder-grant-cli.js --revoke <grantId>
//   node agent/folder-grant-cli.js --stop-all
// 只在本机终端运行：持久 token 走 header、不带 Origin，网页无法冒充这条通道。
//
// 【仅开发】加固后（2026-12-20）含 write / exec 的授权只接受 Tauri 桌面版（持有启动器密钥）；
// 这个 CLI 只能签 read 授权，除非 Agent 以 IRIS_LOCAL_ACCESS_DEV=1 启动（开发模式，回执标 :dev）。
import path from 'node:path';
import { loadAgentConfig } from './config.js';

async function main(argv) {
  const config = loadAgentConfig(false);
  if (!config?.url || !config?.token) {
    console.error('找不到本机 Iris Agent 配置（先启动 Agent）。');
    return 1;
  }
  const headers = { 'content-type': 'application/json', 'x-iris-agent-token': config.token };
  const call = async (method, route, body) => {
    const res = await fetch(`${config.url}${route}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload.ok === false) throw new Error(payload?.error?.message || `HTTP ${res.status}`);
    return payload;
  };
  const flag = name => {
    const index = argv.indexOf(name);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  if (argv.includes('--list')) {
    console.log(JSON.stringify((await call('GET', '/local-access/status')).grants, null, 2));
    return 0;
  }
  if (argv.includes('--stop-all')) {
    console.log(JSON.stringify(await call('POST', '/local-access/stop-all', { reason: 'cli' }), null, 2));
    return 0;
  }
  if (flag('--revoke')) {
    console.log(JSON.stringify(await call('POST', '/local-access/grants/revoke', { grantId: flag('--revoke') }), null, 2));
    return 0;
  }
  const dir = argv.find(item => !item.startsWith('--') && item !== flag('--modes') && item !== flag('--ttl-hours'));
  if (!dir) {
    console.error('用法：node agent/folder-grant-cli.js <文件夹> [--modes read,write,exec] [--ttl-hours 8]');
    return 1;
  }
  const modes = (flag('--modes') || 'read').split(',');
  const ttlHours = Number(flag('--ttl-hours')) || 8;
  if (/write|exec/.test(String(flag('--modes') || ''))) {
    console.warn('[仅开发] write/exec 授权需要 Agent 以 IRIS_LOCAL_ACCESS_DEV=1 启动；正式使用请在 Iris 桌面版里用系统对话框授权。');
  }
  const { grant } = await call('POST', '/local-access/grants/issue', {
    path: path.resolve(dir),
    modes,
    ttlMs: ttlHours * 3600_000,
    issuedBy: 'cli',
  });
  console.log(JSON.stringify(grant, null, 2));
  return 0;
}

main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
