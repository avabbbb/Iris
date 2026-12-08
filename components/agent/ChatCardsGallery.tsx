// #/cards：聊天工具卡预览页（像 #/naiwa，不在产品导航里）。2026-12-03 用户 16:16：工具组件按 Hark 的真实行为——
// 安静的文字气泡；不是正文的都是自己的卡；长任务一张活卡、结束一行收据；结果按类型成卡；需要用户的问题永远在最后。
// 这里用真实组件 + 示例数据（都标「示例」）摆出每一种卡，供截图与盲评；不调任何服务、不花钱。
import { useEffect, useState } from 'react';
import { WorkflowNode as WorkflowNodeView } from '../workflow/WorkflowNode';
import { createWorkflowNode } from '../workflow/constants';
import { useCanvasAgentStore } from '../../stores/useCanvasAgentStore';
import '../../styles/workflow.css';
import { AgentToolSteps } from './AgentToolSteps';
import { AgentConfirmCard } from './AgentConfirmCard';
import { AgentAskCard } from './AgentAskCard';
import { AgentRunStrip } from './AgentRunStrip';
import { AgentRunPlanCard } from './AgentRunPlanCard';
import { ApprovalRow } from '../workflow/AgentSessionCardNode';
import { cardApprovalFrom } from './canvasRunnerProjection';
import { agentRunsFrom } from './agentRuns';
import { AgentWorkingOrb } from './AgentWorkingOrb';
import { AgentMarkdown } from '../workflow/AgentMarkdown';
import { WorkflowAgentMessages } from '../workflow/WorkflowAgentMessages';
import type { WorkflowNode } from '../workflow/types';
import { ImageFan } from '../ui/ImageFan';
import { naiwaCanvasMembers } from '../brand/naiwaTeamModel';
import { CanvasAgentNoticeStack } from '../workflow/CanvasAgentNotices';
import { canvasAgentNoticeFor, type CanvasAgentNotice } from '../workflow/canvasAgentNoticeModel';
import type { WorkflowAgentDisplayMessage } from '../../services/agentDisplayTypes';
import type { AgentAskForm } from './agentAskForm';
import '../../styles/agentChatPage.css';
import '../../styles/harkToolCards.css';

const t0 = Date.now() - 2_400;
const tool = (id: string, status: WorkflowAgentDisplayMessage['status'], title: string, toolName: string, args?: string, detail?: string, start = 0, end?: number): WorkflowAgentDisplayMessage => ({
  id: 'tool-' + id, role: 'tool', text: title, title, toolName, status, args, detail,
  startedAt: t0 + start, ...(end !== undefined ? { endedAt: t0 + end } : {}),
});

const runningSteps = [
  tool('a', 'success', '读取画布', 'iris_workflow_inspect', '{}', '读取了画布：5 个节点、0 条连线', 0, 23),
  tool('b', 'success', '查找节点', 'iris_workflow_find', '{"query":"第 3 镜"}', '找到 1 个节点：示例 · 雨天街角', 30, 45),
  tool('c', 'pending', '写备注', 'iris_workflow_note', '{"text":"第 3 镜改雨天"}', undefined, 60),
];
const doneSteps = runningSteps.map(step => ({ ...step, status: 'success' as const, endedAt: (step.startedAt || t0) + 400 }));

const codeAndTable = [
  '示例 · 分镜节奏（每段 5 秒）：',
  '',
  '| 镜头 | 时长 | 画面 | 节点 |',
  '| --- | --- | --- | --- |',
  '| 1 | 0–5s | 清晨厨房，蒸汽 | 示例 · 清晨厨房 |',
  '| 2 | 5–11s | 拉花特写 | 示例 · 拉花 |',
  '| 3 | 11–18s | 雨天街角，推门 | 示例 · 雨天街角 |',
  '',
  '```json',
  '{ "ratio": "9:16", "shots": 3, "seconds": 18 }',
  '```',
].join('\n');

