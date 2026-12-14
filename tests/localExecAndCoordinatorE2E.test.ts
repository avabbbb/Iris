import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createWorkflowProject, useWorkflowStore } from '../components/workflow/store';
import {
  delegateToExternalAgent,
  probeExternalAgents,
  resolveExternalCliCommand,
  resolveWindowsCmdShim,
} from '../agent/external-agent-bridge.js';
import { probeLocalExecRuntimes } from '../agent/local-exec-runner.js';
import { createStudioBridgeConnector } from '../integrations/studio/shared/bridge-heartbeat.js';
import { sharedAssetPartitionStore } from '../services/agentAssetLineage';
import { IrisAgentCoordinator, planDynamicConcurrency } from '../services/agentCoordinator';
import { toolApprovalFor } from '../services/agentToolPolicy';
import { createCreativeWorkbenchTools } from '../services/creativeAgentTools';
import {
  fetchByoaAssetBlob,
  fetchByoaConversations,
  probeLocalExecutionCapabilities,
  runControlledLocalExecViaBridge,
  shareByoaConversationTurn,
  subscribeByoaLiveEvents,
  type ByoaSharedTurn,
} from '../services/localExecBridgeClient';
import type { ManagedAgentConnection } from '../services/managedAgentConnection';
import {
  dispatchLiveHostAction,
  fetchLiveCreativeHosts,
} from '../services/studio/liveHostBridgeClient';
import {
  subscribeStudioExecutionEvents,
  useAgentExecutionStore,
  type StudioExecutionEvent,
} from '../stores/useAgentExecutionStore';
import { useAgentConnectionStore } from '../stores/useAgentConnectionStore';
import { useCanvasAgentStore } from '../stores/useCanvasAgentStore';

async function waitFor<T>(fn: () => Promise<T | null> | T | null, timeoutMs = 10_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch { /* retry */ }
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  throw new Error('Timed out waiting for local Iris Bridge.');
}

