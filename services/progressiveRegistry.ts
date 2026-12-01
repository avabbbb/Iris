/**
 * Progressive ToolSearch, SkillSearch & Model Craft Capability Cards (`services/progressiveRegistry.ts`).
 *
 * Solves two structural bottlenecks in Creative Agent harnesses:
 *   1. Prompt Bloat & Cache Busting: Instead of dumping every extended tool schema and full SOP into
 *      the base system prompt, keeps L0/L1 byte-identical and lets the Agent discover tools, skills,
 *      usage examples (`ToolUseExample[]`), and model craft cards progressively on demand.
 *   2. 4-Layer Capability Hierarchy + Model Craft Routing:
 *      - `atomic`    : Single deterministic or generation primitives
 *      - `composite` : Multi-step deterministic pipelines (e.g., 100-clip batch keyframe + QA in 1 call)
 *      - `skill`     : Domain SOP packages (`SKILL.md` + `references/` + `scripts/` + `assets/` + `evals/`)
 *      - `app`       : Interactive/editable engineering artifacts (`plugin:code-project`, host bridges)
 *      - `craftCard` : Verified model craft capability cards (in-place fidelity, first/last frame,
 *                      omni-ref, white-model depth, zero-drift local repair, 10-bit 4:2:2 transcoding)
 */

import type { AgentSkillCatalog, AgentSkillEntry } from './agentSkills';
import { openModelRegistry } from './openModelRegistry';

export type HarnessCapabilityLayer = 'atomic' | 'composite' | 'skill' | 'app';

export interface ToolUseExample {
  readonly scenario: string;
  readonly input: Record<string, unknown>;
  readonly expectedOutcomeSummary: string;
}

export interface ProgressiveToolEntry {
  readonly id: string;
  readonly name: string;
  readonly layer: HarnessCapabilityLayer;
  readonly description: string;
  readonly keywords: readonly string[];
  readonly costTier: 'free' | 'spend';
  readonly tier: 'read' | 'write' | 'exec';
  readonly supportsBatchProgrammatic: boolean;
  readonly deferredSchema?: Record<string, unknown>;
  readonly examples: readonly ToolUseExample[];
  readonly skillPackageLayout?: {
    readonly hasSkillMd: boolean;
    readonly references: readonly string[];
    readonly scripts: readonly string[];
    readonly assets: readonly string[];
    readonly evals: readonly string[];
  };
}

export interface ModelCraftCapabilityCard {
  readonly id: string;
  readonly title: string;
  readonly craftDomain:
    | 'in-place-fidelity'
    | 'first-last-frame'
    | 'omni-reference'
    | 'depth-white-model'
    | 'character-consistency'
    | 'local-zero-drift'
    | 'media-compatibility'
    | 'motion-code';
  readonly summary: string;
  readonly whenToUse: readonly string[];
  readonly avoidWhen: readonly string[];
  readonly recommendedTools: readonly string[];
  readonly preferredModelCapabilities: readonly string[];
  readonly costTier: 'free' | 'cheap' | 'standard' | 'premium';
  readonly verificationChecklist: readonly string[];
  readonly keywords: readonly string[];
}

export interface ProgressiveSearchHit<T> {
  readonly item: T;
  readonly score: number;
  readonly matchedTokens: readonly string[];
}

export interface ProgressiveSkillSearchHit {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly source: 'bundled' | 'project' | 'local' | 'craft-registry';
  readonly score: number;
  readonly matchedTokens: readonly string[];
  readonly packageLayout?: ProgressiveToolEntry['skillPackageLayout'];
  readonly recommendedReadCall: { tool: 'iris_skill_read'; args: { id: string } };
}

/**
 * Bilingual tokenizer producing Latin words + CJK character bigrams so Chinese queries
 * ("人物替换", "原地保真", "首尾帧", "白模", "批量抽帧", "剪映草稿") match with high recall & precision.
 */
export function tokenizeProgressiveQuery(text: string): string[] {
  const normalized = String(text || '').toLowerCase().trim();
  if (!normalized) return [];
  const tokens = new Set<string>();

  // Latin / numeric / hyphen / underscore words
  const latinMatches = normalized.match(/[a-z0-9][a-z0-9._-]{1,}/g);
  if (latinMatches) {
    for (let i = 0; i < latinMatches.length; i++) tokens.add(latinMatches[i]);
  }

  // CJK contiguous runs -> whole run + 2-char bigrams for sub-phrase matching
  const cjkRuns = normalized.match(/[\u4e00-\u9fa5]{2,}/g);
  if (cjkRuns) {
    for (let r = 0; r < cjkRuns.length; r++) {
      const run = cjkRuns[r];
      tokens.add(run);
      if (run.length > 2) {
        for (let i = 0; i <= run.length - 2; i++) {
          tokens.add(run.slice(i, i + 2));
        }
      }
    }
  }
  return [...tokens];
}

