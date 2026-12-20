/**
 * 内置 Agent 的本地访问工具（本地访问 P0，2026-12-20）。
 *
 * 工具定义来自 tools/iris/agent-tools.js 的 LOCAL_ACCESS_TOOL_SPECS；只有同时满足
 *   1. 本机 Runtime 已连接（useAgentConnectionStore.status === 'ready'），
 *   2. Runtime 声明支持本地访问（/exec/capabilities 或 /local-access/status），
 *   3. 页面在桌面版（Tauri）或本机开发页（loopback http），
 * 才会注册；纯网页版永远返回空列表。
 *
 * 审批：读 = read 自动放行；写 / 执行 / 委派按 agentToolPolicy 的 prompt 策略逐次确认（含 yolo，委派回合直接拒绝）。
 * 用户点「允许」时确认卡向 Runtime 申请一次性凭证（localApprovalBroker），工具执行时取走随请求发送。
 */
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { Type } from 'typebox';
import { getLocalAccessToolSpecs } from '../tools/iris/agent-tools.js';
import { useAgentConnectionStore } from '../stores/useAgentConnectionStore';
import { localApprovalBroker, type LocalApprovalBroker } from './localApprovalBroker';
import {
  delegateExternalAgentViaBridge,
  fetchLocalAccessStatus,
  hostAllowsLocalAccess,
  listLocalFolder,
  localAccessSupportState,
  setLocalAccessSupport,
  pickLocalFolderGrant,
  readLocalFile,
  runControlledLocalExecViaBridge,
  writeLocalFile,
  type LocalGrantMode,
} from './localExecBridgeClient';

let probing: Promise<void> | null = null;

async function refreshLocalAccessSupport(): Promise<void> {
  if (probing) return probing;
  probing = fetchLocalAccessStatus()
    .then(result => { setLocalAccessSupport(result.ok && result.enabled === true); })
    .catch(() => { setLocalAccessSupport(false); })
    .finally(() => { probing = null; });
  return probing;
}

export interface LocalAccessToolClient {
  fetchLocalAccessStatus: typeof fetchLocalAccessStatus;
  pickLocalFolderGrant: typeof pickLocalFolderGrant;
  listLocalFolder: typeof listLocalFolder;
  readLocalFile: typeof readLocalFile;
  writeLocalFile: typeof writeLocalFile;
  runControlledLocalExecViaBridge: typeof runControlledLocalExecViaBridge;
  delegateExternalAgentViaBridge: typeof delegateExternalAgentViaBridge;
}

const DEFAULT_CLIENT: LocalAccessToolClient = {
  fetchLocalAccessStatus,
  pickLocalFolderGrant,
  listLocalFolder,
  readLocalFile,
  writeLocalFile,
  runControlledLocalExecViaBridge,
  delegateExternalAgentViaBridge,
};

export interface LocalAccessToolOptions {
  projectId: string;
  /** 测试注入；缺省读连接状态 / 探测缓存 / 页面宿主。 */
  runtimeConnected?: boolean;
  localAccessSupported?: boolean;
  hostAllowed?: boolean;
  broker?: Pick<LocalApprovalBroker, 'take'>;
  client?: LocalAccessToolClient;
}

/** 当前是否应当暴露本地访问工具。 */
export function localAccessToolsVisible(options: Omit<LocalAccessToolOptions, 'projectId' | 'broker' | 'client'> = {}): boolean {
  const runtimeConnected = options.runtimeConnected ?? useAgentConnectionStore.getState().status === 'ready';
  const hostAllowed = options.hostAllowed ?? hostAllowsLocalAccess();
  const supported = options.localAccessSupported ?? localAccessSupportState() === true;
  if (options.localAccessSupported === undefined && runtimeConnected && hostAllowed && localAccessSupportState() === null) {
    // 还没探测过：后台探测一次，下一轮注册（本轮不暴露，fail closed）。
    void refreshLocalAccessSupport();
  }
  return getLocalAccessToolSpecs({ runtimeConnected, localAccessSupported: supported, hostAllowed }).length > 0;
}

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }], details: value });

function fail(error: { code?: string; message?: string } | undefined, fallback: string): never {
  throw new Error(`${error?.message || fallback}${error?.code ? `（${error.code}）` : ''}`);
}

/**
 * 创建本地访问工具（未经审批闸的裸工具；调用方用 gateTool(tool, guard) 包一层）。不可见时返回空数组。
 */
