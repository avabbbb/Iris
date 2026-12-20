import { ArrowRight, BookOpen, Box, Check, ChevronDown, Clapperboard, Hand, Image as ImageIcon, LayoutGrid, RotateCw, ScanSearch, ShieldAlert, Sparkles, Upload, Video, WandSparkles, X } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import type { ApprovalMode } from '../../services/agentToolPolicy';
import { getProductModels, type ProductModelDefinition } from '../../services/productModelCatalog';
import { AGENT_CREATION_MODES, type AgentCreationMode } from '../../services/canvasSkillRecipe';
import { NaiwaAgent } from '../brand/NaiwaAgent';
import { NaiwaTeam, type NaiwaTeamMember } from '../brand/NaiwaTeam';
import '../../styles/agentPanelLibtv.css';
import '../../styles/agentPermissionMode.css';

type Lang = 'en' | 'zho';
const ui = (language: Lang, zho: string, en: string) => (language === 'zho' ? zho : en);

export type AgentQuickAction = 'perceive' | 'preset' | 'adapt' | 'optimize';

export interface AgentModelSelection {
  id: string;
  capability: 'image' | 'video';
  name: string;
}

export const STORY_TEXT_LIMIT = 8000;

export function creationModeLabel(mode: AgentCreationMode, language: Lang): string {
  const labels: Record<AgentCreationMode, [string, string]> = {
    all: ['全能创作', 'All-round'],
    image: ['图片创作', 'Image'],
    video: ['视频创作', 'Video'],
    storyboard: ['剧本分镜', 'Storyboard'],
  };
  const [zho, en] = labels[mode];
  return ui(language, zho, en);
}

const MODE_ICON: Record<AgentCreationMode, typeof Sparkles> = { all: Sparkles, image: ImageIcon, video: Video, storyboard: Clapperboard };

/**
 * 空会话：居中标志 + 标题，底部四个快捷入口（LibTV 式）。
 * 多 Agent 时（画布上有活动中的 Agent 会话卡，team 非空）标志换成团队图（NaiwaTeam，照 TapNow Super Agent 空状态）：
 * 戴王冠的领队奶蛙 → 任务条 → 正在干活 / 等你的家人，状态全部来自真实会话；否则是一只安静的奶蛙。
 */
export function AgentEmptyState({ language, onAction, onStoryText, team, onSetup }: {
  language: Lang;
  /** 还没接 AI 服务时：说明下一步写在副标题里（一行字，点了去设置），起手式照样能点、只把提示词填进输入框。 */
  onSetup?: () => void;
  onAction: (action: Exclude<AgentQuickAction, 'adapt'>) => void;
  onStoryText: (text: string) => void;
  team?: { leader: NaiwaTeamMember; members: NaiwaTeamMember[] };
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const rows: Array<{ id: AgentQuickAction; icon: typeof Sparkles; label: string }> = [
    { id: 'perceive', icon: ScanSearch, label: ui(language, '感知画布开始创作', 'Read the canvas and start') },
    { id: 'preset', icon: BookOpen, label: ui(language, '从爆款预设开始剧本原创', 'Write a script from a hit preset') },
    { id: 'adapt', icon: Upload, label: ui(language, '上传故事来改编', 'Upload a story to adapt') },
    { id: 'optimize', icon: WandSparkles, label: ui(language, '批量优化提示词', 'Optimize prompts in bulk') },
  ];
  return (
    <section className="agent-empty" data-testid="agent-empty-state" aria-label={ui(language, '开始创作', 'Get started')}>
      <div className="agent-empty__hero">
        {/* 奶蛙是唯一的 Agent 形象（DESIGN §16.5 / §17）：空会话里它安静地站着，不用渐变光球；多 Agent 时是团队图。 */}
        {team && team.members.length > 0
          ? <div className="agent-empty__team" data-testid="agent-empty-team"><NaiwaTeam leader={team.leader} members={team.members} language={language} task={ui(language, `画布上 ${team.members.length} 位家人在帮忙`, `${team.members.length} helper${team.members.length === 1 ? '' : 's'} on the canvas`)} /></div>
          : <NaiwaAgent state="idle" size="guide" className="agent-empty__naiwa" language={language} />}
        <h2>{ui(language, '今天想做点什么？', 'What shall we make today?')}</h2>
        {onSetup
          ? <button type="button" className="agent-empty__sub agent-empty__setup" data-testid="agent-empty-setup" onClick={onSetup}>{ui(language, '先接一个 AI 服务：点这里加 API Key，之后就能生成。', 'Connect an AI service first: click here to add an API key.')}</button>
          : <p className="agent-empty__sub">{ui(language, '描述画面、贴一张图，或让 Iris 先读一读画布。', 'Describe a shot, drop an image, or let Iris read the canvas first.')}</p>}
      </div>
      <div className="agent-empty__actions">
        {rows.map(row => {
          const Icon = row.icon;
          return (
            <button key={row.id} type="button" className="agent-empty__row" onClick={() => (row.id === 'adapt' ? fileInput.current?.click() : onAction(row.id))}>
              <Icon size={15} />
              <span>{row.label}</span>
              <ArrowRight size={14} />
            </button>
          );
        })}
      </div>
      <input
        ref={fileInput}
        type="file"
        accept=".txt,.md,text/plain,text/markdown"
        hidden
        data-testid="agent-story-input"
        onChange={async event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          onStoryText((await file.text()).slice(0, STORY_TEXT_LIMIT));
        }}
      />
    </section>
  );
}