export const DEFAULT_MODEL_CRAFT_CARDS: readonly ModelCraftCapabilityCard[] = Object.freeze([
  {
    id: 'craft:in-place-zero-drift',
    title: '原地局部保真与零漂移修补（优先 $0 本地）',
    craftDomain: 'local-zero-drift',
    summary: '用户要求“只改领带/Logo/瑕疵/背景局部，人脸和其余像素绝对不动”时，先走 $0 本地修复或蒙版外像素锁死回贴，严禁无校验整图重绘。',
    whenToUse: ['局部换领带/擦水印/修瑕疵', '用户圈选区域 [iris:region ...]', '要求人脸/服装/构图严格保持不变'],
    avoidWhen: ['需要彻底重构构图或全新机位'],
    recommendedTools: ['iris_localized_repair_qa', 'iris_ts_sandbox', 'iris_workflow_media_view'],
    preferredModelCapabilities: ['local-zero-drift', 'i2i-inpaint-with-mask-lock'],
    costTier: 'free',
    verificationChecklist: ['验证 outsideChangedPixels === 0', '查看红色差异热力图确认无漂移'],
    keywords: ['原地', '保真', '零漂移', '局部', '修补', '蒙版', 'inpaint', 'mask', 'zero-drift', 'fidelity'],
  },
  {
    id: 'craft:first-last-frame-transition',
    title: '首尾帧精准过渡与连续分镜控制',
    craftDomain: 'first-last-frame',
    summary: '需要从指定起点画面平滑运动到指定终点画面时，先锁定两张构图/光线一致的关键帧，再路由到支持 first-last-frame 的视频模型。',
    whenToUse: ['A 镜头转场到 B 镜头', '产品旋转/开盒起止态明确', '续镜（截取上一段尾帧作下一段首帧）'],
    avoidWhen: ['只需要无约束文生视频'],
    recommendedTools: ['iris_models_list', 'iris_video_tool', 'iris_generate', 'iris_workflow_media_view'],
    preferredModelCapabilities: ['first-last-frame', 'i2v'],
    costTier: 'standard',
    verificationChecklist: ['首尾帧画幅与主体比例一致', '调用 iris_models_list 确认目标线路支持 first-last-frame'],
    keywords: ['首尾帧', '转场', '续镜', 'first_frame', 'last_frame', 'transition', 'i2v', '视频'],
  },
  {
    id: 'craft:omni-reference-consistency',
    title: '多参考全能一致性（角色 + 场景 + 风格 + 道具锚点）',
    craftDomain: 'omni-reference',
    summary: '跨多镜头保持同一人物/产品/风格时，先建立并经用户批准锚点（A01/S01/P01/T01），显式标注每个参考的 purpose 并校验参考上限。',
    whenToUse: ['多镜头广告/漫剧/短片', '同一主角跨场景出场', '产品三视图锁定外观'],
    avoidWhen: ['单张随机灵感探索'],
    recommendedTools: ['iris_models_list', 'iris_generate', 'iris_workflow_media_view'],
    preferredModelCapabilities: ['omni-ref', 'i2i', 'reference-to-video'],
    costTier: 'standard',
    verificationChecklist: ['每个参考标注明确 purpose（subject/style/background）', '生成后用 media_view(compare=true) 对照源锚点自检'],
    keywords: ['全能参考', '多参考', '一致性', '锚点', '角色', 'omni', 'reference', 'consistency', 'character'],
  },
  {
    id: 'craft:depth-white-model-control',
    title: '白模 / 深度结构引导控制（零漂移空间骨骼）',
    craftDomain: 'depth-white-model',
    summary: '复杂机位运动或建筑/产品空间透视容易崩坏时，先用本地零费用白模灰度参考（renderWhiteModelClayRgba）锁定明暗与几何结构，再交给视频/图像模型渲染材质。',
    whenToUse: ['复杂透视/产品工业设计渲染', '需要严格锁定空间布局与运动轨迹'],
    avoidWhen: ['纯平面文字排版或简单风格化'],
    recommendedTools: ['iris_media_compatibility', 'iris_ts_sandbox', 'iris_generate'],
    preferredModelCapabilities: ['video-depth', 'omni-ref'],
    costTier: 'cheap',
    verificationChecklist: ['输出白模对比度清晰、无过曝死白', '确认模型支持 depth / structure 参考'],
    keywords: ['白模', '深度', '结构控制', 'depth', 'clay', 'white-model', '透视', '机位'],
  },
  {
    id: 'craft:studio-cutout-and-three-backdrop-qa',
    title: '棚拍人像抠图 + 光线合成 + 黑白红三底边缘质检（$0）',
    craftDomain: 'character-consistency',
    summary: '纯色/棚拍背景主体换背景或人物合成时，先走 $0 本地洪泛抠图与去溢色，合成后必出黑白红三底边缘质检条检查发丝与绿/灰边。',
    whenToUse: ['商品白底抠图', '人像换背景', '人物替换前期准备'],
    avoidWhen: ['极度杂乱的低照度动态实拍背景（可交外部抠图模型）'],
    recommendedTools: ['iris_local_cutout_composite', 'iris_workflow_media_view'],
    preferredModelCapabilities: ['local-cutout', 'i2i'],
    costTier: 'free',
    verificationChecklist: ['查看三底边缘质检条确认黑/白/红三底均无明显毛边或溢色'],
    keywords: ['抠图', '人物替换', '三底质检', '合成', 'cutout', 'matting', 'composite', 'edge'],
  },
  {
    id: 'craft:10bit-422-and-raw-compat',
    title: '10-bit 4:2:2 / ProRes / RAW 专业相机素材兼容预处理',
    craftDomain: 'media-compatibility',
    summary: 'Sony/Canon/ARRI 10-bit 4:2:2 视频或超大 RAW/JPEG 在浏览器或模型接口中易黑屏/报错时，先检测并规划 8-bit 4:2:0 H.264 偶数尺寸转码与等比缩放。',
    whenToUse: ['相机直出 10-bit / 4:2:2 / ProRes / HEVC 素材', '视频在浏览器黑屏或奇数宽高报错', '单张原图 >10MB 或 >4096px'],
    avoidWhen: ['已经是标准 8-bit yuv420p H.264 偶数尺寸 MP4'],
    recommendedTools: ['iris_media_compatibility', 'iris_asset_triage', 'iris_ts_sandbox'],
    preferredModelCapabilities: ['local-ffmpeg-transcode'],
    costTier: 'free',
    verificationChecklist: ['目标像素格式 yuv420p、8-bit、宽高均为偶数', '转码后用黑屏/首帧检查确认画面正常'],
    keywords: ['10bit', '10-bit', '422', '4:2:2', 'prores', 'raw', '转码', '兼容', '黑屏', 'ffmpeg', 'transcode'],
  },
  {
    id: 'craft:host-bridge-and-jianying-sync',
    title: '专业后期宿主实时桥接（Resolve / AE / PR / PS / 剪映只读草稿）',
    craftDomain: 'motion-code',
    summary: '需要读取 DaVinci Resolve / After Effects / Premiere / Photoshop 实时时间线或剪映本地草稿上下文，并将达标产物安全入库 Media Pool（绝不直接覆写原时间线或解析 Resolve 私有 .drp）。',
    whenToUse: ['读取当前 Resolve/AE/PR 工程上下文', '查看剪映/CapCut 本地草稿分轨与时长', '把生成的镜头候选送回宿主 Media Pool'],
    avoidWhen: ['纯网页独立创作且本机未启动 Companion Bridge'],
    recommendedTools: ['iris_studio_host_context', 'iris_canvas_lineage'],
    preferredModelCapabilities: ['companion-host-bridge'],
    costTier: 'free',
    verificationChecklist: ['核对 expectedDocumentId 防止错写工程', 'Resolve 仅经官方 Media Pool ImportMedia；剪映严格只读'],
    keywords: ['resolve', 'davinci', '达芬奇', 'ae', 'after-effects', 'premiere', 'pr', 'photoshop', 'ps', '剪映', 'jianying', 'capcut', '宿主', '桥接', '草稿'],
  },
]);

