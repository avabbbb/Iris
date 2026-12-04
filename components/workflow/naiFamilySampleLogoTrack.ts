// 新手示例「用奶蛙做一个 LOGO」（2026-12-04）——奶家人新手教程的第三条轨（与零费示例轨、自有素材轨同一套机器）：
// 向导卡 + 顶部进度胶囊（useNaiFamilyChoreographyStore）、奶蛙在场 + 「等你确认」卡（useNaiwaPresenceStore）、
// 三个结果 = 一个首图节点 + metadata.alternates（WorkflowAlternatesStack 斜叠卡）。
// 全程脚本回放：结果是用户自己的三张 logo（public/assets/samples/naiwa-logo/），不调用模型、不花钱，节点与文案都标「示例」。
//
// 步骤：0 上传照片 → 1 问 Agent →（奶蛙在想 / 在做）→ 2 等你确认 → 3 三选一 → 4 素材编辑：换成深色底（打开「调色」，反相 100%，原地改）
// → 5 设为项目封面 / 导出 → 做好了。深色底不再是一张多出来的「生成」节点，而是 Iris 自带的素材编辑（图片调色）在选定的 logo 上原地改。
import { nanoid } from 'nanoid';
import { saveMediaUrl } from '../../services/desktopNetwork';
import { playNaiwaChime } from '../../services/naiwaSpriteAudio';
import { useNaiFamilyChoreographyStore, type ProgressStageItem } from '../../stores/useNaiFamilyChoreographyStore';
import { useNaiwaPresenceStore, type NaiwaApprovalAction } from '../../stores/useNaiwaPresenceStore';
import { createWorkflowNode } from './constants';
import {
  SAMPLE_LOGO_FACES,
  SAMPLE_LOGO_PROMPT,
  sampleLogoAssetHref,
  sampleLogoFaceLabel,
  sampleLogoFaceOf,
  sampleLogoMarkFile,
  type SampleLogoFace,
} from './templates';
import type { WorkflowDocumentOperation, WorkflowMediaAlternate, WorkflowNode } from './types';
import type { ImageFilters } from '../../types';
import type { ChoreographyHostCallbacks } from './naiFamilyOnboardingChoreographer';

export type SampleLogoStep = 'upload' | 'ask' | 'working' | 'approval' | 'pick' | 'edit' | 'editing' | 'finish' | 'done';
/** 在场 Agent 的 id（只在这张示例画布上）。 */
export const SAMPLE_LOGO_AGENT_ID = 'tutorial:naiwa-logo';
/** 脚本回放的节拍：想 → 画 → 停下来等你确认；确认后再画一会儿出三张。 */
export const SAMPLE_LOGO_TIMING = { think: 1600, work: 1800, finish: 900 } as const;
/** 素材编辑这一步的节拍：调色面板打开 → 「反相」一格一格拉到 100% → 停一下让你看清 → 应用。 */
export const SAMPLE_LOGO_EDIT_TIMING = { open: 600, step: 220, hold: 1400 } as const;
/** 深色底 = 图片调色里的「反相」拉满（黑线白底 → 白线深底）。 */
export const SAMPLE_LOGO_DARK_FILTERS: Partial<ImageFilters> = { invert: 100 };
const INVERT_STEPS = [25, 50, 75, 100] as const;

const STEP_INDEX: Record<SampleLogoStep, number> = { upload: 0, ask: 1, working: 1, approval: 2, pick: 3, edit: 4, editing: 4, finish: 5, done: 6 };
const stepIndex = (step: SampleLogoStep) => (step === 'working' && memory.approved ? STEP_INDEX.approval : STEP_INDEX[step]);
const TOTAL_STEPS = 6;
/** 示例每一步移视图都限定在 70%–100%：节点不会缩到看不清，也不会放到糊。 */
const SAMPLE_ZOOM = { min: 0.7, max: 1 } as const;
/** 示例节点之间的横向间距（世界坐标）。照片 · logo 两张 280 宽 + 一个间距 = 660，70% 时 ≈462px，
 * 1440 宽下放得进图层栏和对话面板之间、两边各留 ≥24px（focusBounds 的停靠间距）。 */