const swatch = (a: string, b: string, label: string) => 'data:image/svg+xml;utf8,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="480" height="320" fill="url(#g)"/><text x="24" y="296" font-family="sans-serif" font-size="20" fill="rgba(255,255,255,.75)">${label}</text></svg>`,
);
const photos = [
  { id: 'p1', src: swatch('#3b2a1e', '#a8743f', '示例 · 清晨厨房'), alt: '示例 · 清晨厨房' },
  { id: 'p2', src: swatch('#1d2a33', '#5f7f8f', '示例 · 雨天街角'), alt: '示例 · 雨天街角' },
  { id: 'p3', src: swatch('#2b1f18', '#c9a27a', '示例 · 拉花'), alt: '示例 · 拉花' },
];

// 画布结果回到对话：示例节点 + 示例工具结果（iris_generate 新建 2 个生成节点、iris_workflow_apply 改了 1 个）。
const sampleNodes = photos.map((photo, index) => ({ id: 'n' + (index + 1), type: 'image', title: photo.alt, x: 0, y: 0, width: 240, height: 160, metadata: { href: photo.src } })) as unknown as WorkflowNode[];
const toolResult = (details: Record<string, unknown>) => ({ content: [{ type: 'text', text: '示例 · 已完成' }], details });
const canvasThread: WorkflowAgentDisplayMessage[] = [
  { id: 'u1', role: 'user', text: '示例 · 出两版清晨厨房和拉花，再把雨天街角挪到右边。' },
  { ...tool('g1', 'success', '生成', 'iris_generate', '{"type":"image"}', undefined, 0, 900), args: { type: 'image' }, detail: toolResult({ nodeId: 'n1' }) },
  { ...tool('g2', 'success', '生成', 'iris_generate', '{"type":"image"}', undefined, 950, 1800), args: { type: 'image' }, detail: toolResult({ nodeId: 'n3' }) },
  { ...tool('ap', 'success', '修改画布', 'iris_workflow_apply', undefined, undefined, 1850, 2100), args: { operations: [{ op: 'move_nodes' }] }, detail: toolResult({ applied: true, affectedNodeIds: ['n2'] }) },
  { id: 'a1', role: 'assistant', text: '示例 · 两版都放到画布上了，雨天街角挪到了右边。' },
];

// 时间线：一段思考 + 三步（其中一步失败），收据折成一行，点开是时间线。
const timelineThread: WorkflowAgentDisplayMessage[] = [
  { id: 'tu', role: 'user', text: '示例 · 看看画布上有哪些素材能用。' },
  { id: 'tt', role: 'assistant', text: '', thinking: '示例 · 先读画布，再查素材库和素材目录。', thinkingMs: 1300, thinkingDone: true },
  tool('t1', 'success', '读取画布', 'iris_workflow_inspect', '{}', '读取了画布：5 个节点、0 条连线', 0, 3200),
  tool('t2', 'success', '查阅资产', 'iris_asset_triage', '{}', '找到 3 张可用参考', 3300, 9800),
  tool('t3', 'error', '查阅资产目录', 'iris_asset_folder', '{}', '示例 · 目录不存在', 9900, 14100),
  { id: 'ta', role: 'assistant', text: '示例 · 画布上有 5 个节点，素材库里有 3 张能直接用。' },
];

// 提问卡答完：iris_ask 的参数（两道题）+ 结果（你的回答），之后 Agent 接着读画布。
const askedThread: WorkflowAgentDisplayMessage[] = [
  { id: 'qu', role: 'user', text: '示例 · 帮我做一支咖啡店开业短片。' },
  { ...tool('q1', 'success', '向你提问', 'iris_ask', undefined, undefined, 0, 6200), args: { title: '开拍前确认', questions: [{ id: 'ratio', question: '示例 · 成片用哪个比例？' }, { id: 'len', question: '示例 · 多长？' }] }, detail: { content: [{ type: 'text', text: '{"ok":true}' }], details: { ok: true, data: { ratio: '9:16 竖屏（短视频）', len: '18 秒，三段' } } } },
  tool('q2', 'success', '读取画布', 'iris_workflow_inspect', '{}', '读取了画布：5 个节点、0 条连线', 6300, 6600),
  { id: 'qa', role: 'assistant', text: '示例 · 好，按 9:16、18 秒三段来排。' },
];