interface IndexedEntry<T> {
  item: T;
  tokens: Set<string>;
  keywordSet: Set<string>;
  nameLower: string;
  haystack: string;
}

/**
 * Progressive Four-Layer Tool, Skill & Model Craft Registry.
 * Pre-indexes every entry at registration time for O(1) microsecond lookup across 100 concurrent agents.
 */
export class ProgressiveCapabilityRegistry {
  private readonly tools = new Map<string, IndexedEntry<ProgressiveToolEntry>>();
  private readonly craftCards = new Map<string, IndexedEntry<ModelCraftCapabilityCard>>();

  registerTool(entry: ProgressiveToolEntry): void {
    const keywordSet = new Set(entry.keywords.flatMap(k => tokenizeProgressiveQuery(k)));
    const haystack = `${entry.id} ${entry.name} ${entry.description} ${entry.keywords.join(' ')}`.toLowerCase();
    const tokens = new Set(tokenizeProgressiveQuery(haystack));
    this.tools.set(entry.id, { item: entry, tokens, keywordSet, nameLower: entry.name.toLowerCase(), haystack });
  }

  registerCraftCard(card: ModelCraftCapabilityCard): void {
    const keywordSet = new Set(card.keywords.flatMap(k => tokenizeProgressiveQuery(k)));
    const haystack = `${card.id} ${card.title} ${card.craftDomain} ${card.summary} ${card.whenToUse.join(' ')} ${card.keywords.join(' ')}`.toLowerCase();
    const tokens = new Set(tokenizeProgressiveQuery(haystack));
    this.craftCards.set(card.id, { item: card, tokens, keywordSet, nameLower: card.title.toLowerCase(), haystack });
  }