export const SAMPLE_LOGO_SPACING = 100;

/** 取景框：横向只框节点本身（两边的呼吸空间由 focusBounds 按停靠面板留），纵向给下面的向导卡留位置。 */
function frame(left: number, right: number, node: Pick<WorkflowNode, 'position' | 'height'>) {
  return { x: left, y: node.position.y - 100, width: right - left, height: node.height + 340 };
}
/** 从照片到 logo 的位置——第 1–6 步同一个横向范围，镜头不来回跳。 */
function fullFrame(photo: Pick<WorkflowNode, 'position' | 'width' | 'height'>) {
  return frame(photo.position.x, photo.position.x + photo.width * 2 + SAMPLE_LOGO_SPACING, photo);
}

const memory = {
  projectId: '' as string,
  step: 'upload' as SampleLogoStep,
  logoNodeId: '' as string,
  initialVariant: '' as string,
  /** 已经点过「确认」：之后的「在做」属于第 3 步（出图），不是第 2 步。 */
  approved: false,
  timers: [] as Array<ReturnType<typeof setTimeout>>,
  unregister: null as null | (() => void),
};

const zhOf = (host: Pick<ChoreographyHostCallbacks, 'language'>) => host.language === 'zho';
const nodeByRole = (nodes: readonly WorkflowNode[], role: NonNullable<WorkflowNode['metadata']['sampleRole']>) => nodes.find(node => node.metadata?.sampleRole === role && node.isVisible !== false);

/** 这张画布是不是「用奶蛙做 LOGO」示例（有示例照片节点）。 */
export function isSampleLogoCanvas(nodes: readonly WorkflowNode[]): boolean {
  return Boolean(nodeByRole(nodes, 'naiwa-logo:photo'));
}

export function sampleLogoTutorialStep(): SampleLogoStep {
  return memory.step;
}

function clearTimers() {
  memory.timers.forEach(clearTimeout);
  memory.timers = [];
}

function later(ms: number, run: () => void) {
  memory.timers.push(setTimeout(run, ms));
}

/** 离开示例画布 / 关掉教程：收走计时器、在场的奶蛙和它的确认处理函数。 */
export function resetSampleLogoTutorial() {
  clearTimers();
  memory.unregister?.();
  memory.unregister = null;
  useNaiwaPresenceStore.getState().remove(SAMPLE_LOGO_AGENT_ID);
  memory.projectId = '';
  memory.step = 'upload';
  memory.logoNodeId = '';
  memory.initialVariant = '';
  memory.approved = false;
}

/** 向导被关掉：停下脚本、收走奶蛙（画布上已经放好的示例节点留着），这张画布不再重新布置。 */
export function dismissSampleLogoTutorial() {
  clearTimers();
  memory.unregister?.();
  memory.unregister = null;
  useNaiwaPresenceStore.getState().remove(SAMPLE_LOGO_AGENT_ID);
  memory.step = 'done';
  useNaiFamilyChoreographyStore.getState().setProgressStages([]);
  useNaiFamilyChoreographyStore.getState().setOnboarding({ busy: false });
}

/** 正在哪张画布上布置示例（空 = 没有）。 */
export const sampleLogoTutorialProjectId = () => memory.projectId;

function stages(zh: boolean, step: SampleLogoStep): ProgressStageItem[] {
  const order: Array<{ id: string; zho: string; en: string }> = [
    { id: 'upload', zho: '上传照片', en: 'Photo' },
    { id: 'ask', zho: '问 Agent', en: 'Ask' },
    { id: 'approve', zho: '确认', en: 'Approve' },
    { id: 'pick', zho: '三选一', en: 'Pick' },
    { id: 'edit', zho: '换深色底', en: 'Dark ground' },
    { id: 'finish', zho: '封面 / 导出', en: 'Cover' },
  ];
  const current = stepIndex(step);
  return order.map((item, index) => ({
    id: item.id,
    label: zh ? item.zho : item.en,
    color: '#3ad9c9',
    count: 0,
    status: step === 'done' || index < current ? 'done' : index === current ? 'active' : 'pending',
  }));
}

