// Execution Trace -> Memory & Skill Distillation Loop (Iris Hark+ Self-Improvement / RSI foundation).
// Inspects real canvas execution outcomes (successful nodes, camera rigs, draft workflows,
// receipts, and failure patterns) and distills:
//   1. A reusable UserSkillDraft (ready for preview + 1-click save into `useUserSkillsStore`, reversible via restore)
//   2. Candidate pending memories (with evidence refs -> enters Memory Governance pending queue)
// Uses the user's real configured BYOK LLM when available; transparently tags `distilledBy: 'llm' | 'recipe'`.

import { callAgentLlmJson } from './agentLlmClient';
import { summarizeCameraControl } from '../components/workflow/cameraControl';
import type { WorkflowProject } from '../components/workflow/types';
import type { AgentReceipt } from '../stores/useAgentReceiptStore';
import type { UserSkillDraft } from '../stores/useUserSkillsStore';
import type { AgentMemoryEvidence, AgentMemoryScope } from './agentProjectMemory';
import type { UserApiKey } from '../types';

export interface DistilledMemoryProposal {
  text: string;
  scope: AgentMemoryScope;
  tags: string[];
  evidence: AgentMemoryEvidence;
}

export interface DistillationResult {
  skill: UserSkillDraft;
  memories: DistilledMemoryProposal[];
  evidenceSummary: string;
  distilledBy: 'llm' | 'recipe';
  model?: string;
  llmError?: string;
}

const DISTILL_SYSTEM_PROMPT = `You are Iris's Skill & Memory Distiller.
Given a creator's completed workflow nodes, camera specs, and agent execution receipts, extract:
1. ONE reusable creative Skill ("name", "description", "prompt" step-by-step instructions that Iris Agent can reuse on future projects, never hardcoding specific temporary URLs or secrets).
2. 1-3 concrete, evidence-backed candidate memories ("text", "scope": "personal" | "project", "tags").
Return ONLY valid JSON:
{
  "skill": { "name": "...", "description": "...", "prompt": "..." },
  "memories": [
    { "text": "...", "scope": "personal" | "project", "tags": ["..."] }
  ]
}`;

export function buildTraceDigestForDistillation(project: WorkflowProject, receipts: readonly AgentReceipt[]): {
  digest: Record<string, unknown>;
  evidenceSummary: string;
} {
  const succeeded = project.nodes.filter(n => n.metadata.status === 'success' || Boolean(n.metadata.prompt));
  const cameraSpecs = project.nodes
    .map(n => summarizeCameraControl({
      camera: n.metadata.config?.camera,
      cameraMovement: n.metadata.config?.cameraMovement,
      rig3d: n.metadata.cameraRig,
    }, 'en'))
    .filter(Boolean);
  const draftCount = project.nodes.filter(n => n.metadata.config?.draftMode).length;
  const anchorSummary = project.nodes
    .filter(n => n.anchor)
    .map(n => ({ title: n.title, kind: n.anchor!.kind, approved: n.anchor!.approved }));

  const digest = {
    projectTitle: project.title,
    nodeCount: project.nodes.length,
    connectionCount: project.connections.length,
    nodeSequence: succeeded.slice(0, 10).map(n => ({
      type: n.type,
      title: n.title,
      prompt: (n.metadata.prompt || '').slice(0, 160),
      aspectRatio: n.metadata.config?.aspectRatio,
      draftMode: Boolean(n.metadata.config?.draftMode),
      camera: n.metadata.config?.camera,
      cameraMovement: n.metadata.config?.cameraMovement,
    })),
    cameraSpecs: [...new Set(cameraSpecs)].slice(0, 6),
    draftCount,
    anchors: anchorSummary,
    recentReceipts: receipts.slice(-8).map(r => ({ kind: r.kind, title: r.title, summary: r.summary })),
  };

  const evidenceSummary = `${project.title}: ${succeeded.length} 个有效节点, ${project.connections.length} 条连线, ${receipts.length} 条执行回执`;
  return { digest, evidenceSummary };
}