  getTool(id: string): ProgressiveToolEntry | undefined {
    return this.tools.get(id)?.item;
  }

  listTools(layer?: HarnessCapabilityLayer): ProgressiveToolEntry[] {
    const out: ProgressiveToolEntry[] = [];
    for (const entry of this.tools.values()) {
      if (!layer || entry.item.layer === layer) out.push(entry.item);
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }

  listCraftCards(): ModelCraftCapabilityCard[] {
    return [...this.craftCards.values()].map(c => c.item).sort((a, b) => a.id.localeCompare(b.id));
  }

  /**
   * Progressive ToolSearch (Anthropic Advanced Tool Use pattern):
   * Returns top-K relevant tools + ToolUseExamples + matching Model Craft Cards.
   */
  searchTools(
    query: string,
    options: {
      layer?: HarnessCapabilityLayer;
      limit?: number;
      preferComposite?: boolean;
      costTier?: 'free' | 'spend';
    } = {},
  ): {
    tools: ProgressiveSearchHit<ProgressiveToolEntry>[];
    craftCards: ProgressiveSearchHit<ModelCraftCapabilityCard>[];
  } {
    const qTokens = tokenizeProgressiveQuery(query);
    const limit = Math.max(1, Math.min(20, options.limit ?? 6));
    const preferComposite = options.preferComposite ?? true;

    const toolHits: ProgressiveSearchHit<ProgressiveToolEntry>[] = [];
    for (const indexed of this.tools.values()) {
      if (options.layer && indexed.item.layer !== options.layer) continue;
      if (options.costTier && indexed.item.costTier !== options.costTier) continue;
      const { score, matched } = scoreIndexedEntry(indexed, qTokens, query.toLowerCase());
      if (qTokens.length === 0 || score > 0) {
        const layerBonus = preferComposite && (indexed.item.layer === 'composite' || indexed.item.layer === 'skill') ? 1.5 : 0;
        const freeBonus = indexed.item.costTier === 'free' ? 0.4 : 0;
        toolHits.push({ item: indexed.item, score: Number((score + layerBonus + freeBonus).toFixed(2)), matchedTokens: matched });
      }
    }
    toolHits.sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));