function showStep(host: ChoreographyHostCallbacks, step: SampleLogoStep) {
  const zh = zhOf(host);
  memory.step = step;
  const store = useNaiFamilyChoreographyStore.getState();
  store.setProgressStages(stages(zh, step));
  const base = { visible: true, step: stepIndex(step), totalSteps: TOTAL_STEPS, actorCharacter: 'naiwa' as const };
  const prompt = zh ? SAMPLE_LOGO_PROMPT.zho : SAMPLE_LOGO_PROMPT.eng;
  if (step === 'upload') {
    store.setGuide({
      ...base,
      actorState: 'idle',
      title: zh ? '第 1 步 · 上传照片' : 'Step 1 · Upload a photo',
      body: zh
        ? '示例「用奶蛙做一个 LOGO」：照片已经在画布上了（你也可以拖入自己的）。下一步，把它交给 Agent。'
        : 'Sample “Make a logo from Naiwa”: the photo is already on the canvas (you can drop your own). Next, hand it to the Agent.',
      tabHint: 'Tab',
      primaryLabel: zh ? '下一步：问 Agent' : 'Next: ask the Agent',
      primaryActionId: 'sample-logo:next',
    });
  } else if (step === 'ask') {
    store.setGuide({
      ...base,
      actorState: 'present',
      title: zh ? '第 2 步 · 问 Agent' : 'Step 2 · Ask the Agent',
      body: zh ? '跟 Agent 说一句要拿这张照片做什么：' : 'Tell the Agent what to make from the photo:',
      quote: prompt,
      tabHint: 'Tab',
      primaryLabel: zh ? '发送' : 'Send',
      primaryActionId: 'sample-logo:next',
    });
  } else if (step === 'working') {
    store.setGuide({
      ...base,
      actorState: 'think',
      title: memory.approved
        ? (zh ? '第 3 步 · 奶蛙在出图（示例）' : 'Step 3 · Naiwa is drawing (sample)')
        : (zh ? '第 2 步 · 奶蛙在做（示例）' : 'Step 2 · Naiwa is on it (sample)'),
      body: memory.approved
        ? (zh ? '你确认了，奶蛙在出 3 个方案。示例不调用模型、不花钱。' : 'You said OK; Naiwa is making 3 marks. The sample calls no model and costs nothing.')
        : (zh ? '它先看照片、找轮廓，再画 logo。示例不调用模型、不花钱。' : 'It studies the photo, finds the outline, then draws. The sample calls no model and costs nothing.'),
      quote: prompt,
    });
  } else if (step === 'approval') {
    store.setGuide({
      ...base,
      actorState: 'wait',
      title: zh ? '第 3 步 · 等你确认' : 'Step 3 · Your OK',
      body: zh ? '动手出图之前，Agent 会停下来问你。点节点旁的「确认」，或按 Tab。' : 'Before it makes images the Agent stops and asks. Press Confirm beside the node, or Tab.',
      tabHint: 'Tab',
      primaryLabel: zh ? '确认' : 'Confirm',
      primaryActionId: 'sample-logo:next',
    });
  } else if (step === 'pick') {
    store.setGuide({
      ...base,
      actorState: 'present',
      title: zh ? '第 4 步 · 三个方案，选一个' : 'Step 4 · Three marks, pick one',
      body: zh
        ? '三张叠在一起：悬停散开，点右上角「3 张」展开，在喜欢的那张上点「设为首图」。也可以直接用当前这张。'
        : 'They are stacked: hover to fan out, open “3” at the top right, and press “Make primary” on the one you like. Or keep the current one.',
      tabHint: 'Tab',
      primaryLabel: zh ? '就用这张' : 'Use this one',
      primaryActionId: 'sample-logo:next',
    });
  } else if (step === 'edit') {
    store.setGuide({
      ...base,
      actorState: 'present',
      title: zh ? '第 5 步 · 素材编辑：换成深色底' : 'Step 5 · Edit in place: dark ground',
      body: zh
        ? 'Iris 自带素材编辑：选中图片，顶部工具条点「调色」。示例替你打开，把「反相」拉到 100%——就在这张 logo 上改，不生成新图、不花钱。'
        : 'Iris has built-in asset editing: select an image, then “Adjust” in its toolbar. The sample opens it for you and pulls Invert to 100% — right on this logo, no new image, no cost.',
      tabHint: 'Tab',
      primaryLabel: zh ? '打开调色' : 'Open Adjust',
      primaryActionId: 'sample-logo:next',
    });
  } else if (step === 'editing') {
    store.setGuide({
      ...base,
      actorState: 'think',
      title: zh ? '第 5 步 · 正在调色（示例）' : 'Step 5 · Adjusting (sample)',
      body: zh ? '「反相」0 → 100%：黑线白底变成白线深底。原图还在，随时在「调色」里改回。' : 'Invert 0 → 100%: black on white becomes white on dark. The original stays; change it back any time in Adjust.',
    });
  } else if (step === 'finish') {
    store.setGuide({
      ...base,
      actorState: 'present',
      title: zh ? '第 6 步 · 设为项目封面 / 导出' : 'Step 6 · Cover or export',
      body: zh
        ? 'logo 已经原地换成深色底（白线，给深色界面用）。设为封面后，首页上这个项目就显示它；导出的是原图（黑线）。'
        : 'The logo now has a dark ground, edited in place (white lines for dark screens). Make it the cover and Home shows it; Export saves the original (black lines).',
      tabHint: 'Tab',
      primaryLabel: zh ? '设为项目封面' : 'Set as project cover',
      primaryActionId: 'sample-logo:next',
      secondaryLabel: zh ? '导出' : 'Export',
      secondaryActionId: 'sample-logo:export',
    });
  } else {
    store.setGuide({
      ...base,
      actorState: 'done',
      title: zh ? '做好了：你的第一个 logo（示例）' : 'Done: your first logo (sample)',
      body: zh ? '回首页能看到这个封面。拖入你自己的照片，就能用同样的方式做。' : 'Home now shows it as the cover. Drop in your own photo to do the same for real.',
      primaryLabel: zh ? '导入我的照片' : 'Import my photo',
      primaryActionId: 'onboarding-pick-image',
      secondaryLabel: zh ? '关闭' : 'Close',
      secondaryActionId: 'dismiss-guide',
    });
  }
}