describe('Tier 2/3 Controlled Local Exec, External Agent Bridge, DAG Coordinator & Studio Connector E2E', () => {
  let tmpDir: string;
  let agentProc: ChildProcess | null = null;
  let connection: ManagedAgentConnection;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-tier23-e2e-'));
    const configPath = path.join(tmpDir, 'agent.json');
    agentProc = spawn(process.execPath, ['agent/index.js'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        HOME: tmpDir,
        IRIS_AGENT_HOME: tmpDir,
        IRIS_PROJECT_DIR: tmpDir,
        IRIS_AGENT_CONFIG: configPath,
        IRIS_AGENT_PORT: '0',
        IRIS_WORKSPACE_DIR: path.join(tmpDir, 'workspace'),
        IRIS_WORKSPACE_ONLY: '1',
        IRIS_WEB_DISCOVERY: path.join(tmpDir, 'web.json'),
        IRIS_BROWSER_LAUNCH_STATE: path.join(tmpDir, 'browser-launch.json'),
      },
      stdio: 'ignore',
    });

    const cfg = await waitFor<{ url: string; token: string }>(() => {
      if (!fs.existsSync(configPath)) return null;
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      return parsed.url && parsed.token && !/:17373\b/.test(parsed.url) ? parsed : null;
    });
    connection = { state: 'ready', url: cfg.url, token: cfg.token, managed: false };

    await waitFor(async () => {
      const res = await fetch(`${connection.url}/health`);
      return res.status === 200 ? true : null;
    });
  }, 15_000);

  afterAll(() => {
    useAgentConnectionStore.getState().reset();
    try { agentProc?.kill(); } catch { /* ignore */ }
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  beforeEach(() => {
    useAgentExecutionStore.getState().resetAll();
  });

  it('1. Controlled Local Exec enforces approval, directory containment & secret scrubbing, harvests real FFmpeg outputs into sharedAssetPartitionStore & promotes to Canvas', async () => {
    const project = createWorkflowProject('Local Exec Loop');
    useWorkflowStore.setState({ projects: [project], activeProjectId: project.id });

    const caps = await probeLocalExecutionCapabilities(connection, fetch);
    expect(caps.bridgeOnline).toBe(true);
    expect(caps.runtimes.node?.installed).toBe(true);
    const localRuntimes = probeLocalExecRuntimes();
    expect(caps.runtimes.ffmpeg?.installed).toBe(localRuntimes.ffmpeg.installed);

    const execDir = path.join(tmpDir, 'exec-sandbox');
    fs.mkdirSync(execDir, { recursive: true });

    // Unapproved exec MUST fail closed (403 EXEC_APPROVAL_REQUIRED)
    const denied = await runControlledLocalExecViaBridge({
      runtime: 'node',
      args: ['-e', 'console.log("blocked")'],
      authorizedDir: execDir,
      projectId: project.id,
      approved: false,
    }, connection, fetch);
    expect(denied.ok).toBe(false);
    expect(denied.error?.code).toBe('EXEC_APPROVAL_REQUIRED');

    // Path traversal MUST fail closed (403 PATH_OUTSIDE_AUTHORIZED_DIR)
    const escape = await runControlledLocalExecViaBridge({
      runtime: 'node',
      args: ['../escape.js'],
      authorizedDir: execDir,
      projectId: project.id,
      approved: true,
    }, connection, fetch);
    expect(escape.ok).toBe(false);
    expect(escape.error?.code).toBe('PATH_OUTSIDE_AUTHORIZED_DIR');

    // Secret env vars MUST be scrubbed from child process AND artifact auto-ingested into live sharedAssetPartitionStore!
    const envAudit = await runControlledLocalExecViaBridge({
      runtime: 'node',
      args: [
        '-e',
        'const fs=require("fs"); const leaked=Object.keys(process.env).filter(k=>/TOKEN|SECRET|API_KEY/i.test(k)); fs.writeFileSync("out/env_audit.json", JSON.stringify({ leakedCount: leaked.length }));',
      ],
      authorizedDir: execDir,
      outputSubdir: 'out',
      projectId: project.id,
      approved: true,
      label: 'env isolation check',
    }, connection, fetch);
    expect(envAudit.ok).toBe(true);
    expect(envAudit.artifacts.some(a => a.filename === 'env_audit.json' && Boolean(a.sha256))).toBe(true);
    const auditJson = JSON.parse(fs.readFileSync(path.join(execDir, 'out', 'env_audit.json'), 'utf8'));
    expect(auditJson.leakedCount).toBe(0);

    // Real FFmpeg keyframe generation when installed on this workstation
    let promotedAssetId = envAudit.artifacts[0].assetId;
    if (localRuntimes.ffmpeg.installed) {
      const ffDir = path.join(tmpDir, 'ffmpeg-real');
      fs.mkdirSync(ffDir, { recursive: true });
      const ffRun = await runControlledLocalExecViaBridge({
        runtime: 'ffmpeg',
        args: ['-y', '-f', 'lavfi', '-i', 'color=c=navy:s=320x180:d=1', '-frames:v', '1', 'frames/shot_001.png'],
        authorizedDir: ffDir,
        outputSubdir: 'frames',
        projectId: project.id,
        approved: true,
        label: 'ffmpeg real keyframe extract',
      }, connection, fetch);
      expect(ffRun.ok).toBe(true);
      const pngAsset = ffRun.artifacts.find(a => a.filename === 'shot_001.png' && a.kind === 'image');
      expect(pngAsset).toBeDefined();
      promotedAssetId = pngAsset!.assetId;
    }

    // Verify artifact is live inside sharedAssetPartitionStore (same source read by AgentChatPageSidebar)
    const liveAssets = sharedAssetPartitionStore.list({ projectId: project.id, partition: 'agent' });
    expect(liveAssets.some(a => a.assetId === promotedAssetId)).toBe(true);

    // Promote directly onto Canvas via `iris_canvas_lineage.promote_agent_asset_to_canvas` (no re-upload!)
    expect(toolApprovalFor('iris_canvas_lineage', { action: 'promote_agent_asset_to_canvas' })).toEqual({ tier: 'write' });
    expect(toolApprovalFor('iris_canvas_lineage', { action: 'sync_bridge_assets' })).toEqual({ tier: 'read' });

    const tools = createCreativeWorkbenchTools({ projectId: project.id });
    const lineageTool = tools.find(t => t.name === 'iris_canvas_lineage')!;
    const promoted = await lineageTool.execute('call-promote', {
      action: 'promote_agent_asset_to_canvas',
      assetId: promotedAssetId,
    });
    const details = promoted.details as { ok: boolean; nodeId: string };
    expect(details.ok).toBe(true);
    const updatedProj = useWorkflowStore.getState().projects.find(p => p.id === project.id)!;
    expect(updatedProj.nodes.some(n => n.id === details.nodeId)).toBe(true);
  }, 25_000);

  it('2. External Personal Agent Bridge probes real Codex/Claude availability and harvests delegated artifacts cleanly', async () => {
    const probed = probeExternalAgents();
    expect(typeof probed.codex.installed).toBe('boolean');
    expect(typeof probed.claude.installed).toBe('boolean');

    const delegateDir = path.join(tmpDir, 'codex-task');
    fs.mkdirSync(delegateDir, { recursive: true });

    await expect(delegateToExternalAgent({
      agent: 'codex',
      prompt: 'test',
      authorizedDir: delegateDir,
      approved: false,
    })).rejects.toMatchObject({ code: 'DELEGATION_APPROVAL_REQUIRED' });

    const result = await delegateToExternalAgent(
      {
        agent: 'codex',
        prompt: '生成镜头拆解 JSON 清单',
        authorizedDir: delegateDir,
        projectId: 'proj_codex',
        lineageSnapshot: { nodeCount: 2 },
        approved: true,
      },
      {
        spawnImpl: (_bin: string, argv: string[], opts: SpawnOptions) => {
          expect(opts.stdio).toEqual(['ignore', 'pipe', 'pipe']);
          expect(argv.slice(0, 7)).toEqual(['exec', '--json', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-C', opts.cwd]);
          return spawn(process.execPath, [
            '-e',
            'process.stdin.resume(); process.stdin.on("end", () => { const fs=require("fs"); const ctx=JSON.parse(fs.readFileSync(process.env.IRIS_TASK_CONTEXT,"utf8")); fs.writeFileSync(ctx.outputDirectory + "/storyboard.json", JSON.stringify({ projectId: ctx.projectId, scenes: 5 })); console.log(JSON.stringify({ type: "agent_message", message: "Completed 5-scene storyboard" })); });',
          ], opts);
        },
      },
    );
    expect(result.ok).toBe(true);
    expect(result.protocol).toBe('codex-exec-jsonl');
    expect(result.summary).toContain('5-scene storyboard');
    expect(result.artifacts.some(a => a.filename === 'storyboard.json' && a.origin === 'codex')).toBe(true);
  });

  it('3. True Multi-Agent DAG Coordinator: dynamic concurrency, Spatial Presence, Self-QA strategy recovery & mid-flight goal amendment', async () => {
    expect(planDynamicConcurrency([
      { taskId: 'a', dependsOn: ['b'] },
      { taskId: 'b', dependsOn: ['a'] },
    ]).valid).toBe(false);

    const paidPlan = planDynamicConcurrency(
      Array.from({ length: 10 }, (_, i) => ({ taskId: `shot_${i}`, estimatedCostUsd: 0.25 })),
      { quotaCap: 10, riskCap: 8 },
    );
    expect(paidPlan.valid).toBe(true);
    expect(paidPlan.recommendedConcurrency).toBe(3); // Conservative production cap vs 100 stress ceiling!

    const events: StudioExecutionEvent[] = [];
    const unsub = subscribeStudioExecutionEvents(e => events.push(e));
    const coordinator = new IrisAgentCoordinator();
    const scopedInputs: Record<string, readonly string[]> = {};

    const outcome = await coordinator.runGoal({
      goalId: 'goal_dag_1',
      projectId: 'proj_dag',
      title: '拆镜 + 质检恢复 + 竖屏裁切',
      budgetCapUsd: 2.0,
      tasks: [
        {
          taskId: 'split',
          title: '镜头拆解',
          role: '拆镜 Agent',
          contextNodeIds: ['node_src_video'],
          cardNodeId: 'card_split',
          strategies: [{
            name: 'local-split',
            tier: 'fast-path',
            execute: async () => {
              coordinator.amendGoal('goal_dag_1', {
                note: '用户中途取消旧海报、改出 9:16 竖屏',
                cancelTaskIds: ['legacy_poster'],
                addTasks: [{
                  taskId: 'crop_9x16',
                  title: '9:16 竖屏裁切',
                  dependsOn: ['repair'],
                  strategies: [{
                    name: 'sandbox-crop',
                    tier: 'fast-path',
                    execute: async (ctx) => {
                      scopedInputs.crop_9x16 = ctx.upstreamAssetIds;
                      return { ok: true, output: { ratio: '9:16' }, producedAssetIds: ['asset_9x16'] };
                    },
                  }],
                }],
              });
              return { ok: true, output: { count: 2 }, producedAssetIds: ['asset_kf1', 'asset_kf2'] };
            },
          }],
        },
        {
          taskId: 'repair',
          title: '零漂移精修',
          role: '精修 Agent',
          dependsOn: ['split'],
          contextNodeIds: ['node_kf1'],
          strategies: [
            {
              name: 'v1-bad-black',
              tier: 'fast-path',
              execute: async (ctx) => {
                scopedInputs.repair = ctx.upstreamAssetIds;
                return { ok: true, output: { blackFrame: true }, producedAssetIds: ['asset_bad'] };
              },
            },
            {
              name: 'v2-clean-composite',
              tier: 'fast-path',
              execute: async () => ({
                ok: true,
                output: { blackFrame: false },
                producedAssetIds: ['asset_repaired_ok'],
              }),
            },
          ],
          verify: (res) => {
            const bad = Boolean((res.output as { blackFrame?: boolean })?.blackFrame);
            return {
              passed: !bad,
              checkedAt: new Date().toISOString(),
              checks: [{ name: 'black_frame_check', passed: !bad, detail: bad ? '检测到黑帧' : '通过' }],
              summary: bad ? '黑帧异常触发策略切换' : '质检通过',
            };
          },
        },
        {
          taskId: 'legacy_poster',
          title: '旧版横屏海报',
          dependsOn: ['repair'],
          strategies: [{ name: 'unused', tier: 'fast-path', execute: async () => ({ ok: true }) }],
        },
      ],
    });
    unsub();

    expect(outcome.ok).toBe(true);
    expect(events.some(e => e.type === 'recovery.switched' && e.fromStrategy === 'v1-bad-black' && e.toStrategy === 'v2-clean-composite')).toBe(true);
    expect(outcome.tasks.find(t => t.taskId === 'legacy_poster')?.status).toBe('cancelled');
    expect(outcome.tasks.find(t => t.taskId === 'crop_9x16')?.status).toBe('completed');
    expect(scopedInputs.repair).toEqual(['asset_kf1', 'asset_kf2']);
    expect(scopedInputs.crop_9x16).toEqual(['asset_repaired_ok']);
    expect(events.some(e => e.type === 'agent.presence' && e.presence.state === 'verifying')).toBe(true);
    expect(useCanvasAgentStore.getState().live.card_split?.phase).toBe('done');
  });

  it('4. Shared Studio Host Panel Connector (`createStudioBridgeConnector`) completes real Resolve & AE heartbeat and Media Pool action round-trip', async () => {
    let importedFile = '';
    const resolvePanel = createStudioBridgeConnector({
      host: 'resolve',
      bridgeUrl: connection.url,
      token: connection.token,
      fetchImpl: fetch,
      readContext: async () => ({
        documentId: 'resolve_doc_1',
        documentName: 'Main_Commercial_Edit',
        capabilities: ['context.read', 'media_pool.import'],
        timeline: { name: 'TL_Master', fps: 24 },
      }),
      actionHandlers: {
        import_media_pool_candidate: async (payload: { filename?: string }) => {
          importedFile = String(payload.filename || '');
          return { imported: true, bin: 'Iris Candidates' };
        },
      },
    });
    const aePanel = createStudioBridgeConnector({
      host: 'after-effects',
      bridgeUrl: connection.url,
      token: connection.token,
      fetchImpl: fetch,
      readContext: async () => ({
        documentId: 'ae_comp_7',
        documentName: 'LowerThird_Motion',
        capabilities: ['context.read', 'comp.inspect'],
      }),
    });

    await resolvePanel.sendHeartbeatOnce();
    await aePanel.sendHeartbeatOnce();

    const live = await fetchLiveCreativeHosts(connection, fetch);
    expect(live.bridgeOnline).toBe(true);
    expect(live.hosts.map(h => h.host)).toEqual(expect.arrayContaining(['resolve', 'after-effects']));

    const dispatchTask = dispatchLiveHostAction({
      host: 'resolve',
      action: 'import_media_pool_candidate',
      expectedDocumentId: 'resolve_doc_1',
      payload: { filename: 'graded_hero_01.png' },
      wait: true,
      timeoutMs: 5000,
    }, connection, fetch);

    await new Promise(resolve => setTimeout(resolve, 100));
    await resolvePanel.pollAndExecuteOnce();
    const settled = await dispatchTask;
    expect(settled.ok).toBe(true);
    expect(importedFile).toBe('graded_hero_01.png');

    await resolvePanel.stop();
    await aePanel.stop();
  });

  it('5. BYOA Live SSE Hot-Push (`subscribeByoaLiveEvents`), Authenticated Binary Asset Download (`/agent-inbox/:id/content`) & Shared BYOA Dialogue E2E', async () => {
    const inboxDir = path.join(tmpDir, '.iris', 'agent-inbox');
    fs.mkdirSync(inboxDir, { recursive: true });
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00,
      0x08, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x77,
      0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
    ]);
    const filePath = path.join(inboxDir, 'codex_live_sse_shot.png');
    fs.writeFileSync(filePath, pngBytes);
    fs.writeFileSync(`${filePath}.meta.json`, JSON.stringify({ origin: 'codex', prompt: 'Live SSE keyframe' }), 'utf8');

    let sseConnected = false;
    const receivedAssets: Array<{ assetId: string; filename: string }> = [];
    const receivedTurns: ByoaSharedTurn[] = [];
    const unsub = subscribeByoaLiveEvents({
      projectId: 'proj_sse_e2e',
      onConnected: () => { sseConnected = true; },
      onAsset: asset => { receivedAssets.push({ assetId: asset.assetId, filename: asset.filename }); },
      onTurn: turn => { receivedTurns.push(turn); },
    }, connection, fetch);

    try {
      await waitFor(() => (sseConnected ? true : null), 5000);

      // 1. Trigger inbox scan -> verifies real-time SSE `agent_inbox_ingested` hot-push with zero manual refresh
      const scanRes = await fetch(`${connection.url}/agent-inbox/scan`, {
        method: 'POST',
        headers: { 'x-iris-agent-token': connection.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: 'default' }),
      });
      expect(scanRes.status).toBe(200);

      const hotAsset = await waitFor(
        () => receivedAssets.find(item => item.filename === 'codex_live_sse_shot.png') || null,
        5000,
      );
      expect(hotAsset.filename).toBe('codex_live_sse_shot.png');

      // 2. Unauthenticated content download must fail closed (401)
      const unauthRes = await fetch(`${connection.url}/agent-inbox/${encodeURIComponent(hotAsset.assetId)}/content`);
      expect(unauthRes.status).toBe(401);

      // 3. Authenticated binary download returns exact PNG bytes
      const pulled = await fetchByoaAssetBlob(hotAsset.assetId, connection, fetch);
      expect(pulled.ok).toBe(true);
      if (pulled.ok) {
        expect(pulled.mimeType).toContain('image/png');
        const downloaded = pulled.bytes;
        expect(downloaded.byteLength).toBe(pngBytes.byteLength);
        expect(downloaded[0]).toBe(0x89);
        expect(downloaded[1]).toBe(0x50);
        expect(downloaded[2]).toBe(0x4e);
        expect(downloaded[3]).toBe(0x47);
      }

      // 4. Push shared BYOA Codex dialogue turn -> arrives live over SSE & persists in GET /external-agents/conversations
      const shared = await shareByoaConversationTurn({
        agent: 'codex',
        projectId: 'proj_sse_e2e',
        prompt: '用外部多模态模型出图并同步 Iris',
        summary: '已生成 codex_live_sse_shot.png 并推送至 Iris',
        steps: ['generate_image', 'push_inbox'],
        artifacts: [{ assetId: hotAsset.assetId, kind: 'image', filename: hotAsset.filename, origin: 'codex' }],
      }, connection, fetch);
      expect(shared.ok).toBe(true);

      const hotTurn = await waitFor(
        () => receivedTurns.find(t => t.agent === 'codex' && t.summary.includes('codex_live_sse_shot.png')) || null,
        5000,
      );
      expect(hotTurn.artifacts[0]?.filename).toBe('codex_live_sse_shot.png');

      const listed = await fetchByoaConversations('proj_sse_e2e', connection, fetch);
      expect(listed.bridgeOnline).toBe(true);
      expect(listed.turns.some(t => t.turnId === hotTurn.turnId)).toBe(true);
    } finally {
      unsub();
    }
  }, 15_000);

  it('6. Windows BYOA CLI auto-detection unwraps npm .cmd shims (codex.js & claude.exe) cleanly with shell: false', () => {
    const codexShim = [
      '@ECHO off',
      'SET dp0=%~dp0',
      'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*',
    ].join('\r\n');
    const claudeShim = [
      '@ECHO off',
      'SET dp0=%~dp0',
      '"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*',
    ].join('\r\n');

    const fakeFs: Record<string, string> = {
      'C:\\Users\\demo\\AppData\\Roaming\\npm\\codex.cmd': codexShim,
      'C:\\Users\\demo\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.js': '// codex',
      'C:\\Users\\demo\\AppData\\Roaming\\npm\\claude.cmd': claudeShim,
      'C:\\Users\\demo\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe': 'MZ',
    };
    const existsSync = (p: string) => Object.prototype.hasOwnProperty.call(fakeFs, p);
    const readFileSync = (p: string) => fakeFs[p] || '';

    const unwrappedCodex = resolveWindowsCmdShim('C:\\Users\\demo\\AppData\\Roaming\\npm\\codex.cmd', {
      existsSync,
      readFileSync,
      execPath: 'C:\\Program Files\\nodejs\\node.exe',
    });
    expect(unwrappedCodex).toEqual({
      command: 'C:\\Program Files\\nodejs\\node.exe',
      prefixArgs: ['C:\\Users\\demo\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.js'],
      resolvedPath: 'C:\\Users\\demo\\AppData\\Roaming\\npm\\codex.cmd',
      kind: 'node-via-cmd',
    });

    const unwrappedClaude = resolveWindowsCmdShim('C:\\Users\\demo\\AppData\\Roaming\\npm\\claude.cmd', {
      existsSync,
      readFileSync,
      execPath: 'C:\\Program Files\\nodejs\\node.exe',
    });
    expect(unwrappedClaude).toEqual({
      command: 'C:\\Users\\demo\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe',
      prefixArgs: [],
      resolvedPath: 'C:\\Users\\demo\\AppData\\Roaming\\npm\\claude.cmd',
      kind: 'exe-via-cmd',
    });

    const resolvedViaWhere = resolveExternalCliCommand('codex', {
      platform: 'win32',
      env: { APPDATA: 'C:\\Users\\demo\\AppData\\Roaming' },
      existsSync,
      readFileSync,
      execPath: 'C:\\Program Files\\nodejs\\node.exe',
      spawnSync: () => ({
        status: 0,
        stdout: 'C:\\Users\\demo\\AppData\\Roaming\\npm\\codex\r\nC:\\Users\\demo\\AppData\\Roaming\\npm\\codex.cmd\r\n',
      }),
    });
    expect(resolvedViaWhere.kind).toBe('node-via-cmd');
    expect(resolvedViaWhere.command).toBe('C:\\Program Files\\nodejs\\node.exe');
    expect(resolvedViaWhere.prefixArgs[0]).toContain('codex.js');
  });
});