    const craftHits = this.searchCraftCards(query, { limit: Math.min(4, limit) });
    // Dynamically surface user-registered Open Model Manifests (e.g. Seedream 5.5 overrides, MAGI-2)
    // in ToolSearch WITHOUT mutating the stable L0/L1 system prompt!
    const openModels = openModelRegistry.list();
    for (let i = 0; i < openModels.length; i++) {
      const m = openModels[i];
      const haystack = `${m.id} ${m.name} ${m.company || ''} ${m.modes.join(' ')} ${(m.aliases || []).join(' ')} ${m.description || ''} ${m.craftNotes || ''}`.toLowerCase();
      const tokens = new Set(tokenizeProgressiveQuery(haystack));
      const keywordSet = new Set(tokenizeProgressiveQuery(`${m.id} ${m.name} ${m.modes.join(' ')} ${(m.aliases || []).join(' ')}`));
      const { score, matched } = scoreIndexedEntry(
        { item: m, tokens, keywordSet, nameLower: m.name.toLowerCase(), haystack },
        qTokens,
        query.toLowerCase(),
      );
      if (qTokens.length === 0 || score > 0) {
        const dynamicEntry: ProgressiveToolEntry = {
          id: `model:${m.id}`,
          name: `iris_generate(${m.id})`,
          layer: 'app',
          description: `${m.name}（${m.capability} · 模式：${m.modes.join('/')} · 验证：${m.verificationStatus || 'unverified'}）${m.craftNotes ? ` — ${m.craftNotes}` : ''}`,
          keywords: [m.id, m.name, ...m.modes, ...(m.aliases || [])],
          costTier: 'spend',
          tier: 'exec',
          supportsBatchProgrammatic: false,
          examples: [{
            scenario: `调用开放模型 ${m.name}（${m.modes[0]}）`,
            input: { type: m.capability, modelId: m.id, submode: m.modes[0], prompt: '...' },
            expectedOutcomeSummary: `经统一生成链路调用 ${m.name} 并自动回流至 Agent 资产库`,
          }],
        };
        if (!options.layer || options.layer === 'app') {
          if (!options.costTier || options.costTier === 'spend') {
            toolHits.push({ item: dynamicEntry, score: Number((score + 1.2).toFixed(2)), matchedTokens: matched });
          }
        }
      }
    }
    toolHits.sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));
    return {
      tools: toolHits.slice(0, limit),
      craftCards: craftHits,
    };
  }

  searchCraftCards(query: string, options: { limit?: number } = {}): ProgressiveSearchHit<ModelCraftCapabilityCard>[] {
    const qTokens = tokenizeProgressiveQuery(query);
    const limit = Math.max(1, Math.min(10, options.limit ?? 4));
    const hits: ProgressiveSearchHit<ModelCraftCapabilityCard>[] = [];
    for (const indexed of this.craftCards.values()) {
      const { score, matched } = scoreIndexedEntry(indexed, qTokens, query.toLowerCase());
      if (qTokens.length === 0 || score > 0) {
        hits.push({ item: indexed.item, score: Number(score.toFixed(2)), matchedTokens: matched });
      }
    }
    hits.sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));
    return hits.slice(0, limit);
  }

  /**
   * Progressive SkillSearch:
   * Searches BOTH live bundled/project/local `AgentSkillCatalog` entries AND four-layer craft skill descriptors,
   * returning compact matches with exact `iris_skill_read` call hints so full SKILL.md is only loaded on demand.
   */
  searchSkills(
    query: string,
    skillCatalog?: AgentSkillCatalog | null,
    options: { limit?: number } = {},
  ): ProgressiveSkillSearchHit[] {
    const qTokens = tokenizeProgressiveQuery(query);
    const limit = Math.max(1, Math.min(15, options.limit ?? 6));
    const qLower = String(query || '').toLowerCase().trim();
    const seenIds = new Set<string>();
    const results: ProgressiveSkillSearchHit[] = [];

    const catalogEntries: AgentSkillEntry[] = skillCatalog ? skillCatalog.list() : [];
    for (let i = 0; i < catalogEntries.length; i++) {
      const entry = catalogEntries[i];
      if (seenIds.has(entry.id)) continue;
      seenIds.add(entry.id);
      const haystack = `${entry.id} ${entry.name} ${entry.aliases.join(' ')} ${entry.description}`.toLowerCase();
      const tokens = new Set(tokenizeProgressiveQuery(haystack));
      const { score, matched } = scoreIndexedEntry(
        { item: entry, tokens, keywordSet: new Set(tokenizeProgressiveQuery(`${entry.id} ${entry.name}`)), nameLower: entry.name.toLowerCase(), haystack },
        qTokens,
        qLower,
      );
      if (qTokens.length === 0 || score > 0) {
        results.push({
          id: entry.id,
          name: entry.name,
          description: entry.description,
          source: entry.source,
          score: Number((score + 1.0).toFixed(2)),
          matchedTokens: matched,
          recommendedReadCall: { tool: 'iris_skill_read', args: { id: entry.id } },
        });
      }
    }

    for (const indexed of this.tools.values()) {
      if (indexed.item.layer !== 'skill') continue;
      if (seenIds.has(indexed.item.name)) continue;
      seenIds.add(indexed.item.name);
      const { score, matched } = scoreIndexedEntry(indexed, qTokens, qLower);
      if (qTokens.length === 0 || score > 0) {
        results.push({
          id: indexed.item.name,
          name: indexed.item.name,
          description: indexed.item.description,
          source: 'craft-registry',
          score: Number(score.toFixed(2)),
          matchedTokens: matched,
          packageLayout: indexed.item.skillPackageLayout,
          recommendedReadCall: { tool: 'iris_skill_read', args: { id: indexed.item.name } },
        });
      }
    }

    results.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    return results.slice(0, limit);
  }
}