/**
 * 打开示例画布时调用：每次打开从第 1 步开始（已经走完的画布——logo 结果已在——直接停在最后一步）。
 * 同一张画布重复调用不重复布置。
 */
export function armSampleLogoTutorial(host: ChoreographyHostCallbacks, projectId: string) {
  if (memory.projectId === projectId) return;
  resetSampleLogoTutorial();
  memory.projectId = projectId;
  const store = useNaiFamilyChoreographyStore.getState();
  store.setOnboarding({ track: 'sample-logo', step: 0, busy: false });
  const nodes = host.getNodes();
  const logo = nodeByRole(nodes, 'naiwa-logo:logo');
  if (logo && logo.metadata.href) {
    memory.logoNodeId = logo.id;
    showStep(host, nodes.some(node => node.metadata?.projectCover) ? 'done' : isDarkGround(logo) ? 'finish' : 'pick');
    memory.initialVariant = logo.metadata.mediaVariantId || logo.id;
    return;
  }
  const photo = nodeByRole(nodes, 'naiwa-logo:photo');
  // 示例只有一张照片时「适配视图」会放到很大：留出右边两张结果的位置，向导卡也不压住照片。
  if (photo) later(350, () => host.focusBounds(fullFrame(photo), SAMPLE_ZOOM));
  if (photo) useNaiwaPresenceStore.getState().upsert({ id: SAMPLE_LOGO_AGENT_ID, canvasId: projectId, name: zhOf(host) ? '奶蛙' : 'Naiwa', tint: 'mint', character: 'naiwa', state: 'idle', target: { nodeId: photo.id } });
  showStep(host, 'upload');
}

/** 选定的 logo 已经在「调色」里反相成深色底了吗。 */
export function isDarkGround(node: Pick<WorkflowNode, 'metadata'> | undefined): boolean {
  return (node?.metadata.filters?.invert ?? 0) >= 100;
}

