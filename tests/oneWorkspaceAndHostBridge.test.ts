import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorkflowNode } from '../components/workflow/constants';
import { createWorkflowProject } from '../components/workflow/store';
import { CreativeHostBridge } from '../agent/creative-host-bridge.js';
import {
  buildUnifiedAssetId,
  loadWorkspaceFromBridge,
  loadWorkspaceFromDirectory,
  mergeWorkspaceRevisions,
  ONE_WORKSPACE_SCHEMA,
  resolveAssetAvailability,
  saveWorkspaceToBridge,
  saveWorkspaceToDirectory,
  type OneWorkspaceDocument,
  type UnifiedAssetRecord,
} from '../services/oneWorkspace';
import {
  dispatchLiveHostAction,
  fetchLiveCreativeHosts,
} from '../services/studio/liveHostBridgeClient';
import { toolApprovalFor } from '../services/agentToolPolicy';
import type { ManagedAgentConnection } from '../services/managedAgentConnection';

async function waitFor<T>(fn: () => Promise<T | null> | T | null, timeoutMs = 8_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch { /* retry */ }
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  throw new Error('Timed out waiting for local Iris Bridge process.');
}

describe('Web-first, Local-enhanced: Live Host Bridge & One Workspace E2E', () => {
  let tmpDir: string;
  let agentProc: ChildProcess | null = null;
  let connection: ManagedAgentConnection;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-one-workspace-'));
    const configPath = path.join(tmpDir, 'agent.json');
    const env = {
      ...process.env,
      HOME: tmpDir,
      IRIS_AGENT_HOME: tmpDir,
      IRIS_AGENT_CONFIG: configPath,
      IRIS_AGENT_PORT: '0',
      IRIS_WORKSPACE_DIR: path.join(tmpDir, 'workspace'),
      IRIS_WORKSPACE_ONLY: '1',
      IRIS_WEB_DISCOVERY: path.join(tmpDir, 'web.json'),
      IRIS_BROWSER_LAUNCH_STATE: path.join(tmpDir, 'browser-launch.json'),
    };
    agentProc = spawn(process.execPath, ['agent/index.js'], { cwd: process.cwd(), env, stdio: 'ignore' });
    const cfg = await waitFor<{ url: string; token: string }>(() => {
      if (!fs.existsSync(configPath)) return null;
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      return parsed.token && parsed.url && !/:17373\b/.test(parsed.url) ? parsed : null;
    });
    connection = {
      state: 'ready',
      url: cfg.url,
      token: cfg.token,
      managed: false,
    };
    await waitFor(async () => {
      const res = await fetch(`${connection.url}/health`);
      return res.status === 200 ? true : null;
    });
  }, 15_000);

  afterAll(() => {
    try { agentProc?.kill(); } catch { /* ignore */ }
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it('enforces origin & token security and supports real-time bidirectional Resolve host actions with path redaction', async () => {
    // 1. Untrusted origin blocked (403); missing token blocked (401)
    const evilRes = await fetch(`${connection.url}/studio-hosts`, {
      headers: { Origin: 'https://evil.example', 'x-flovart-agent-token': 'bad' },
    });
    expect(evilRes.status).toBe(403);

    const noTokenRes = await fetch(`${connection.url}/studio-hosts`);
    expect(noTokenRes.status).toBe(401);

    // 2. Trusted Iris Web origin gets Private Network Access header
    const webPreflight = await fetch(`${connection.url}/studio-hosts`, {
      method: 'GET',
      headers: { Origin: 'https://iris.avabbbb.com', 'x-flovart-agent-token': connection.token },
    });
    expect(webPreflight.status).toBe(200);
    expect(webPreflight.headers.get('access-control-allow-private-network')).toBe('true');

    // 3. Simulated local DaVinci Resolve plugin registers live context (with a raw OS path that must be redacted)
    const hbRes = await fetch(`${connection.url}/studio-hosts/heartbeat`, {
      method: 'POST',
      headers: { 'x-flovart-agent-token': connection.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        host: 'resolve',
        deviceId: 'windows-studio',
        hostVersion: '21.1',
        documentId: 'res-proj-1',
        documentName: '佛山宣传片',
        capabilities: ['timeline-read', 'media-pool-import'],
        timeline: {
          name: '宣传片 V3',
          fps: 25,
          clipCount: 3,
          rawFileHint: 'C:\\Users\\xiao\\Desktop\\secret_raw_A001.mov',
        },
        selection: {
          selectionId: 'item-04',
          label: 'Shot 04',
          filePath: 'C:\\Users\\xiao\\Desktop\\should_be_stripped.mov',
        },
      }),
    });
    expect(hbRes.status).toBe(200);

    // 4. Iris Web reads live Resolve context and verifies OS path redaction
    const live = await fetchLiveCreativeHosts(connection);
    expect(live.bridgeOnline).toBe(true);
    expect(live.hosts).toHaveLength(1);
    expect(live.hosts[0]).toMatchObject({
      host: 'resolve',
      status: 'online',
      documentId: 'res-proj-1',
      documentName: '佛山宣传片',
    });
    const serialized = JSON.stringify(live.hosts[0]);
    expect(serialized).not.toContain('C:\\Users\\xiao');
    expect(serialized).not.toContain('should_be_stripped');

    // 5. Security allowlist rejects arbitrary/unknown host actions
    const badAction = await dispatchLiveHostAction({
      host: 'resolve',
      action: 'exec_shell' as never,
      expectedDocumentId: 'res-proj-1',
    }, connection);
    expect(badAction.ok).toBe(false);
    expect(badAction.error?.code).toBe('ACTION_NOT_ALLOWED');

    // 6. Frozen expectedDocumentId rejects stale project switch writes
    const mismatch = await dispatchLiveHostAction({
      host: 'resolve',
      action: 'import_media_pool_candidate',
      expectedDocumentId: 'res-proj-OLD',
      payload: { artifactId: 'art-1' },
    }, connection);
    expect(mismatch.ok).toBe(false);
    expect(mismatch.error?.code).toBe('HOST_PROJECT_MISMATCH');

    // 7. Full live bidirectional round-trip: Web dispatches action (wait: true) while plugin polls & completes with updated timeline!
    const actionPromise = dispatchLiveHostAction({
      host: 'resolve',
      action: 'import_media_pool_candidate',
      expectedDocumentId: 'res-proj-1',
      idempotencyKey: 'imp-shot04-v1',
      payload: { artifactId: 'art-shot04', candidateName: 'Shot04_Graded.png' },
      wait: true,
      timeoutMs: 5_000,
    }, connection);

    // Give the request a tick to land in the bridge queue, then poll as the local Resolve plugin
    await new Promise(resolve => setTimeout(resolve, 40));
    const pollRes = await fetch(`${connection.url}/studio-hosts/actions/poll?host=resolve`, {
      headers: { 'x-flovart-agent-token': connection.token },
    });
    const pollBody = (await pollRes.json()) as { ok: boolean; actions: Array<{ actionId: string; action: string }> };
    expect(pollBody.ok).toBe(true);
    expect(pollBody.actions).toHaveLength(1);
    const claimedId = pollBody.actions[0].actionId;

    const completeRes = await fetch(`${connection.url}/studio-hosts/actions/${claimedId}/complete`, {
      method: 'POST',
      headers: { 'x-flovart-agent-token': connection.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'confirmed',
        result: { mediaPoolBin: 'Iris Candidates', importedItemId: 'mp-88' },
        updatedContext: {
          documentId: 'res-proj-1',
          documentName: '佛山宣传片',
          timeline: { name: '宣传片 V4', fps: 25, clipCount: 4 },
        },
      }),
    });
    expect(completeRes.status).toBe(200);

    const settled = await actionPromise;
    expect(settled.ok).toBe(true);
    expect(settled.action?.status).toBe('confirmed');
    expect((settled.host?.timeline as { clipCount?: number })?.clipCount).toBe(4);

    // 8. Idempotency replay returns same confirmed action without double-importing
    const replayed = await dispatchLiveHostAction({
      host: 'resolve',
      action: 'import_media_pool_candidate',
      expectedDocumentId: 'res-proj-1',
      idempotencyKey: 'imp-shot04-v1',
      wait: true,
    }, connection);
    expect(replayed.ok).toBe(true);
    expect(replayed.replayed).toBe(true);
    expect(replayed.action?.actionId).toBe(claimedId);

    // 9. Disconnect clears live state honestly (never fakes stale online host)
    await fetch(`${connection.url}/studio-hosts/disconnect`, {
      method: 'POST',
      headers: { 'x-flovart-agent-token': connection.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ host: 'resolve' }),
    });
    const afterDisconnect = await fetchLiveCreativeHosts(connection);
    expect(afterDisconnect.bridgeOnline).toBe(true);
    expect(afterDisconnect.hosts).toHaveLength(0);
  });

  it('marks stale hosts accurately when heartbeat TTL expires (never fakes live connection)', () => {
    let fakeNow = 10_000;
    const bridge = new CreativeHostBridge({ staleAfterMs: 5_000, nowFn: () => fakeNow });
    bridge.heartbeat({ host: 'after-effects', documentId: 'comp-1', documentName: 'DataChart' });
    expect(bridge.getHost('after-effects').status).toBe('online');
    fakeNow += 6_000;
    expect(bridge.getHost('after-effects').status).toBe('stale');
    expect(() => bridge.dispatchAction({ host: 'after-effects', action: 'refresh_context' })).toThrow(/离线或心跳超时/);
  });

  it('persists One Workspace on disk with revision locking, automatic conflict merge, Hybrid Asset IDs & secret guard', async () => {
    // 1. Web client saves initial Project A (rev 0 -> rev 1)
    const projA = createWorkflowProject('佛山宣传片');
    projA.nodes.push(createWorkflowNode('node-1', 'video', { x: 100, y: 100 }));
    const initialLoad = await loadWorkspaceFromBridge(connection);
    expect(initialLoad.ok).toBe(true);
    if (!initialLoad.ok) return;

    const asset4k: UnifiedAssetRecord = {
      assetId: buildUnifiedAssetId({ sha256: 'a1b2c3d4e5f60718293a4b5c6d7e8f90' }),
      name: 'A001_4K_Interview.mov',
      kind: 'video',
      tier: 'local_original',
      original: { storage: 'local', deviceId: 'windows-studio', relativePath: 'footage/A001.mov', bytes: 2_400_000_000 },
      proxy: { storage: 'cloud', storageKey: 'proxy/a1b2c3d4.mp4', width: 960, height: 540, mimeType: 'video/mp4' },
      references: { canvasNodeIds: ['node-1'], cutSourceIds: ['src-1'], hostLocators: [{ host: 'resolve', locator: { clipId: 'c1' } }] },
      updatedAt: new Date().toISOString(),
    };

    const webDocV1: OneWorkspaceDocument = {
      ...initialLoad.workspace,
      updatedByDeviceId: 'web-chrome',
      activeProjectId: projA.id,
      projects: [projA],
      assets: { [asset4k.assetId]: asset4k },
    };
    const savedV1 = await saveWorkspaceToBridge(webDocV1, { connection });
    expect(savedV1.ok).toBe(true);
    if (!savedV1.ok) return;
    expect(savedV1.workspace.revision).toBe(1);

    // 2. Desktop client reads the EXACT SAME workspace with ZERO manual export/import, and adds Project B (rev 1 -> rev 2)
    const desktopRead = await loadWorkspaceFromBridge(connection);
    expect(desktopRead.ok).toBe(true);
    if (!desktopRead.ok) return;
    expect(desktopRead.workspace.projects.map(p => p.id)).toEqual([projA.id]);

    const projB = createWorkflowProject('AE 数据动效');
    const savedV2 = await saveWorkspaceToBridge({
      ...desktopRead.workspace,
      updatedByDeviceId: 'desktop-win',
      projects: [...desktopRead.workspace.projects, projB],
    }, { connection });
    expect(savedV2.ok).toBe(true);
    if (!savedV2.ok) return;
    expect(savedV2.workspace.revision).toBe(2);

    // 3. Stale Web tab edits Project A (draftVersion=3) based on rev 1 -> conflict auto-merges BOTH Project A (v3) and Project B!
    const updatedProjA = { ...projA, draftVersion: 3, title: '佛山宣传片 V3' };
    const mergedSave = await saveWorkspaceToBridge({
      ...savedV1.workspace,
      updatedByDeviceId: 'web-chrome',
      projects: [updatedProjA],
    }, { connection });
    expect(mergedSave.ok).toBe(true);
    if (!mergedSave.ok) return;
    expect(mergedSave.workspace.revision).toBe(3);
    expect(mergedSave.conflicts).toHaveLength(1);
    expect(mergedSave.conflicts[0].winner).toBe('local');
    expect(mergedSave.workspace.projects).toHaveLength(2);
    expect(mergedSave.workspace.projects.find(p => p.id === projA.id)?.title).toBe('佛山宣传片 V3');
    expect(mergedSave.workspace.projects.find(p => p.id === projB.id)?.title).toBe('AE 数据动效');

    // 4. Secret guard blocks raw API keys from ever entering shared workspace file
    const leaked = await saveWorkspaceToBridge({
      ...mergedSave.workspace,
      memory: { personal: [{ text: 'sk-proj-1234567890abcdefghijklmnop' }], byProject: {} },
    }, { connection });
    expect(leaked.ok).toBe(false);
    expect(leaked.ok === false ? leaked.code : '').toBe('SECRET_IN_WORKSPACE');

    // 5. Hybrid Asset availability accurately reports workstation online vs laptop proxy-only vs offline!
    const onWorkstation = resolveAssetAvailability(asset4k, { currentDeviceId: 'windows-studio', bridgeOnline: true });
    expect(onWorkstation.status).toBe('online');
    expect(onWorkstation.canExportFullRes).toBe(true);

    const onLaptop = resolveAssetAvailability(asset4k, { currentDeviceId: 'macbook-air', bridgeOnline: false, cloudAvailable: true });
    expect(onLaptop.status).toBe('proxy_only');
    expect(onLaptop.canInspectProxy).toBe(true);
    expect(onLaptop.canExportFullRes).toBe(false);

    const noProxyAsset: UnifiedAssetRecord = { ...asset4k, proxy: undefined };
    const offlineLaptop = resolveAssetAvailability(noProxyAsset, { currentDeviceId: 'macbook-air', bridgeOnline: false });
    expect(offlineLaptop.status).toBe('offline_other_device');
    expect(offlineLaptop.canInspectProxy).toBe(false);

    // 6. Zero-install File System Access API folder round-trip
    const memFiles = new Map<string, string>();
    const fakeDir = {
      kind: 'directory' as const,
      name: 'IrisProject',
      queryPermission: async () => 'granted' as PermissionState,
      getDirectoryHandle: async () => { throw new Error('unused'); },
      getFileHandle: async (name: string) => ({
        kind: 'file' as const,
        name,
        getFile: async () => new File([memFiles.get(name) || ''], name, { type: 'application/json' }),
        createWritable: async () => ({
          write: async (data: string) => { memFiles.set(name, data); },
          close: async () => undefined,
        }),
      }),
    };
    await saveWorkspaceToDirectory(fakeDir, mergedSave.workspace);
    const loadedDir = await loadWorkspaceFromDirectory(fakeDir);
    expect(loadedDir?.schemaVersion).toBe(ONE_WORKSPACE_SCHEMA);
    expect(loadedDir?.projects).toHaveLength(2);

    // 7. Policy check for dispatch_host_action (refresh_context=read, writes=write)
    expect(toolApprovalFor('iris_studio_host_context', { action: 'dispatch_host_action', hostAction: 'refresh_context' }).tier).toBe('read');
    expect(toolApprovalFor('iris_studio_host_context', { action: 'dispatch_host_action', hostAction: 'import_media_pool_candidate' }).tier).toBe('write');
    expect(mergeWorkspaceRevisions(mergedSave.workspace, mergedSave.workspace).conflicts).toHaveLength(0);
  });

  it('ingests external Personal Agent assets (Codex/Muse/Antigravity) into Agent partition with SHA-256 dedup over live bridge', async () => {
    const first = await fetch(`${connection.url}/agent-inbox/ingest`, {
      method: 'POST',
      headers: { 'x-flovart-agent-token': connection.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: 'proj-web',
        origin: 'codex',
        kind: 'image',
        filename: 'codex_concept_01.png',
        sha256: 'ccdd1122334455667788',
        bytes: 420_000,
        lineage: { prompt: '雪夜修理铺概念图', model: 'gpt-image-1', parentNodeIds: ['n1'] },
      }),
    });
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as { ok: boolean; deduplicated: boolean; asset: { partition: string; assetId: string } };
    expect(firstBody.ok).toBe(true);
    expect(firstBody.deduplicated).toBe(false);
    expect(firstBody.asset.partition).toBe('agent');

    // Duplicate SHA-256 push must deduplicate idempotently
    const dup = await fetch(`${connection.url}/agent-inbox/ingest`, {
      method: 'POST',
      headers: { 'x-flovart-agent-token': connection.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: 'proj-web',
        origin: 'codex',
        kind: 'image',
        filename: 'codex_concept_01_retry.png',
        sha256: 'ccdd1122334455667788',
      }),
    });
    const dupBody = (await dup.json()) as { deduplicated: boolean; asset: { assetId: string } };
    expect(dupBody.deduplicated).toBe(true);
    expect(dupBody.asset.assetId).toBe(firstBody.asset.assetId);

    const listed = await fetch(`${connection.url}/agent-inbox?projectId=proj-web`, {
      headers: { 'x-flovart-agent-token': connection.token },
    });
    const listBody = (await listed.json()) as { items: Array<{ origin: string; filename: string }> };
    expect(listBody.items).toHaveLength(1);
    expect(listBody.items[0].origin).toBe('codex');
  });
});