function scoreIndexedEntry<T>(
  indexed: IndexedEntry<T>,
  qTokens: readonly string[],
  qLower: string,
): { score: number; matched: string[] } {
  if (qTokens.length === 0) return { score: 1, matched: [] };
  let score = 0;
  const matched: string[] = [];
  if (qLower && indexed.nameLower.includes(qLower)) {
    score += 6;
  }
  for (let i = 0; i < qTokens.length; i++) {
    const tok = qTokens[i];
    if (indexed.keywordSet.has(tok)) {
      score += 5;
      matched.push(tok);
    } else if (indexed.tokens.has(tok)) {
      score += 3;
      matched.push(tok);
    } else if (indexed.haystack.includes(tok)) {
      score += 1.5;
      matched.push(tok);
    }
  }
  return { score, matched };
}

/**
 * Tracks progressively discovered tools & skills per session WITHOUT mutating the stable L0/L1 prompt prefix.
 */
export class ProgressiveSessionActivator {
  private readonly activatedToolIds = new Set<string>();
  private readonly activatedSkillIds = new Set<string>();
  private searchCalls = 0;

  recordToolActivation(ids: readonly string[]): void {
    this.searchCalls++;
    for (let i = 0; i < ids.length; i++) {
      if (ids[i]) this.activatedToolIds.add(ids[i]);
    }
  }

  recordSkillActivation(ids: readonly string[]): void {
    this.searchCalls++;
    for (let i = 0; i < ids.length; i++) {
      if (ids[i]) this.activatedSkillIds.add(ids[i]);
    }
  }

  getSnapshot(): { activatedToolIds: string[]; activatedSkillIds: string[]; searchCalls: number } {
    return {
      activatedToolIds: [...this.activatedToolIds].sort(),
      activatedSkillIds: [...this.activatedSkillIds].sort(),
      searchCalls: this.searchCalls,
    };
  }
}

