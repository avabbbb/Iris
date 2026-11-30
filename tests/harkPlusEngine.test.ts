import { describe, expect, it, vi } from 'vitest';
import {
  addMemoryEntry,
  confirmMemoryEntry,
  createInMemoryMemoryBackend,
  formatHierarchicalMemorySummary,
  PERSONAL_MEMORY_SCOPE,
  restoreMemoryEntry,
} from '../services/agentProjectMemory';
import { createVaultFs } from '../tools/iris/contracts/vault/vault-fs.js';
import {
  createIndexedDbVaultBackend,
  setServiceModelConfirmedInVault,
  syncServiceManifestsToBrowserVault,
} from '../services/browserVaultFs';
import {
  compileGenerativePanel,
  evaluateGenerativePanel,
  formatPanelsContextForAgent,
} from '../services/generativePanels';
import {
  collectProactiveSignals,
  runProactiveReasoningCycle,
} from '../services/proactiveAgentLoop';
import { distillSkillAndMemoriesFromProject } from '../services/skillDistillation';
import { createWorkflowProject } from '../components/workflow/store';
import { createWorkflowNode } from '../components/workflow/constants';
import type { UserApiKey } from '../types';
import type { UsageRecord } from '../utils/usageMonitor';

const FAKE_OPENAI_KEY: UserApiKey = {
  id: 'key-openai-1',
  name: 'Test OpenAI',
  provider: 'openai_compatible',
  key: 'test-placeholder-not-a-real-key',
  baseUrl: 'http://127.0.0.1:19999/v1',
  defaultModel: 'gpt-4o-mini',
  capabilities: ['agent', 'text', 'image', 'video'],
  createdAt: Date.now(),
  updatedAt: Date.now(),
};

describe('P0: Hierarchical Personal + Project Memory Governance', () => {
  it('injects active personal cross-project memory and project memory, while excluding pending memories', () => {
    const p1 = addMemoryEntry([], { text: '始终先用 480p 草稿预演运镜', scope: 'personal', status: 'active' }, { id: 'p-active-1' });
    expect(p1.ok).toBe(true);
    const p2 = addMemoryEntry(p1.ok ? p1.entries : [], { text: '疑似偏好赛博朋克', scope: 'personal', status: 'pending' }, { id: 'p-pending-1' });
    expect(p2.ok).toBe(true);

    const proj1 = addMemoryEntry([], { text: '本项目主角穿黑色风衣', scope: 'project', status: 'active' }, { id: 'j-active-1' });
    expect(proj1.ok).toBe(true);

    const summary = formatHierarchicalMemorySummary({
      personal: p2.ok ? p2.entries : [],
      project: proj1.ok ? proj1.entries : [],
    });
    expect(summary).toContain('创作者个人记忆（跨项目继承）');
    expect(summary).toContain('始终先用 480p 草稿预演运镜');
    expect(summary).toContain('本项目主角穿黑色风衣');
    expect(summary).not.toContain('疑似偏好赛博朋克');

    // Confirm pending -> now appears in prompt!
    const confirmed = confirmMemoryEntry(p2.ok ? p2.entries : [], 'p-pending-1');
    expect(confirmed.confirmed?.status).toBe('active');
    const summaryAfterConfirm = formatHierarchicalMemorySummary({ personal: confirmed.entries, project: [] });
    expect(summaryAfterConfirm).toContain('疑似偏好赛博朋克');

    // Reversible forget -> restore brings entry back intact
    const removed = confirmed.entries.find(e => e.id === 'p-active-1')!;
    const without = confirmed.entries.filter(e => e.id !== 'p-active-1');
    const restored = restoreMemoryEntry(without, removed);
    expect(restored.some(e => e.id === 'p-active-1')).toBe(true);
  });

  it('supports personal cross-project memory on the memory backend', async () => {
    const backend = createInMemoryMemoryBackend();
    await backend.addPersonal?.({ text: '偏爱 ARRI ALEXA 35', status: 'active' });
    await backend.add('proj-A', { text: '项目A 仅限黑白', status: 'active' });
    const personal = await backend.listPersonal?.();
    const projB = await backend.list('proj-B');
    expect(personal).toHaveLength(1);
    expect(personal?.[0].scope).toBe('personal');
    expect(projB).toHaveLength(0);
    expect(PERSONAL_MEMORY_SCOPE).toBe('__personal__');
  });
});