function deterministicDistill(project: WorkflowProject, receipts: readonly AgentReceipt[], language: 'en' | 'zho'): DistillationResult {
  const en = language === 'en';
  const L = (zh: string, enText: string) => (en ? enText : zh);
  const { digest, evidenceSummary } = buildTraceDigestForDistillation(project, receipts);
  const seq = (digest.nodeSequence as Array<{ type: string; title: string; aspectRatio?: string; draftMode?: boolean }>) || [];
  const cameras = (digest.cameraSpecs as string[]) || [];
  const steps = seq.length
    ? seq.map((n, idx) => `${idx + 1}. [${n.type}] ${n.title}${n.aspectRatio ? ` (${n.aspectRatio})` : ''}${n.draftMode ? ' [480p Draft first]' : ''}`).join('\n')
    : L('1. 建立角色/场景锚点并等待用户批准\n2. 生成关键帧与多角度镜头\n3. 先用 480p 草稿模式验证运镜，满意后升级高清', '1. Create character/scene anchors for approval\n2. Generate keyframes & multi-angle shots\n3. Preview motion in 480p draft mode before HD upgrade');

  const memories: DistilledMemoryProposal[] = [];
  if (cameras.length > 0) {
    memories.push({
      text: L(`常用电影机位与光学配置：${cameras[0]}`, `Preferred cinema camera/lens setup: ${cameras[0]}`),
      scope: 'personal',
      tags: [L('摄影机', 'camera'), L('审美', 'style')],
      evidence: { kind: 'distill', refId: project.id, note: evidenceSummary },
    });
  }
  if ((digest.draftCount as number) > 0) {
    memories.push({
      text: L('视频生成优先开启 480p 草稿模式确认构图与运镜，满意后再升级高清。', 'Use 480p draft mode first for video shots before upgrading to HD.'),
      scope: 'personal',
      tags: [L('视频', 'video'), L('成本控制', 'cost')],
      evidence: { kind: 'distill', refId: project.id, note: evidenceSummary },
    });
  }
  if (memories.length === 0) {
    memories.push({
      text: L(`项目「${project.title}」采用 ${project.nodes.length} 节点拓扑流程，修改前后需保持锚点一致性。`, `Project "${project.title}" uses a ${project.nodes.length}-node topology preserving anchor continuity.`),
      scope: 'project',
      tags: [L('流程', 'workflow')],
      evidence: { kind: 'distill', refId: project.id, note: evidenceSummary },
    });
  }

  return {
    skill: {
      name: `${project.title} · ${L('工作流 Skill', 'Workflow Skill')}`,
      description: L(`从「${project.title}」的真实执行轨迹提炼的可复用创作流程`, `Reusable creative workflow distilled from "${project.title}"`),
      prompt: [
        L(`按以下经过验证的制作步骤在当前画布搭建工作流（先搭建结构，付费生成前必须等待用户审批）：`, `Reproduce this validated workflow structure on the canvas (lay out nodes first; always ask approval before paid runs):`),
        steps,
        cameras.length ? `${L('参考光学参数', 'Optical specs')}: ${cameras.join(' / ')}` : '',
      ].filter(Boolean).join('\n\n'),
      enabled: true,
    },
    memories,
    evidenceSummary,
    distilledBy: 'recipe',
  };
}

export async function distillSkillAndMemoriesFromProject(input: {
  project: WorkflowProject;
  receipts: readonly AgentReceipt[];
  userApiKeys: readonly UserApiKey[];
  language?: 'en' | 'zho';
  fetchImpl?: typeof fetch;
}): Promise<DistillationResult> {
  const { digest, evidenceSummary } = buildTraceDigestForDistillation(input.project, input.receipts);
  const llm = await callAgentLlmJson<{
    skill?: { name?: string; description?: string; prompt?: string };
    memories?: Array<{ text?: string; scope?: string; tags?: string[] }>;
  }>({
    userApiKeys: input.userApiKeys,
    systemPrompt: DISTILL_SYSTEM_PROMPT,
    userPrompt: JSON.stringify({ language: input.language === 'en' ? 'English' : 'Chinese', trace: digest }, null, 2),
    fetchImpl: input.fetchImpl,
  });

  if (llm.ok && llm.data?.skill?.name && llm.data?.skill?.prompt) {
    const memories: DistilledMemoryProposal[] = (Array.isArray(llm.data.memories) ? llm.data.memories : [])
      .filter(m => typeof m?.text === 'string' && m.text.trim())
      .slice(0, 3)
      .map(m => ({
        text: m.text!.trim(),
        scope: m.scope === 'personal' ? 'personal' : 'project',
        tags: Array.isArray(m.tags) ? m.tags.map(String).slice(0, 5) : [],
        evidence: { kind: 'distill' as const, refId: input.project.id, note: evidenceSummary },
      }));

    return {
      skill: {
        name: llm.data.skill.name.trim(),
        description: (llm.data.skill.description || evidenceSummary).trim(),
        prompt: llm.data.skill.prompt.trim(),
        enabled: true,
      },
      memories,
      evidenceSummary,
      distilledBy: 'llm',
      model: llm.model,
    };
  }

  const fallback = deterministicDistill(input.project, input.receipts, input.language || 'zho');
  return {
    ...fallback,
    llmError: llm.ok ? undefined : llm.error,
  };
}