export function createDefaultProgressiveRegistry(): ProgressiveCapabilityRegistry {
  const registry = new ProgressiveCapabilityRegistry();
  for (let i = 0; i < DEFAULT_MODEL_CRAFT_CARDS.length; i++) {
    registry.registerCraftCard(DEFAULT_MODEL_CRAFT_CARDS[i]);
  }

  const defaults: ProgressiveToolEntry[] = [
    {
      id: 'atomic:video.extract_frame',
      name: 'iris_video_tool',
      layer: 'atomic',
      description: '提取单个视频的首帧、尾帧或任意秒数的当前帧，或执行剪辑/音视频分离/拼接（$0 本地）',
      keywords: ['video', 'frame', '首帧', '尾帧', '当前帧', 'extract', 'clip', 'concat', '视频', '抽帧'],
      costTier: 'free',
      tier: 'write',
      supportsBatchProgrammatic: true,
      examples: [
        {
          scenario: '截取视频 4.2s 处的稳定当前帧作为下一镜首帧参考',
          input: { nodeId: 'vid_1', tool: 'video.extract-frame@1', args: { position: 'current', currentTimeSec: 4.2 } },
          expectedOutcomeSummary: '在画布下方落盘持久 PNG 节点并自动连线（$0）',
        },
      ],
    },
    {
      id: 'atomic:generate.image_video',
      name: 'iris_generate',
      layer: 'atomic',
      description: '统一生成入口：创建/复用生成节点、写入提示词与 @参考连线（文生图/图生图/首尾帧/全能参考），run=true 时走付费审批闸门',
      keywords: ['generate', 'image', 'video', 't2i', 'i2i', 'i2v', 'first_frame', 'last_frame', 'omni', '生成', '生图', '生视频'],
      costTier: 'spend',
      tier: 'exec',
      supportsBatchProgrammatic: false,
      examples: [
        {
          scenario: '以锚点 A01 作为角色参考建立 16:9 镜头节点（先建不跑，批量审批）',
          input: { type: 'image', prompt: '电影感暖光咖啡馆内的 @A01', references: [{ nodeId: 'A01', role: 'character', purpose: 'subject' }], run: false },
          expectedOutcomeSummary: '创建已连线的生成节点，不扣费，等待统一确认后运行',
        },
      ],
    },
    {
      id: 'composite:ts_sandbox_batch_qa',
      name: 'iris_ts_sandbox',
      layer: 'composite',
      description: '高速安全 TypeScript 沙箱（TypedArray 零拷贝池）：在 1 轮调用内完成百项批处理编排、RGBA 亮度/黑屏/零漂移像素验收、故事板/SRT/CSV 批量变换与交付前强制 Self-QA 门禁（$0，无 eval/shell）',
      keywords: ['sandbox', 'batch', 'ptc', 'qa', 'pixel', 'luma', 'black-frame', 'srt', 'csv', '沙箱', '批量', '质检', '黑屏', '程序化', '100'],
      costTier: 'free',
      tier: 'read',
      supportsBatchProgrammatic: true,
      examples: [
        {
          scenario: '在 1 次工具调用内批量审计 100 段素材并输出异常切片 + 交付前 Self-QA 报告',
          input: { pipeline: 'pre_delivery_qa_gate', items: [{ id: 'clip_01', width: 1920, height: 1080, bitDepth: 10, chromaSubsampling: '4:2:2', blackFrameRatio: 0.02 }] },
          expectedOutcomeSummary: '1 轮返回聚合质检结果与强制返工建议，省去 99 轮 LLM 往返',
        },
      ],
    },
    {
      id: 'composite:delegate_subagent_parallel',
      name: 'iris_delegate_subagent',
      layer: 'composite',
      description: '总台多子 Agent 并发派发器：复用 MultiAgentScheduler + 不相交自动 Rebase + 共享预算闸门，将多镜头/多模块任务拆给 2–N 个子 Agent 并行执行并返回单行折叠回执',
      keywords: ['delegate', 'subagent', 'parallel', 'coordinator', 'multi-agent', '并发', '子agent', '总台', '拆分', '并行'],
      costTier: 'free',
      tier: 'write',
      supportsBatchProgrammatic: true,
      examples: [
        {
          scenario: '把 4 个独立镜头的素材审查与提示词草拟并发派发给 4 个子 Agent',
          input: { tasks: [{ role: 'shot-1', intent: '核对镜头 1 参考与光线一致性', maxTier: 'read' }, { role: 'shot-2', intent: '核对镜头 2 首尾帧连贯性', maxTier: 'read' }] },
          expectedOutcomeSummary: '并发执行并汇总为每条 1 行的折叠回执与共享预算账本',
        },
      ],
    },
    {
      id: 'composite:zero_drift_subject_cutout_qa',
      name: 'iris_local_cutout_composite',
      layer: 'composite',
      description: '复合工具：棚拍人像抠图 + 去溢色 + 方向性窗光合成 + 黑白红三底边缘质检条一步完成（$0）',
      keywords: ['cutout', 'matting', 'composite', 'edgecheck', '抠图', '人物替换', '三底质检', '去溢色'],
      costTier: 'free',
      tier: 'write',
      supportsBatchProgrammatic: true,
      examples: [
        {
          scenario: '将棚拍人像合成到新场景并自动附带黑白红三底边缘质检图',
          input: { mode: 'composite', subjectNodeId: 'fg_1', backgroundNodeId: 'bg_1' },
          expectedOutcomeSummary: '产出透明前景、合成成品与三底边缘质检节点，零人脸漂移',
        },
      ],
    },
    {
      id: 'composite:localized_zero_drift_repair',
      name: 'iris_localized_repair_qa',
      layer: 'composite',
      description: '复合工具：局部零漂移修复（$0）与蒙版外 0 像素改写锁死回贴 + 红色差异热力图验收',
      keywords: ['repair', 'inpaint', 'mask', 'zero-drift', 'heatmap', '局部修复', '零漂移', '热力图', '原地保真'],
      costTier: 'free',
      tier: 'write',
      supportsBatchProgrammatic: true,
      examples: [
        {
          scenario: '仅修复领带瑕疵并验证蒙版外 0 像素改动',
          input: { action: 'local_repair', sourceNodeId: 'img_1', region: { x: 0.42, y: 0.55, w: 0.16, h: 0.22 } },
          expectedOutcomeSummary: '产出修复图 + 红色差异热力图，outsideChangedPixels === 0',
        },
      ],
    },
    {
      id: 'composite:media_compat_and_adapter',
      name: 'iris_media_compatibility',
      layer: 'composite',
      description: '10-bit 4:2:2 / ProRes 兼容转码规划、超大 RAW/JPEG 压缩方案、以及脚本化 BYOK 模型适配器（iris.adapter/1）免扣费干跑校验与列表',
      keywords: ['media', 'compat', '10bit', '422', 'raw', 'adapter', 'byok', '转码', '兼容', '适配器', '中转站'],
      costTier: 'free',
      tier: 'read',
      supportsBatchProgrammatic: true,
      examples: [
        {
          scenario: '诊断 Sony 10-bit 4:2:2 视频并输出安全 FFmpeg 8-bit 4:2:0 转码参数',
          input: { action: 'audit_video', video: { filename: 'A001.MP4', bitDepth: 10, chromaSubsampling: '4:2:2', width: 3840, height: 2160 } },
          expectedOutcomeSummary: '返回 yuv420p H.264 兼容转码命令参数与原因说明',
        },
      ],
    },
    {
      id: 'composite:studio_host_and_jianying_bridge',
      name: 'iris_studio_host_context',
      layer: 'composite',
      description: '专业创作宿主双向桥接：查看 DaVinci Resolve / After Effects / Premiere / Photoshop 在线状态与剪映只读草稿，分析镜头曝光一致性，并将达标成品安全入队 Media Pool',
      keywords: ['resolve', 'davinci', 'ae', 'after-effects', 'premiere', 'photoshop', 'jianying', 'capcut', '达芬奇', '剪映', '宿主', '时间线', '草稿'],
      costTier: 'free',
      tier: 'read',
      supportsBatchProgrammatic: false,
      examples: [
        {
          scenario: '查看当前在线的专业后期宿主与剪映草稿清单',
          input: { action: 'inspect' },
          expectedOutcomeSummary: '返回在线宿主列表、工程时间线与安全候选回传队列',
        },
      ],
    },
    {
      id: 'skill:creative-media-prep',
      name: 'creative-media-prep',
      layer: 'skill',
      description: '确定性本地素材前期准备、三底边缘质检、零漂移修补与杂乱文件夹分诊 SOP',
      keywords: ['prep', 'cutout', 'triage', 'shot', 'breakdown', '质检', '抠图', '拆镜', '分诊'],
      costTier: 'free',
      tier: 'read',
      supportsBatchProgrammatic: true,
      examples: [
        {
          scenario: '按标准工艺先做本地零费用拆镜、抠图质检和坏文件隔离',
          input: { id: 'creative-media-prep' },
          expectedOutcomeSummary: '经 iris_skill_read 加载完整 SOP 后按确定性工具执行',
        },
      ],
      skillPackageLayout: {
        hasSkillMd: true,
        references: ['references/local-qa-checklist.md'],
        scripts: ['tsSandboxEngine:rgba_luma_qa', 'tsSandboxEngine:rgba_diff_audit'],
        assets: [],
        evals: ['eval/creative-benchmark.mjs'],
      },
    },
    {
      id: 'skill:character-replacement',
      name: 'character-replacement',
      layer: 'skill',
      description: '垂直人物替换 Skill：整合前期素材准备、蒙版零漂移合成、光线匹配与独立评测标准',
      keywords: ['character', 'replacement', '人物替换', 'mask', 'lighting', 'skill', 'eval'],
      costTier: 'free',
      tier: 'read',
      supportsBatchProgrammatic: true,
      examples: [
        {
          scenario: '执行人物替换并通过蒙版外 0 像素漂移 + 三底边缘校验',
          input: { id: 'character-replacement' },
          expectedOutcomeSummary: '产出人物替换图 + 像素差异热力图 + 自检通过报告',
        },
      ],
      skillPackageLayout: {
        hasSkillMd: true,
        references: ['references/preparation.md', 'references/compositing.md'],
        scripts: ['tsSandboxEngine:rgba_diff_audit', 'tsSandboxEngine:pre_delivery_qa_gate'],
        assets: ['assets/three-backdrop-template.json'],
        evals: ['evals/zero-drift-regression.json'],
      },
    },
    {
      id: 'app:code-motion-sandbox',
      name: 'iris_code_project',
      layer: 'app',
      description: '沙箱可编辑 HTML/JS 动效工程应用（严格 sandbox="allow-scripts"、window.seekToFrame 逐帧协议与 v1/v2/v3 无损 Diff 回滚）',
      keywords: ['code', 'motion', 'html', 'sandbox', '代码动画', '回滚', '逐帧', '动效'],
      costTier: 'free',
      tier: 'write',
      supportsBatchProgrammatic: false,
      examples: [
        {
          scenario: '创建 10s 1080p 暖米白产品动效工程并提交 v2 修订',
          input: { action: 'create', title: '开场标题动效', durationSec: 10 },
          expectedOutcomeSummary: '落盘 plugin:code-project 节点并暴露 seekToFrame 契约',
        },
      ],
    },
  ];

  for (let i = 0; i < defaults.length; i++) {
    registry.registerTool(defaults[i]);
  }
  return registry;
}

export const globalProgressiveRegistry = createDefaultProgressiveRegistry();