const askForm: AgentAskForm = {
  context: [],
  fields: [{
    kind: 'radio', name: 'ratio', label: '示例 · 成片用哪个比例？', required: true,
    options: [
      { value: '9:16', label: '9:16 竖屏（短视频）', checked: true },
      { value: '16:9', label: '16:9 横屏', checked: false },
      { value: '1:1', label: '1:1 方形', checked: false },
    ],
  }],
};

// 任务条：主面板这一轮 + 两张会话卡（一张等你确认、一张在生成），全是示例状态，用真正的 agentRunsFrom 合成。
const sampleRuns = agentRunsFrom({
  main: { phase: 'running', tool: '读取画布', prompt: '示例 · 做一组咖啡店开业海报' },
  live: {
    'card-b': { phase: 'running', preview: '', tool: '生成图片', prompt: '示例 · 三版 logo 方案', updatedAt: 0 },
    'card-c': { phase: 'running', preview: '', prompt: '示例 · 第 3 镜改成雨天街角', approval: { id: 'ap', title: '示例 · 生成 1 张图' }, updatedAt: 0 },
  },
  language: 'zho',
});

// 花钱前确认的示例生成计划：3 个图片任务，每个 ¥0.04（示例计价规则），合计 ¥0.12。
const costGates = [1, 2, 3].map(index => ({
  serviceLabel: '示例 · 我的 AI 服务', modelLabel: '示例 · 图片模型', mediaType: 'image' as const, taskCount: 1,
  estimatedCost: { amount: 0.04, currency: 'CNY' as const }, costBasis: 'pricing-rule' as const, nodeTitle: `示例 · logo 方案 ${index}`, aspectRatio: '1:1',
}));

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section className="chat-cards-gallery__section" data-card={id} data-testid={'gallery-' + id}>
      <h2 className="chat-cards-gallery__label">{title}</h2>
      {children}
    </section>
  );
}

// 画布节点上的 Agent 标记：主面板这一轮正在生成「示例 · 海报主图」，奶蛙 3 号在等你批准「示例 · 雨天街角」，
// 用户自己点的生成仍是原来的「生成中」（不挂 Agent 名字，见 tests/agentNodeBadge.test.tsx）。示例状态只在这一页写进 useCanvasAgentStore，离开就清掉。
const badgeNodes = [
  { ...createWorkflowNode('s-gen', 'image', { x: 8, y: 40 }, { status: 'loading', prompt: '示例' }), title: '示例 · 海报主图', width: 248, height: 150 },
  { ...createWorkflowNode('s-wait', 'image', { x: 264, y: 40 }, { prompt: '示例' }), title: '示例 · 雨天街角', width: 248, height: 150 },
];
const noop = () => undefined;
function NodeBadgeSample() {
  useEffect(() => {
    const store = useCanvasAgentStore.getState();
    store.setMainRun({ phase: 'running', tool: '生成图片', prompt: '示例 · 海报主图', targetNodeIds: ['s-gen'] });
    store.setLive('card-c', { phase: 'running', preview: '', prompt: '示例 · 第 3 镜改成雨天街角', approval: { id: 'ap', title: '示例 · 生成 1 张图', targetNodeId: 's-wait' }, projectId: 'sample-a' });
    return () => { store.setMainRun(null); store.setLive('card-c', null); };
  }, []);
  return (
    <div className="workflow-workspace chat-cards-gallery__canvas">
      {badgeNodes.map(node => (
        <WorkflowNodeView key={node.id} node={node} selected={false} language="zho" onPointerDown={noop} onConnectStart={noop} onResizeStart={noop} onChangeText={noop} onChangeMetadata={noop} onRun={noop} onContextMenu={noop} onReplaceMedia={noop} onRemoveMedia={noop} />
      ))}
    </div>
  );
}