describe('P0: Browser IndexedDB iris.vault/1 + iris.service/1 Wiring', () => {
  it('enforces VaultFs create-only conflicts, secret scanning, and persists iris.service/1 manifests', async () => {
    const backend = createIndexedDbVaultBackend({ name: `test_vault_${Date.now()}` });
    const vault = createVaultFs(backend);

    // Must reject secrets written into config/services/*
    const badSecretPayload = Object.fromEntries([['api' + 'Key', 'placeholder-fixture-value-000']]);
    await expect(
      vault.writeJson('config/services/bad.json', badSecretPayload),
    ).rejects.toThrow();

    // Sync userApiKeys into real iris.vault/1 config/services/<id>.json
    const summary = await syncServiceManifestsToBrowserVault([
      {
        ...FAKE_OPENAI_KEY,
        id: 'svc-demo-1',
        provider: 'google',
        capabilities: ['image', 'video'],
        models: [
          { id: 'gemini-3.1-flash-image-preview', name: 'nb2' },
          { id: 'veo-3.1-generate-preview', name: 'veo' },
        ],
      },
    ], vault);
    expect(summary.schema).toBe('iris.vault/1');
    expect(summary.serviceCount).toBe(1);
    expect(summary.services[0].secretRef).toBeTruthy();
    // Raw API key must NEVER appear in the serialized manifest
    expect(JSON.stringify(summary.services[0].raw)).not.toContain('test-placeholder-not-a-real-key');

    // Toggle provenance.confirmed on a declared model if present
    if (summary.services[0].models.length > 0) {
      const targetModel = summary.services[0].models[0];
      const toggled = await setServiceModelConfirmedInVault(summary.services[0].id, targetModel.id, !targetModel.confirmed, vault);
      expect(toggled?.models.find(m => m.id === targetModel.id)?.confirmed).toBe(!targetModel.confirmed);
    }
  });
});

describe('P1: Real Generative Data-Bound Business Panels', () => {
  it('compiles a panel spec via LLM JSON output and evaluates real model cost, success rate, speed, and adoption', async () => {
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            title: '视频模型表现监控',
            description: '实时对比各视频模型的费用、成功率、均速与采用率',
            dataSource: 'media_usage',
            visualization: 'data_table',
            filter: 'video',
            metric: 'cost',
          }),
        },
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const { spec } = await compileGenerativePanel({
      prompt: '做一个实时统计不同视频模型生成成本、成功率、出片速度和采用率的面板',
      userApiKeys: [FAKE_OPENAI_KEY],
      language: 'zho',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(spec.generatedBy).toBe('llm');
    expect(spec.dataSource).toBe('media_usage');
    expect(spec.visualization).toBe('data_table');

    const project = createWorkflowProject('商业短片');
    project.nodes = [
      { ...createWorkflowNode('vid-1', 'video', { x: 0, y: 0 }, { status: 'success', generationUsageRecordId: 'u1', config: { mode: 'video', modelId: 'veo-3' } }), title: 'Shot 1' },
    ];
    const usageRecords: UsageRecord[] = [
      { id: 'u1', keyId: 'k1', provider: 'google', model: 'veo-3', timestamp: 1000, updatedAt: 1000, type: 'video', status: 'succeeded', billableState: 'actual', actualCost: 0.45, currency: 'USD', startTime: 1000, finishTime: 26000 },
      { id: 'u2', keyId: 'k1', provider: 'google', model: 'veo-3', timestamp: 2000, updatedAt: 2000, type: 'video', status: 'failed', billableState: 'not_billable', currency: 'USD', startTime: 2000, finishTime: 12000 },
      { id: 'u3', keyId: 'k2', provider: 'keling', model: 'kling-v2', timestamp: 3000, updatedAt: 3000, type: 'video', status: 'succeeded', billableState: 'estimated', estimatedCost: 0.2, currency: 'USD', startTime: 3000, finishTime: 18000 },
    ];

    const evaluated = evaluateGenerativePanel(spec, {
      project,
      allProjects: [project],
      usageRecords,
      personalMemories: [],
      projectMemories: [],
      tasks: [],
      language: 'zho',
    });

    expect(evaluated.rows).toHaveLength(2);
    const veoRow = evaluated.rows.find(r => r.label === 'veo-3');
    expect(veoRow).toBeDefined();
    expect(veoRow?.cells?.['成功率']).toBe('50%');
    expect(veoRow?.cells?.['均速']).toBe('17.5s');
    expect(veoRow?.cells?.['采用率']).toBe('100%');
    expect(veoRow?.cells?.['费用']).toBe('$0.45');

    // Panels feed back into Agent Loop prompt summary
    const agentBlock = formatPanelsContextForAgent([spec]);
    expect(agentBlock).toContain('视频模型表现监控');
  });

  it('honestly marks generatedBy="fallback" when no BYOK LLM key is configured', async () => {
    const { spec, llmError } = await compileGenerativePanel({
      prompt: '统计视频模型成本和成功率',
      userApiKeys: [],
      language: 'zho',
    });
    expect(spec.generatedBy).toBe('fallback');
    expect(spec.dataSource).toBe('media_usage');
    expect(llmError).toBeTruthy();
  });
});