function markMedia(face: SampleLogoFace, zh: boolean) {
  return {
    href: sampleLogoAssetHref(sampleLogoMarkFile(face)),
    name: `${zh ? '示例 · 奶蛙 logo · ' : 'Sample · Naiwa logo · '}${sampleLogoFaceLabel(face, zh ? 'zho' : 'en')}.webp`,
    mimeType: 'image/webp',
    naturalWidth: 768,
    naturalHeight: 768,
  };
}

function startWorking(host: ChoreographyHostCallbacks) {
  const zh = zhOf(host);
  const presence = useNaiwaPresenceStore.getState();
  const photo = nodeByRole(host.getNodes(), 'naiwa-logo:photo');
  if (!photo) return;
  const prompt = zh ? SAMPLE_LOGO_PROMPT.zho : SAMPLE_LOGO_PROMPT.eng;
  showStep(host, 'working');
  useNaiFamilyChoreographyStore.getState().setOnboarding({ busy: true });
  playNaiwaChime('ack');
  presence.upsert({
    id: SAMPLE_LOGO_AGENT_ID,
    canvasId: memory.projectId,
    name: zh ? '奶蛙' : 'Naiwa',
    tint: 'mint',
    character: 'naiwa',
    state: 'thinking',
    target: { nodeId: photo.id },
    caption: zh ? '奶蛙在看这张照片…（示例）' : 'Naiwa is looking at the photo… (sample)',
    thought: zh ? ['找轮廓', '去掉颜色', '留下眼睛'] : ['outline', 'drop colour', 'keep the eyes'],
  });
  later(SAMPLE_LOGO_TIMING.think, () => {
    // 结果节点先空着出现（奶蛙站上去画：空白节点上是微光骨架），确认后才填进三张。
    const logo: WorkflowNode = {
      ...createWorkflowNode(nanoid(), 'image', { x: photo.position.x + photo.width + SAMPLE_LOGO_SPACING, y: photo.position.y }, {
        prompt,
        status: 'idle',
        sampleRole: 'naiwa-logo:logo',
      }),
      title: zh ? '示例 · 奶蛙 logo' : 'Sample · Naiwa logo',
      width: photo.width,
      height: photo.height,
    };
    const ops: WorkflowDocumentOperation[] = [
      { type: 'add_node', node: logo },
      { type: 'connect_nodes', fromNodeId: photo.id, toNodeId: logo.id },
    ];
    if (!host.applyOps(ops)) return;
    memory.logoNodeId = logo.id;
    host.selectNodes([]); // 新节点不带选中：不弹提示词条（示例不是让你真的去生成）
    host.focusBounds(fullFrame(photo), SAMPLE_ZOOM);
    const live = useNaiwaPresenceStore.getState();
    live.patch(SAMPLE_LOGO_AGENT_ID, { caption: zh ? '奶蛙正在画 logo…（示例）' : 'Naiwa is drawing… (sample)', thought: zh ? ['极简', '黑白', '一笔一笔'] : ['minimal', 'black & white'] });
    live.moveTo(SAMPLE_LOGO_AGENT_ID, { nodeId: logo.id }, 'working');
    later(SAMPLE_LOGO_TIMING.work, () => askApproval(host));
  });
}

function askApproval(host: ChoreographyHostCallbacks) {
  const zh = zhOf(host);
  const presence = useNaiwaPresenceStore.getState();
  presence.patch(SAMPLE_LOGO_AGENT_ID, {
    state: 'approval',
    caption: undefined,
    thought: undefined,
    approval: {
      title: zh ? '出 3 个 logo 方案？' : 'Make 3 logo marks?',
      detail: zh ? '示例结果 · 不调用模型、不花钱' : 'Sample results · no model call, no cost',
      confirmLabel: zh ? '确认' : 'Confirm',
    },
  });
  memory.unregister?.();
  memory.unregister = presence.registerApproval(SAMPLE_LOGO_AGENT_ID, action => onApproval(host, action));
  useNaiFamilyChoreographyStore.getState().setOnboarding({ busy: false });
  showStep(host, 'approval');
  playNaiwaChime('waiting');
}