// P1 小缺口示例：会话卡批准键与生成计划卡主按钮带价格；会话卡正在生成的节点写「奶蛙 N 号 · 生成中」；
// card-11 / card-2 / card-8 三张卡哈希到同一个身份色（sky），编号仍各不相同。全是示例状态，离开这一页就清掉。
const gapCards = ['card-11', 'card-2', 'card-8'];
const gapLive = {
  'card-11': { projectId: 'sample-b', phase: 'running' as const, preview: '', tool: '读取画布', prompt: '示例 · 整理参考图', updatedAt: 0 },
  'card-2': { projectId: 'sample-b', phase: 'running' as const, preview: '', tool: '写备注', prompt: '示例 · 写分镜备注', updatedAt: 0 },
  'card-8': { projectId: 'sample-b', phase: 'running' as const, preview: '', tool: '生成图片', prompt: '示例 · 三版 logo 方案', targetNodeIds: ['s-card'], updatedAt: 0 },
};
const gapRuns = agentRunsFrom({ main: null, live: gapLive, projectId: 'sample-b', language: 'zho' });
const gapNodes = [{ ...createWorkflowNode('s-card', 'image', { x: 8, y: 40 }, { status: 'loading', prompt: '示例' }), title: '示例 · logo 方案 1', width: 248, height: 150 }];
const planNodes = [1, 2, 3].map(index => ({ ...createWorkflowNode('l' + index, 'image', { x: 0, y: 0 }, { prompt: `示例 · logo 方案 ${index}` }), title: `示例 · logo 方案 ${index}` })) as unknown as WorkflowNode[];
const planNodesDone = planNodes.map(node => ({ ...node, metadata: { ...node.metadata, status: 'success' } })) as unknown as WorkflowNode[];
const planRequest = { kind: 'generation' as const, command: 'workflow.node.run', args: { nodeIds: ['l1', 'l2', 'l3'] }, gates: costGates };
const emptyTrace = { steps: [], skills: [], memory: { count: 0 } } as never;
const gapApproval = cardApprovalFrom({ id: 'ap-gap', request: planRequest, trace: emptyTrace, nodes: planNodes, language: 'zho' });
const gapApprovalUnknown = cardApprovalFrom({ id: 'ap-gap2', request: { ...planRequest, gates: [{ ...costGates[0], estimatedCost: null, costBasis: 'unknown' as const }] }, trace: emptyTrace, nodes: planNodes, language: 'zho' });
function P1GapSample() {
  useEffect(() => {
    const store = useCanvasAgentStore.getState();
    for (const id of gapCards) store.setLive(id, gapLive[id as keyof typeof gapLive]);
    return () => { for (const id of gapCards) store.setLive(id, null); };
  }, []);
  return (
    <>
      <div className="chat-cards-gallery__panel-width"><AgentRunStrip runs={gapRuns} language="zho" collapsed={false} onToggle={noop} onOpen={noop} /></div>
      <div className="workflow-workspace chat-cards-gallery__canvas">
        {gapNodes.map(node => (
          <WorkflowNodeView key={node.id} node={node} selected={false} language="zho" onPointerDown={noop} onConnectStart={noop} onResizeStart={noop} onChangeText={noop} onChangeMetadata={noop} onRun={noop} onContextMenu={noop} onReplaceMedia={noop} onRemoveMedia={noop} />
        ))}
      </div>
      <div className="workflow-node__plugin-card agent-session-card chat-cards-gallery__session-card">
        <ApprovalRow approval={gapApproval} onDecide={noop} onOpen={noop} />
        <ApprovalRow approval={gapApprovalUnknown} onDecide={noop} onOpen={noop} />
      </div>
      <AgentRunPlanCard request={planRequest} nodes={planNodes} language="zho" onDecide={noop} />
    </>
  );
}