export function createLocalAccessAgentTools(options: LocalAccessToolOptions): AgentTool[] {
  const runtimeConnected = options.runtimeConnected ?? useAgentConnectionStore.getState().status === 'ready';
  const hostAllowed = options.hostAllowed ?? hostAllowsLocalAccess();
  if (options.localAccessSupported === undefined && runtimeConnected && hostAllowed && localAccessSupportState() === null) void refreshLocalAccessSupport();
  const supported = options.localAccessSupported ?? localAccessSupportState() === true;
  const specs = getLocalAccessToolSpecs({ runtimeConnected, localAccessSupported: supported, hostAllowed });
  if (!specs.length) return [];
  const client = options.client ?? DEFAULT_CLIENT;
  const broker = options.broker ?? localApprovalBroker;
  const projectId = options.projectId;

  const run = async (name: string, params: Record<string, unknown>) => {
    switch (name) {
      case 'iris_local_folders': {
        if (params.action === 'request') {
          const modes = (Array.isArray(params.modes) ? params.modes : ['read']).filter((m): m is LocalGrantMode => m === 'read' || m === 'write' || m === 'exec');
          const picked = await client.pickLocalFolderGrant(modes.length ? modes : ['read']);
          if (picked.ok === false) fail(picked.error, '授权文件夹失败');
          return text(picked.grant ? { granted: true, grant: picked.grant } : { granted: false, note: '用户取消了文件夹选择。' });
        }
        const status = await client.fetchLocalAccessStatus();
        if (status.ok === false) fail(status.error, '读取文件夹授权失败');
        return text({ grants: status.grants, ...(status.grants.length ? {} : { note: '还没有授权文件夹：用 action=request 让用户在系统对话框里选一个。' }) });
      }
      case 'iris_local_list': {
        const result = await client.listLocalFolder({ grantId: String(params.grantId || ''), ...(typeof params.path === 'string' ? { path: params.path } : {}) });
        if (result.ok === false) fail(result.error, '列目录失败');
        return text(result);
      }
      case 'iris_local_read': {
        const result = await client.readLocalFile({
          grantId: String(params.grantId || ''),
          path: String(params.path || ''),
          ...(typeof params.maxBytes === 'number' ? { maxBytes: params.maxBytes } : {}),
        });
        if (result.ok === false) fail(result.error, '读文件失败');
        return text(result);
      }
      case 'iris_local_write': {
        const approvalToken = await broker.take(name, params);
        const result = await client.writeLocalFile({
          grantId: String(params.grantId || ''),
          path: String(params.path || ''),
          content: String(params.content ?? ''),
          ...(params.encoding === 'base64' || params.encoding === 'utf8' ? { encoding: params.encoding } : {}),
          ...(typeof params.overwrite === 'boolean' ? { overwrite: params.overwrite } : {}),
          approvalToken,
        });
        if (result.ok === false) fail(result.error, '写文件失败');
        return text(result);
      }
      case 'iris_local_exec': {
        const approvalToken = await broker.take(name, params);
        const result = await client.runControlledLocalExecViaBridge({
          grantId: String(params.grantId || ''),
          runtime: params.runtime as 'ffmpeg' | 'ffprobe' | 'node' | 'python',
          args: Array.isArray(params.args) ? params.args.map(String) : [],
          ...(typeof params.outputSubdir === 'string' ? { outputSubdir: params.outputSubdir } : {}),
          ...(typeof params.timeoutMs === 'number' ? { timeoutMs: params.timeoutMs } : {}),
          ...(typeof params.label === 'string' ? { label: params.label } : {}),
          // 默认断网；只有模型显式要联网时才透传（参与批准哈希，确认卡上写「需要联网」，桌面版原生框再确认一次）。
          ...(params.allowNetwork === true ? { allowNetwork: true } : {}),
          projectId,
          approvalToken,
        });
        if (!result.ok && result.error) fail(result.error, '本地执行失败');
        return text({
          ok: result.ok,
          exitCode: result.exitCode,
          elapsedMs: result.elapsedMs,
          stdout: (result.stdout || '').slice(-4000),
          stderr: (result.stderr || '').slice(-2000),
          artifacts: result.artifacts.map(a => ({ assetId: a.assetId, filename: a.filename, kind: a.kind })),
        });
      }
      case 'iris_local_delegate': {
        const approvalToken = await broker.take(name, params);
        const result = await client.delegateExternalAgentViaBridge({
          grantId: String(params.grantId || ''),
          agent: params.agent as 'codex' | 'claude',
          prompt: String(params.prompt || ''),
          ...(typeof params.timeoutMs === 'number' ? { timeoutMs: params.timeoutMs } : {}),
          projectId,
          approvalToken,
        });
        if (!result.ok) fail(result.error, '委派失败');
        return text({
          ok: true,
          protocol: result.protocol,
          summary: result.summary,
          artifacts: result.artifacts.map(a => ({ assetId: a.assetId, filename: a.filename, kind: a.kind })),
        });
      }
      default:
        throw new Error(`未知本地工具：${name}`);
    }
  };

  return specs.map(spec => ({
    name: spec.name,
    label: spec.command,
    description: spec.description,
    parameters: Type.Unsafe(spec.inputSchema as Record<string, unknown>),
    execute: async (_toolCallId: string, params: unknown) => run(spec.name, (params ?? {}) as Record<string, unknown>),
  }) as AgentTool);
}