function onApproval(host: ChoreographyHostCallbacks, action: NaiwaApprovalAction): boolean {
  if (memory.step !== 'approval') return false;
  const zh = zhOf(host);
  if (action === 'confirm') { deliverResults(host); return true; }
  if (action === 'revise') {
    host.setNotice(zh ? '示例的要求是固定的；在你自己的画布里，「改一下」会把要求打开给你改。' : 'The sample request is fixed; on your own canvas “Revise” opens the request for editing.');
    return true;
  }
  host.setNotice(zh ? '好的，先不出图。想继续时点「确认」或按 Tab。' : 'OK, holding off. Press Confirm or Tab to continue.');
  return true;
}

function deliverResults(host: ChoreographyHostCallbacks) {
  const zh = zhOf(host);
  memory.unregister?.();
  memory.unregister = null;
  memory.approved = true;
  const presence = useNaiwaPresenceStore.getState();
  presence.patch(SAMPLE_LOGO_AGENT_ID, { state: 'working', approval: undefined, caption: zh ? '奶蛙在出 3 个方案…（示例）' : 'Naiwa is making 3 marks… (sample)' });
  showStep(host, 'working');
  useNaiFamilyChoreographyStore.getState().setOnboarding({ busy: true });
  later(SAMPLE_LOGO_TIMING.finish, () => {
    const logo = host.getNodes().find(node => node.id === memory.logoNodeId);
    if (!logo) return;
    const batchId = `sample-logo-${nanoid(6)}`;
    const [first, ...rest] = SAMPLE_LOGO_FACES;
    const alternates: WorkflowMediaAlternate[] = rest.map((face, index) => ({
      id: `${logo.id}-${face}`,
      type: 'image',
      title: `${zh ? '示例 · 奶蛙 logo · ' : 'Sample · Naiwa logo · '}${sampleLogoFaceLabel(face, host.language)}`,
      width: logo.width,
      height: logo.height,
      batchId,
      batchIndex: index + 1,
      metadata: { ...markMedia(face, zh), prompt: logo.metadata.prompt, status: 'success' },
    }));
    const ok = host.applyOps([{
      type: 'update_node',
      id: logo.id,
      metadata: { ...markMedia(first, zh), status: 'success', mediaVariantId: `${logo.id}-${first}`, alternates },
    }]);
    if (!ok) return;
    memory.initialVariant = `${logo.id}-${first}`;
    // 照片 + 斜叠卡一起留在视图里（和上一步同一个取景，不在图层栏后面丢掉照片），向导卡在下面也不压住它。
    const photo = nodeByRole(host.getNodes(), 'naiwa-logo:photo');
    host.focusBounds(photo ? fullFrame(photo) : frame(logo.position.x, logo.position.x + logo.width * 2 + SAMPLE_LOGO_SPACING, logo), SAMPLE_ZOOM);
    const live = useNaiwaPresenceStore.getState();
    live.patch(SAMPLE_LOGO_AGENT_ID, { state: 'done', caption: zh ? '好了 3 个（示例）' : '3 ready (sample)' });
    later(2400, () => useNaiwaPresenceStore.getState().remove(SAMPLE_LOGO_AGENT_ID));
    useNaiFamilyChoreographyStore.getState().setOnboarding({ busy: false });
    showStep(host, 'pick');
    playNaiwaChime('done');
  });
}

/** 选定了一张：斜叠卡收起，进入「素材编辑：换成深色底」。不再放一张多出来的深色版节点。 */
function confirmPick(host: ChoreographyHostCallbacks) {
  const logo = host.getNodes().find(node => node.id === memory.logoNodeId);
  if (!logo) return;
  host.collapseAlternates?.(logo.id);
  host.selectNodes([]); // 向导不替你选中：选中会弹提示词条压住向导卡
  const photo = nodeByRole(host.getNodes(), 'naiwa-logo:photo');
  host.focusBounds(photo ? fullFrame(photo) : frame(logo.position.x, logo.position.x + logo.width, logo), SAMPLE_ZOOM);
  showStep(host, isDarkGround(logo) ? 'finish' : 'edit');
}