/**
 * 「+」菜单里的创作模式分区（不再占输入框底栏）：menuitemradio，选中打勾；选完关闭菜单。
 * 非默认（全能创作以外）时底栏只显示一个可移除的小标签，见 CreationModeTag。
 */
export function CreationModeMenuSection({ value, onChange, language }: {
  value: AgentCreationMode;
  onChange: (mode: AgentCreationMode) => void;
  language: Lang;
}) {
  const title = ui(language, '创作模式', 'Creation mode');
  return (
    <div className="agent-attachment-menu__section" role="group" aria-label={title}>
      <p className="agent-attachment-menu__label" aria-hidden="true">{title}</p>
      {AGENT_CREATION_MODES.map(mode => {
        const ItemIcon = MODE_ICON[mode];
        return (
          <button key={mode} type="button" role="menuitemradio" aria-checked={mode === value} onClick={() => onChange(mode)}>
            <ItemIcon size={15} aria-hidden="true" /><span><strong>{creationModeLabel(mode, language)}</strong></span>{mode === value && <Check size={14} aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

/** 底栏里的创作模式小标签：只在非默认模式时出现，✕ 恢复全能创作。 */
export function CreationModeTag({ value, onReset, language }: { value: AgentCreationMode; onReset: () => void; language: Lang }) {
  if (value === 'all') return null;
  const Icon = MODE_ICON[value];
  const label = creationModeLabel(value, language);
  return (
    <span className="agent-mode-tag" data-testid="agent-creation-mode-tag" data-tip={`${ui(language, '创作模式', 'Creation mode')}：${label}`}>
      <Icon size={12} aria-hidden="true" /><span>{label}</span>
      <button type="button" aria-label={ui(language, '恢复全能创作', 'Reset mode')} onClick={onReset}><X size={11} aria-hidden="true" /></button>
    </span>
  );
}

function modelHint(model: ProductModelDefinition): string {
  const extra = model as unknown as { description?: string; company?: string };
  return extra.description || extra.company || model.shortName || '';
}

export function ModelPickerControl({ value, onChange, open, onOpenChange, language }: {
  value: AgentModelSelection | null;
  onChange: (model: AgentModelSelection | null) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  language: Lang;
}) {
  const [tab, setTab] = useState<'image' | 'video'>(value?.capability ?? 'image');
  const models = getProductModels(tab);
  const label = ui(language, '选择模型', 'Choose model');
  return (
    <div className="agent-mode-control">
      <button type="button" className={`agent-icon-btn${value ? ' is-active' : ''}`} aria-label={label} data-tip={value ? value.name : label} aria-expanded={open} onClick={() => onOpenChange(!open)}>
        <Box size={15} />
      </button>
      {open && (
        <div className="agent-mode-menu agent-model-menu" role="dialog" aria-label={label}>
          <div className="agent-model-menu__head">
            <strong>{label}</strong>
            <div className="agent-segmented" role="tablist">
              {(['image', 'video'] as const).map(item => (
                <button key={item} type="button" role="tab" aria-selected={tab === item} onClick={() => setTab(item)}>
                  {item === 'image' ? ui(language, '图片', 'Image') : ui(language, '视频', 'Video')}
                </button>
              ))}
            </div>
          </div>
          <div className="agent-model-menu__list">
            {models.length === 0 && <p className="agent-model-menu__empty">{ui(language, '暂无可用模型', 'No models')}</p>}
            {models.map(model => {
              const selected = value?.id === model.id;
              return (
                <button key={model.id} type="button" role="menuitemradio" aria-checked={selected} onClick={() => { onChange(selected ? null : { id: model.id, capability: tab, name: model.name }); onOpenChange(false); }}>
                  {tab === 'image' ? <ImageIcon size={15} /> : <Video size={15} />}
                  <span><strong>{model.name}</strong><small>{modelHint(model)}</small></span>
                  {selected && <Check size={14} />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * 按对话的权限模式（2026-12-20，Raycast taste 审批余项；结构参照 Codex 的 Ask / Auto / Full Access）：
 * 询问 = always-ask，自动 = write，完全访问 = yolo（services/agentToolPolicy.ts 的 ApprovalMode，不是新的审批系统）。
 * 输入框底栏一枚带字的小按钮，一眼看到当前模式；非「询问」变暖色，「完全访问」更醒目。
 * 完全访问也不放行：删除、未被付费授权覆盖的付费生成、本机写文件 / 执行命令 / 委派。
 */
export const PERMISSION_MODES: ReadonlyArray<{ mode: ApprovalMode; zho: string; en: string; hintZho: string; hintEn: string; icon: typeof Hand }> = [
  { mode: 'always-ask', zho: '询问', en: 'Ask', hintZho: '读取直接做；每次改画布或执行前都先问你', hintEn: 'Reads run; every edit or action asks first', icon: Hand },
  { mode: 'write', zho: '自动', en: 'Auto', hintZho: '读取和可逆修改直接做；高风险操作仍然问', hintEn: 'Reads and reversible edits run; high-risk actions still ask', icon: RotateCw },
  { mode: 'yolo', zho: '完全访问', en: 'Full Access', hintZho: '不再逐次问；付费、删除、本机写入 / 执行仍要你确认', hintEn: 'Stops asking; paid runs, deletes and local writes / commands still ask', icon: ShieldAlert },
];

export function permissionModeLabel(mode: ApprovalMode, language: Lang): string {
  const item = PERMISSION_MODES.find(entry => entry.mode === mode) ?? PERMISSION_MODES[0];
  return ui(language, item.zho, item.en);
}

/** calm = 询问；warm = 自动；hot = 完全访问。 */
export function permissionModeTone(mode: ApprovalMode): 'calm' | 'warm' | 'hot' {
  return mode === 'yolo' ? 'hot' : mode === 'write' ? 'warm' : 'calm';
}

export function PermissionModePicker({ mode, open, onOpenChange, onSelect, language, ariaName, children }: {
  mode: ApprovalMode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (mode: ApprovalMode) => void;
  language: Lang;
  /** 读屏名前缀（「审批模式」），读作「审批模式：询问」。 */
  ariaName?: string;
  /** 菜单底部的附加内容（按工具策略等）。 */
  children?: ReactNode;
}) {
  const current = PERMISSION_MODES.find(entry => entry.mode === mode) ?? PERMISSION_MODES[0];
  const Icon = current.icon;
  const name = ariaName || ui(language, '权限模式', 'Permission mode');
  const label = ui(language, current.zho, current.en);
  return (
    <div className="agent-mode-control agent-approval-control agent-permission" data-testid="agent-permission-mode" data-tone={permissionModeTone(mode)}>
      <button type="button" className="agent-permission__trigger" aria-label={`${name}：${label}`}
        data-tip={`${label} · ${ui(language, current.hintZho, current.hintEn)} · ${ui(language, '只管这段对话', 'This conversation only')}`}
        aria-expanded={open} aria-haspopup="menu" onClick={() => onOpenChange(!open)}>
        <Icon size={13} aria-hidden="true" />
        <span className="agent-permission__label">{label}</span>
        <ChevronDown size={11} aria-hidden="true" className="agent-permission__chev" />
      </button>
      {open && (
        <div className="agent-mode-menu agent-permission__menu" role="menu" aria-label={name}>
          <p className="agent-permission__scope">{ui(language, '这段对话的权限 · 换对话各管各的', 'Permission for this conversation')}</p>
          {PERMISSION_MODES.map(item => {
            const ItemIcon = item.icon;
            return (
              <button key={item.mode} type="button" role="menuitem" aria-pressed={mode === item.mode} data-mode={item.mode}
                onClick={() => { if (mode !== item.mode) onSelect(item.mode); onOpenChange(false); }}>
                <ItemIcon size={16} aria-hidden="true" />
                <span><strong>{ui(language, item.zho, item.en)}</strong><small>{ui(language, item.hintZho, item.hintEn)}</small></span>
                {mode === item.mode && <Check size={14} aria-hidden="true" />}
              </button>
            );
          })}
          {children}
        </div>
      )}
    </div>
  );
}

export { LayoutGrid };