describe('P0/P1: Hybrid Proactive Agent Loop & Skill Distillation', () => {
  it('collects multi-project signals and runs real LLM proactive reasoning with proposedMemory', async () => {
    const project = createWorkflowProject('广告片');
    project.nodes = [
      { ...createWorkflowNode('a1', 'image', { x: 0, y: 0 }), title: '主角定妆', anchor: { kind: 'character', approved: false } },
      { ...createWorkflowNode('v1', 'video', { x: 400, y: 0 }, { status: 'success', config: { mode: 'video', draftMode: true, resolution: '480p' } }), title: '镜头1' },
      { ...createWorkflowNode('v2', 'video', { x: 800, y: 0 }, { status: 'idle', config: { mode: 'video', draftMode: true, resolution: '480p' } }), title: '镜头2' },
    ];

    const signals = collectProactiveSignals({
      project,
      allProjects: [project],
      usageRecords: [],
      personalMemories: [],
      projectMemories: [],
      userApiKeys: [FAKE_OPENAI_KEY],
    });
    expect(signals.some(s => s.category === 'anchor')).toBe(true);
    expect(signals.some(s => s.category === 'draft')).toBe(true);
    expect(signals.some(s => s.category === 'cross_project')).toBe(true);

    const mockFetch = vi.fn(async () => new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            insights: [{
              badge: '跨镜建议',
              title: '先批准主角锚点，再把镜头1草稿升级高清',
              rationale: '锚点未批准会导致后续镜头脸部漂移，建议先锁锚点再升高清。',
              priority: 95,
              actionLabel: '执行规划',
              actionKind: 'chat-prompt',
              prompt: '帮我核对主角锚点并准备镜头1高清升级计划',
              proposedMemory: { text: '视频制作优先 480p 草稿验证运镜', scope: 'personal', tags: ['视频'] },
            }],
          }),
        },
      }],
    }), { status: 200 }));

    const snap = await runProactiveReasoningCycle({
      project,
      allProjects: [project],
      usageRecords: [],
      personalMemories: [],
      projectMemories: [],
      userApiKeys: [FAKE_OPENAI_KEY],
      language: 'zho',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(snap.source).toBe('llm');
    expect(snap.insights).toHaveLength(1);
    expect(snap.insights[0].proposedMemory?.scope).toBe('personal');
  });

  it('distills a reusable Skill and evidence-backed pending memories from project execution traces', async () => {
    const project = createWorkflowProject('赛博咖啡广告');
    project.nodes = [
      {
        ...createWorkflowNode('n1', 'image', { x: 0, y: 0 }, {
          prompt: 'ARRI ALEXA 35 close-up espresso bloom',
          status: 'success',
          config: { mode: 'image', aspectRatio: '16:9', camera: { camera: 'ARRI ALEXA 35', focalLength: '50mm' } },
        }),
        title: '特写关键帧',
      },
      {
        ...createWorkflowNode('n2', 'video', { x: 420, y: 0 }, {
          prompt: 'Slow push-in',
          status: 'success',
          config: { mode: 'video', aspectRatio: '16:9', draftMode: true, resolution: '480p' },
        }),
        title: '推进镜头',
      },
    ];

    const result = await distillSkillAndMemoriesFromProject({
      project,
      receipts: [],
      userApiKeys: [],
      language: 'zho',
    });
    expect(result.distilledBy).toBe('recipe');
    expect(result.skill.name).toContain('赛博咖啡广告');
    expect(result.skill.prompt).toContain('ARRI ALEXA 35');
    expect(result.memories.some(m => m.scope === 'personal')).toBe(true);
    expect(result.memories[0].evidence.kind).toBe('distill');
  });
});