/**
 * 素材编辑（脚本回放）：打开 Iris 自带的「图片调色」，把「反相」一格一格拉到 100%，停一下，应用——原地改这张 logo
 * （node.metadata.filters，非破坏、可撤销、$0）。别的图片工具正开着、或你中途把面板关了，就直接写同一组参数，结果一样。
 */
function applyDarkGround(host: ChoreographyHostCallbacks) {
  const logo = host.getNodes().find(node => node.id === memory.logoNodeId);
  if (!logo) return;
  const base = { ...(logo.metadata.filters || {}) };
  const target = { ...base, ...SAMPLE_LOGO_DARK_FILTERS };
  showStep(host, 'editing');
  useNaiFamilyChoreographyStore.getState().setOnboarding({ busy: true });
  const api = host.imageFilters;
  const done = () => {
    const now = host.getNodes().find(node => node.id === memory.logoNodeId);
    if (now && !isDarkGround(now)) host.applyOps([{ type: 'update_node', id: now.id, metadata: { filters: target } }]);
    host.selectNodes([]);
    useNaiFamilyChoreographyStore.getState().setOnboarding({ busy: false });
    showStep(host, 'finish');
    playNaiwaChime('done');
  };
  if (!api || !api.open(logo.id)) { done(); return; }
  const { open, step, hold } = SAMPLE_LOGO_EDIT_TIMING;
  INVERT_STEPS.forEach((value, index) => later(open + index * step, () => api.preview({ ...base, invert: value })));
  later(open + INVERT_STEPS.length * step + hold, () => { api.confirm(target); done(); });
}

/** 封面 = 选定的那张 logo（已经原地换成深色底；Iris 只有暗色，首页上白底大方块会很刺眼）。首页按它的调色参数显示。 */
function setCover(host: ChoreographyHostCallbacks) {
  const zh = zhOf(host);
  const nodes = host.getNodes();
  const coverId = memory.logoNodeId;
  if (!nodes.some(node => node.id === coverId)) return;
  const ops: WorkflowDocumentOperation[] = nodes
    .filter(node => node.metadata?.projectCover && node.id !== coverId)
    .map(node => ({ type: 'update_node' as const, id: node.id, metadata: { projectCover: false } }));
  ops.push({ type: 'update_node', id: coverId, metadata: { projectCover: true } });
  if (!host.applyOps(ops)) return;
  host.setNotice(zh ? '已设为项目封面（示例）' : 'Set as the project cover (sample)');
  showStep(host, 'done');
  playNaiwaChime('done');
}

/** 导出当前选中的那张 logo（原图，黑线；深色底是调色参数，不烧进文件）。 */
export function exportSampleLogo(host: ChoreographyHostCallbacks) {
  const logo = host.getNodes().find(node => node.id === memory.logoNodeId);
  const href = logo?.metadata.href;
  if (!logo || !href) return;
  void saveMediaUrl(href, logo.metadata.name || logo.title || logo.id).catch(error => console.warn('[Sample logo] Export failed.', error));
}

/** 向导主按钮 / Tab：按当前步骤往前走一步。在做的时候（busy）不响应。 */
export function advanceSampleLogoTutorial(host: ChoreographyHostCallbacks) {
  if (useNaiFamilyChoreographyStore.getState().onboardingBusy) return;
  switch (memory.step) {
    case 'upload': showStep(host, 'ask'); return;
    case 'ask': startWorking(host); return;
    case 'approval': onApproval(host, 'confirm'); return;
    case 'pick': confirmPick(host); return;
    case 'edit': applyDarkGround(host); return;
    case 'finish': setCover(host); return;
    default: return;
  }
}

/** 画布节点变了（WorkflowAlternatesStack 里点了「设为首图」）：在三选一这步就当作选定了。 */
export function noteSampleLogoNodes(host: ChoreographyHostCallbacks, nodes: readonly WorkflowNode[]) {
  if (memory.step !== 'pick' || !memory.logoNodeId || !memory.initialVariant) return;
  const logo = nodes.find(node => node.id === memory.logoNodeId);
  const variant = logo ? logo.metadata.mediaVariantId || logo.id : '';
  if (variant && variant !== memory.initialVariant) confirmPick(host);
}