// 「改一下」示例（差距报告 A1 · P5）：已经跑完的计划卡，结果徽标旁一个「改一下」；真实面板里点了把这一轮的原话放回输入框。
function PlanAmendSample() {
  const [amended, setAmended] = useState(false);
  return (
    <>
      <AgentRunPlanCard request={planRequest} nodes={planNodesDone} language="zho" decision="auto" decidedAt={1} onAmend={() => setAmended(true)} />
      {amended && <p className="chat-cards-gallery__note">示例：真实面板里，这一轮的原话会回到输入框，改完再发；发出去之前什么都不会运行。</p>}
    </>
  );
}

// 编号稳定示例（差距报告 · P5）：三张卡哈希到同一个身份色，删掉一张后另外两张的「奶蛙 N 号」不变。全是示例状态。
const stableLive = (ids: readonly string[]) => Object.fromEntries(ids.map(id => [id, { projectId: 'sample-stable', phase: 'running' as const, preview: '', tool: '读取画布', prompt: `示例 · ${id}`, updatedAt: 0 }]));
function StableNumberSample() {
  const [ids, setIds] = useState<readonly string[]>(['card-2', 'card-8', 'card-11']);
  const runs = agentRunsFrom({ main: null, live: stableLive(ids), projectId: 'sample-stable', language: 'zho' });
  return (
    <div className="chat-cards-gallery__panel-width">
      <AgentRunStrip runs={runs} language="zho" collapsed={false} onToggle={noop} />
      <button type="button" className="flv-card__btn flv-card__btn--secondary" data-testid="stable-remove" disabled={ids.length < 3} onClick={() => setIds(current => current.filter(id => id !== 'card-11'))}>
        <span className="flv-card__btn-text">示例 · 删掉 card-11 这张卡</span>
      </button>
    </div>
  );
}

function AgentRunStripSample() {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <div className="chat-cards-gallery__panel-width">
      <AgentRunStrip runs={sampleRuns} language="zho" collapsed={collapsed} onToggle={() => setCollapsed(value => !value)} onOpen={() => undefined} />
      <AgentRunStrip runs={sampleRuns} language="zho" collapsed onToggle={() => undefined} />
      <div className="workflow-agent__composer agent-composer chat-cards-gallery__composer-stub" aria-hidden="true">示例 · 输入框</div>
    </div>
  );
}

// 画布完成提醒（差距报告 B8）：用真正的 canvasAgentNoticeFor 从「上一次在跑 → 这一次做完 / 开始等你」推出提醒；全是示例状态。
const noticeNodeIds = new Set(['card-11', 'card-2', 's-wait']);
const noticeMembers = naiwaCanvasMembers(['card-11', 'card-2'], 'zho');
const noticeSamples = [
  canvasAgentNoticeFor({ cardId: 'card-11', title: '示例 · 整理参考图', nodeIds: noticeNodeIds, member: noticeMembers.get('card-11'), drawerOpen: false, language: 'zho',
    previous: { phase: 'running', preview: '', updatedAt: 0 },
    live: { phase: 'done', preview: '示例 · 挑了 6 张参考图，按色调排成两排', completedKey: 'e-1', updatedAt: 1 } }),
  canvasAgentNoticeFor({ cardId: 'card-2', title: '示例 · 第 3 镜改成雨天街角', nodeIds: noticeNodeIds, member: noticeMembers.get('card-2'), drawerOpen: false, language: 'zho',
    previous: { phase: 'running', preview: '', updatedAt: 0 },
    live: { phase: 'running', preview: '', approval: { id: 'ap-n', title: '示例 · 生成 1 张图 · 预估 ¥0.04', targetNodeId: 's-wait' }, updatedAt: 1 } }),
].filter(Boolean) as CanvasAgentNotice[];

function AgentNoticeSample() {
  const [notices, setNotices] = useState(noticeSamples);
  const [looked, setLooked] = useState('');
  return (
    <div className="workflow-workspace chat-cards-gallery__canvas chat-cards-gallery__canvas--notice">
      <CanvasAgentNoticeStack
        notices={notices}
        onLook={notice => setLooked(notice.targetNodeId)}
        onDismiss={notice => setNotices(current => current.filter(item => item.key !== notice.key))}
      />
      {looked && <p className="chat-cards-gallery__note">示例：「去看看」会把画布视口移到节点 {looked}</p>}
    </div>
  );
}

export default function ChatCardsGallery() {
  const [decided, setDecided] = useState('');
  return (
    <div className="chat-cards-gallery iris-chat-page" data-testid="chat-cards-gallery">
      <div className="agent-conversation agent-conversation--page chat-cards-gallery__col">
        <Section id="agent-runs" title="任务条：输入框上方，一行一个 Agent（点汇总折叠）">
          <AgentRunStripSample />
        </Section>
 <Section id="p1-gaps" title="P1 收尾：画布批准键带价格、会话卡在生成的节点写奶蛙 N 号、撞色不重号">
          <P1GapSample />
        </Section>
        <Section id="stable-number" title="奶蛙 N 号按会话固定：删掉一张同色卡，别的卡号码不变">
          <StableNumberSample />
        </Section>
        <Section id="plan-amend" title="计划卡「改一下」：跑完 / 出错 / 选了手动之后，把这一轮的话放回输入框再改">
          <PlanAmendSample />
        </Section>
        <Section id="agent-notice" title="画布完成提醒：没在看的会话卡做完了 / 开始等你，右上角轻轻叫一声">
          <AgentNoticeSample />
        </Section>
        <Section id="node-badge" title="画布节点：Agent 在生成 / 等你确认，标题旁写明是哪个 Agent">
          <NodeBadgeSample />
        </Section>
        <Section id="thread" title="线程：安静的文字 + 打字指示">
          <div className="workflow-agent__messages">
          <div className="workflow-agent__message workflow-agent__message--user"><span>你</span><p>示例 · 把第 3 个镜头改成雨天街景，其余不变。</p></div>
          <div className="workflow-agent__message workflow-agent__message--assistant"><span>Agent</span><AgentMarkdown text="好，我先读一下画布，再只动第 3 镜。" language="zho" /></div>
          </div>
          <div className="workflow-agent__working" data-testid="agent-typing"><AgentWorkingOrb state="breathing" label="正在思考…" meta={<span className="workflow-agent__typing" aria-hidden="true"><i /><i /><i /></span>} /></div>
        </Section>
        <Section id="live" title="长任务：一张活卡">
          <AgentToolSteps tools={runningSteps} running onStop={() => undefined} language="zho" />
        </Section>
        <Section id="receipt" title="完成：一行收据（可展开）">
          <AgentToolSteps tools={doneSteps} running={false} language="zho" />
          <AgentToolSteps tools={[doneSteps[0]]} running={false} language="zho" />
        </Section>
        <Section id="result" title="结果：表格卡 + 代码卡">
          <div className="workflow-agent__messages"><div className="workflow-agent__message workflow-agent__message--assistant"><span>Agent</span><AgentMarkdown text={codeAndTable} language="zho" /></div></div>
        </Section>
        <Section id="timeline" title="工具步骤：一行汇总，点开是时间线">
          <WorkflowAgentMessages messages={timelineThread} language="zho" />
        </Section>
        <Section id="canvas-result" title="画布结果：回到对话（点卡片在画布上定位）">
          <WorkflowAgentMessages messages={canvasThread} nodes={sampleNodes} language="zho" onOpenReference={() => undefined} />
        </Section>
        <Section id="photos" title="附件：正文之后，照片叠放">
          <div className="workflow-agent__messages"><div className="workflow-agent__message workflow-agent__message--assistant"><span>Agent</span><AgentMarkdown text="示例 · 三张参考已放进画布。" language="zho" /><ImageFan className="workflow-agent__message-fan" items={photos} /></div></div>
        </Section>
        <Section id="approval" title="审批卡：一个主按钮，标签原地变化">
          <AgentConfirmCard
            summary="示例 · 修改画布：把第 3 镜改成雨天街角"
            request={{ kind: 'other', command: 'iris_workflow_update', tier: 'write', grantable: true, reason: '示例 · 会改动当前画布上的 1 个节点，可以撤销。' } as never}
            nodes={[]}
            language="zho"
            mandateTasks={3}
            onMandateTasksChange={() => undefined}
            onDecide={(approved, scope) => setDecided(`${approved ? '允许' : '拒绝'} · ${scope}`)}
          />
          {decided && <p className="chat-cards-gallery__note">{decided}</p>}
        </Section>
        <Section id="approval-cost" title="花钱前确认：价格写在主按钮上（估不出写「费用未知」）">
          <AgentConfirmCard
            summary="示例 · 生成 3 张 logo 方案"
            request={{ kind: 'generation', command: 'workflow.node.run', args: { nodeIds: ['l1', 'l2', 'l3'] }, gates: costGates }}
            nodes={[]}
            language="zho"
            mandateTasks={3}
            onMandateTasksChange={() => undefined}
            onDecide={() => undefined}
          />
          <AgentConfirmCard
            summary="示例 · 生成 1 段视频"
            request={{ kind: 'generation', command: 'workflow.node.run', args: {}, gates: [{ ...costGates[0], mediaType: 'video', modelLabel: '示例 · 视频模型', estimatedCost: null, costBasis: 'unknown', costUnknownReason: 'no-pricing-rule' }] }}
            nodes={[]}
            language="zho"
            mandateTasks={3}
            onMandateTasksChange={() => undefined}
            onDecide={() => undefined}
          />
        </Section>
        <Section id="plan-card" title="总管先规划：计划卡列出每一步（谁做 · 做什么 · 等谁），点「开始」才派发">
          <AgentConfirmCard
            summary="示例 · 按计划派 3 个子 Agent"
            request={{ kind: 'other', command: 'iris_delegate_subagent', tool: 'iris_delegate_subagent', args: { plan: { goal: '示例 · 18 秒咖啡店开业短片', steps: [
              { id: 'a', role: '分镜', intent: '示例 · 拆成 3 个镜头并写提示词', dependsOn: [], maxTier: 'write' },
              { id: 'b', role: '文案', intent: '示例 · 写三句旁白', dependsOn: [], maxTier: 'read' },
              { id: 'c', role: '审片', intent: '示例 · 检查镜头和旁白是否对得上', dependsOn: ['a', 'b'], maxTier: 'read' },
            ], layers: [['a', 'b'], ['c']], concurrency: 2 } }, reason: '2 步 · 最多同时 2 个 · 子 Agent 不会生成、不会删除' } as never}
            nodes={[]}
            language="zho"
            mandateTasks={3}
            onMandateTasksChange={() => undefined}
            onDecide={() => undefined}
          />
        </Section>
        <Section id="ask-answered" title="提问卡答完：折成一行「问题 → 你的回答」，点开看全部">
          <WorkflowAgentMessages messages={askedThread} language="zho" />
        </Section>
        <Section id="question" title="提问：永远在最后，短">
          <AgentAskCard form={askForm} language="zho" onSubmit={() => undefined} onCancel={() => undefined} />
        </Section>
      </div>
    </div>
  );
}
