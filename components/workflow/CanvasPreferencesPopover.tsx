// TapNow 风格「我的偏好 + 奶蛙轻精灵设置」浮卡（对标 tapnow-14-preferences.png + tapnow-33-agent-settings.png）
// 严守反熵增与单一权威：
// - 已移除重复的右上「搜索节点」弹窗（节点增删改查已统一收归左侧已有 WorkflowSidebar 图层系统）；
// - 当右侧 MagicOS Agent Chatbox 展开时，偏好入口在右侧聊框顶栏触发（不再在画布右上角多挂重复按钮）；
// - 生成方式（手动 / 智能 / 自动）直连 services/agentToolPolicy.ts（spend / delete 硬闸始终生效）；
// - 个人规范 / 项目说明直连 stores/useAgentMemoryStore.ts；
// - 奶蛙形象 / 皮肤 / 3 档 Web Audio 柔音直连 stores/useNaiwaSpriteStore.ts，且浮卡左侧自动挂载奶蛙探头陪伴！

import { Check, Plus, SlidersHorizontal, Sparkles, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  readApprovalMode,
  writeApprovalMode,
  type ApprovalMode,
} from '../../services/agentToolPolicy';
import { PERSONAL_MEMORY_SCOPE, resolveMemoryAuthor } from '../../services/agentProjectMemory';
import { playNaiwaChime } from '../../services/naiwaSpriteAudio';
import { useAgentMemoryStore } from '../../stores/useAgentMemoryStore';
import { useNaiwaSpriteStore, type NaiwaSpriteSoundPreset } from '../../stores/useNaiwaSpriteStore';
import { NaiwaSprite } from '../brand/NaiwaSprite';
import { NaiwaAgent } from '../brand/NaiwaAgent';

const PROJECT_BRIEF_TAG = 'project-brief';
const APPROVAL_MODES_UI: ReadonlyArray<{ mode: ApprovalMode; zho: string; en: string }> = [
  { mode: 'always-ask', zho: '手动', en: 'Manual' },
  { mode: 'write', zho: '智能', en: 'Smart' },
  { mode: 'yolo', zho: '自动', en: 'Auto' },
];
const SOUND_PRESETS: ReadonlyArray<{ preset: NaiwaSpriteSoundPreset; zho: string; en: string; bars: readonly number[] }> = [
  { preset: 1, zho: '柔和软糖', en: 'Soft Clay', bars: [0.32, 0.58, 0.92, 0.66, 0.44, 0.72, 0.38] },
  { preset: 2, zho: '清脆游戏', en: 'Crisp Game', bars: [0.45, 0.88, 0.42, 0.96, 0.55, 0.82, 0.35] },
  { preset: 3, zho: '轻铃提示', en: 'Airy Chime', bars: [0.28, 0.46, 0.78, 1.0, 0.74, 0.48, 0.25] },
];

/** TapNow 偏好浮卡同款：小型 <canvas> 音色波形实时可视化条 */
function SoundWaveformCanvas({
  bars,
  active,
  playing,
}: {
  bars: readonly number[];
  active: boolean;
  playing: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let raf = 0;
    const draw = (t: number) => {
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);
        const gap = 3;
        const barW = Math.max(2, Math.floor((w - gap * (bars.length - 1)) / bars.length));
        const startX = Math.floor((w - (barW * bars.length + gap * (bars.length - 1))) / 2);
        bars.forEach((amp, idx) => {
          const wave = playing ? 0.62 + 0.38 * Math.abs(Math.sin(t * 0.014 + idx * 0.9)) : 1;
          const bh = Math.max(3, Math.round(amp * wave * (h - 2)));
          const x = startX + idx * (barW + gap);
          const y = Math.round((h - bh) / 2);
          ctx.fillStyle = playing ? '#f6d57a' : active ? '#3dd6a7' : 'rgba(203, 213, 225, 0.45)';
          ctx.fillRect(x, y, barW, bh);
        });
      } catch {
        // jsdom without canvas 2D implementation gracefully skips drawing.
      }
      if (playing) raf = requestAnimationFrame(draw);
    };
    draw(0);
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  }, [active, bars, playing]);

  return <canvas ref={canvasRef} className="tn-wave-canvas" width={48} height={14} aria-hidden="true" />;
}

export const OPEN_CANVAS_PREFS_EVENT = 'iris:open-canvas-preferences';
export const OPEN_CANVAS_ANNOTATE_EVENT = 'iris:toggle-canvas-annotate';

export function requestCanvasPreferencesPopover() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_CANVAS_PREFS_EVENT));
  }
}

export function requestCanvasAnnotateMode() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_CANVAS_ANNOTATE_EVENT));
  }
}

export interface CanvasPreferencesPopoverProps {
  projectId: string;
  projectTitle: string;
  /** 当右侧 MagicOS Agent Chatbox 展开时隐藏画布右上独立按钮（避免与聊框顶栏重复）。 */
  hideTrigger?: boolean;
  language?: 'en' | 'zho';
}

export function CanvasPreferencesPopover({
  projectId,
  projectTitle,
  hideTrigger = false,
  language = 'zho',
}: CanvasPreferencesPopoverProps) {
  const en = language === 'en';
  const [open, setOpen] = useState(false);
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>(() => readApprovalMode());
  const [newRule, setNewRule] = useState('');
  const [briefDraft, setBriefDraft] = useState('');
  const [briefSavedNotice, setBriefSavedNotice] = useState(false);
  const [playingPreset, setPlayingPreset] = useState<NaiwaSpriteSoundPreset | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const spriteEnabled = useNaiwaSpriteStore(s => s.enabled);
  const spriteSkin = useNaiwaSpriteStore(s => s.skin);
  const soundEnabled = useNaiwaSpriteStore(s => s.soundEnabled);
  const soundPreset = useNaiwaSpriteStore(s => s.soundPreset);
  const setSpriteEnabled = useNaiwaSpriteStore(s => s.setEnabled);
  const setSpriteSkin = useNaiwaSpriteStore(s => s.setSkin);
  const setSoundEnabled = useNaiwaSpriteStore(s => s.setSoundEnabled);
  const setSoundPreset = useNaiwaSpriteStore(s => s.setSoundPreset);

  const byProject = useAgentMemoryStore(state => state.byProject);
  const loadMemories = useAgentMemoryStore(state => state.load);
  const loadPersonal = useAgentMemoryStore(state => state.loadPersonal);
  const addPersonal = useAgentMemoryStore(state => state.addPersonal);
  const addMemory = useAgentMemoryStore(state => state.add);
  const confirmMemory = useAgentMemoryStore(state => state.confirm);
  const removeMemory = useAgentMemoryStore(state => state.remove);

  const personalEntries = byProject[PERSONAL_MEMORY_SCOPE] || [];
  const projectEntries = byProject[projectId] || [];
  const currentBriefEntry = useMemo(
    () => projectEntries.find(entry => entry.tags?.includes(PROJECT_BRIEF_TAG)),
    [projectEntries],
  );
  const pendingCount = useMemo(
    () => [...personalEntries, ...projectEntries].filter(e => e.status === 'pending').length,
    [personalEntries, projectEntries],
  );

  useEffect(() => {
    const onToggle = () => setOpen(prev => !prev);
    window.addEventListener(OPEN_CANVAS_PREFS_EVENT, onToggle);
    return () => window.removeEventListener(OPEN_CANVAS_PREFS_EVENT, onToggle);
  }, []);

  useEffect(() => {
    if (!open) return;
    setApprovalMode(readApprovalMode());
    void loadPersonal();
    void loadMemories(projectId);
  }, [open, projectId, loadMemories, loadPersonal]);

  useEffect(() => {
    setBriefDraft(currentBriefEntry?.text || '');
  }, [currentBriefEntry?.id, currentBriefEntry?.text, projectId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-prefs-trigger]')) return;
      if (rootRef.current && !rootRef.current.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  const handleModeSelect = (nextMode: ApprovalMode) => {
    setApprovalMode(nextMode);
    writeApprovalMode(nextMode);
  };

  const handleAddRule = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = newRule.trim();
    if (!trimmed) return;
    const res = await addPersonal({ text: trimmed, author: 'user', status: 'active' }, { caller: 'user' });
    if (res.ok) setNewRule('');
  };

  const handleSaveBrief = async () => {
    const trimmed = briefDraft.trim();
    if (currentBriefEntry && currentBriefEntry.text === trimmed) return;
    if (currentBriefEntry) {
      await removeMemory(projectId, currentBriefEntry.id, { caller: 'user' });
    }
    if (trimmed) {
      await addMemory(projectId, { text: trimmed, tags: [PROJECT_BRIEF_TAG], author: 'user', status: 'active' }, { caller: 'user' });
    }
    setBriefSavedNotice(true);
    window.setTimeout(() => setBriefSavedNotice(false), 1600);
  };

  const visiblePrefs = useMemo(
    () => [
      ...personalEntries.map(entry => ({ scopeId: PERSONAL_MEMORY_SCOPE, entry })),
      ...projectEntries.filter(entry => !entry.tags?.includes(PROJECT_BRIEF_TAG)).map(entry => ({ scopeId: projectId, entry })),
    ].slice(0, 10),
    [personalEntries, projectEntries, projectId],
  );

  const modeHint = approvalMode === 'always-ask'
    ? (en ? 'Agent asks before modifying canvas or spending credits.' : '手动：Agent 修改画布或产生费用前都会先问你。')
    : approvalMode === 'write'
      ? (en ? 'Agent builds canvas cards directly; spend & delete still confirm.' : '智能：可直接搭卡片，付费与删除硬闸仍逐次确认。')
      : (en ? 'Auto within active spend grant; ungranted spend & delete still ask.' : '自动：在有效预算授权内自动推进，未授权付费与删除仍拦截。');

  return (
    <div ref={rootRef} data-workflow-overlay onPointerDown={e => e.stopPropagation()}>
      {!hideTrigger && (
        <div className="tn-top-right-island" data-testid="canvas-top-right-island">
          <button
            type="button"
            className="tn-top-right-island__btn"
            data-testid="canvas-preferences-btn"
            data-prefs-trigger
            aria-label={en ? 'My preferences' : '我的偏好'}
            aria-expanded={open}
            title={en ? 'My preferences & Naiwa sprite' : '我的偏好与奶蛙精灵设置'}
            onClick={() => setOpen(current => !current)}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span className="tn-top-right-island__label">{en ? 'Preferences' : '我的偏好'}</span>
            {pendingCount > 0 && <span className="tn-top-right-island__badge">{pendingCount}</span>}
          </button>
        </div>
      )}

      {open && (
        <div className="tn-popover-shell" data-testid="canvas-preferences-shell">
          {/* TapNow tapnow-14 同款：奶蛙站在「我的偏好」浮卡左缘（独立于滚动容器外，绝不被裁剪）。
              用唯一的 Agent 渲染件 NaiwaAgent（DESIGN §16.5），不是旧的 NaiwaSprite 探头；32px 整数倍像素、光着没有环。 */}
          <div className="tn-popover-card__sprite-anchor" data-sprite-anchor="preferences-peek">
            <NaiwaAgent state="idle" size="composer" bubble={false} look={[1, 0]} language={en ? 'en' : 'zho'} testId="pref-naiwa-agent" />
          </div>
          <section
            className="tn-popover-card"
            role="dialog"
            aria-label={en ? 'My preferences' : '我的偏好'}
            data-testid="canvas-preferences-popover"
          >

          <div className="tn-popover-card__head">
            <div>
              <strong>{en ? 'My Preferences' : '我的偏好'}</strong>
              <small>{en ? 'Follows you across canvases; Agent reads before acting.' : '跟着你走，所有画布都生效；Agent 开工前会先读。'}</small>
            </div>
            <button type="button" className="tn-popover-card__close" aria-label={en ? 'Close' : '关闭'} onClick={() => setOpen(false)}>
              <X size={14} />
            </button>
          </div>

          {/* 1. 奶家人双皮肤合体：默认「3D 黏土透明 WebP」+ 可切「精准像素奶家人」+ 3 档音色波形试听 */}
          <div className="tn-pref-section" data-testid="pref-naiwa-sprite-section">
            <div className="tn-pref-row">
              <span className="tn-pref-label">{en ? 'NaiFamily Agents' : 'Agent 奶家人形象'}</span>
              <button
                type="button"
                className="tn-pref-btn"
                data-testid="pref-sprite-toggle"
                aria-pressed={spriteEnabled}
                onClick={() => setSpriteEnabled(!spriteEnabled)}
              >
                {spriteEnabled ? (en ? 'On' : '已开启') : (en ? 'Off' : '已隐藏')}
              </button>
            </div>
            <div className="tn-sprite-skin-grid" role="group" aria-label={en ? 'NaiFamily skin' : '奶家人皮肤'}>
              <button
                type="button"
                className="tn-sprite-skin-card"
                data-testid="pref-sprite-skin-clay"
                aria-pressed={spriteSkin === 'clay'}
                onClick={() => { setSpriteSkin('clay'); if (!spriteEnabled) setSpriteEnabled(true); }}
              >
                <span className="tn-sprite-skin-card__duo">
                  <NaiwaSprite character="naiwa" state="done" tone="amber" size={34} skinOverride="clay" forceVisible />
                  <NaiwaSprite character="egg" state="write" tone="mint" size={30} skinOverride="clay" forceVisible />
                </span>
                <span>{en ? '3D Clay (Default)' : '3D 黏土原图'}</span>
              </button>
              <button
                type="button"
                className="tn-sprite-skin-card"
                data-testid="pref-sprite-skin-pixel"
                aria-pressed={spriteSkin === 'pixel'}
                onClick={() => { setSpriteSkin('pixel'); if (!spriteEnabled) setSpriteEnabled(true); }}
              >
                <span className="tn-sprite-skin-card__duo">
                  {/* 像素皮肤就是 NaiwaAgent 那套像素：预览直接用它（奶蛙 + 奶蛋，整数倍 32px）。 */}
                  <NaiwaAgent state="done" character="naiwa" size="composer" bubble={false} />
                  <NaiwaAgent state="working" tint="sky" character="dan" size="composer" bubble={false} />
                </span>
                <span>{en ? 'Pixel Canon' : '像素奶家人'}</span>
              </button>
            </div>
            <div className="tn-pref-row" style={{ marginTop: 4 }}>
              <span className="tn-pref-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                {soundEnabled ? <Volume2 size={13} aria-hidden="true" /> : <VolumeX size={13} aria-hidden="true" />}
                {en ? 'Agent sound' : 'Agent 提示音'}
              </span>
              <button
                type="button"
                className="tn-pref-btn"
                data-testid="pref-sound-toggle"
                aria-pressed={soundEnabled}
                onClick={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  if (next) playNaiwaChime('ack', { preset: soundPreset, forcePreview: true });
                }}
              >
                {soundEnabled ? (en ? 'On' : '已开启') : (en ? 'Muted' : '静音')}
              </button>
            </div>
            <div className="tn-sprite-sound-row" role="group" aria-label={en ? 'Sound presets' : '提示音档位'}>
              {SOUND_PRESETS.map(item => (
                <button
                  key={item.preset}
                  type="button"
                  className="tn-sprite-sound-btn"
                  data-testid={`pref-sound-preset-${item.preset}`}
                  aria-pressed={soundPreset === item.preset}
                  onClick={() => {
                    setSoundPreset(item.preset);
                    setPlayingPreset(item.preset);
                    playNaiwaChime(item.preset === 1 ? 'ack' : item.preset === 2 ? 'done' : 'waiting', { preset: item.preset, forcePreview: true });
                    window.setTimeout(() => setPlayingPreset(curr => (curr === item.preset ? null : curr)), 620);
                  }}
                >
                  <SoundWaveformCanvas
                    bars={item.bars}
                    active={soundPreset === item.preset}
                    playing={playingPreset === item.preset}
                  />
                  <span>{en ? item.en : item.zho}</span>
                </button>
              ))}
            </div>
          </div>

          {/* 2. 生成方式三段切换 */}
          <div className="tn-pref-section">
            <div className="tn-pref-row">
              <span className="tn-pref-label">{en ? 'Generation mode' : '生成方式'}</span>
              <div className="tn-segmented" role="group" aria-label={en ? 'Generation mode' : '生成方式'}>
                {APPROVAL_MODES_UI.map(item => (
                  <button
                    key={item.mode}
                    type="button"
                    data-testid={`pref-approval-${item.mode}`}
                    aria-pressed={approvalMode === item.mode}
                    onClick={() => handleModeSelect(item.mode)}
                  >
                    {en ? item.en : item.zho}
                  </button>
                ))}
              </div>
            </div>
            <span className="tn-pref-hint">{modeHint}</span>
          </div>

          {/* 3. 创作习惯与偏好记忆 */}
          <div className="tn-pref-section">
            <div className="tn-pref-row">
              <span className="tn-pref-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Sparkles size={13} aria-hidden="true" />
                {en ? 'Personal norms & learned preferences' : '创作习惯与偏好记忆'}
              </span>
            </div>
            <form className="tn-pref-input-row" onSubmit={event => { void handleAddRule(event); }}>
              <input
                value={newRule}
                placeholder={en ? 'e.g. 16:9 cinematic dark lighting…' : '如：默认 16:9 电影暗调、先给 3 版构图…'}
                aria-label={en ? 'Add creator preference' : '添加个人创作偏好'}
                onChange={event => setNewRule(event.target.value)}
                onKeyDown={event => event.stopPropagation()}
              />
              <button type="submit" className="tn-pref-btn" aria-label={en ? 'Add' : '添加'}>
                <Plus size={13} />
              </button>
            </form>
            {visiblePrefs.length > 0 && (
              <div className="tn-pref-memory-list" data-testid="pref-memory-list">
                {visiblePrefs.map(({ scopeId, entry }) => {
                  const isPending = entry.status === 'pending';
                  const isUserNorm = resolveMemoryAuthor(entry) === 'user';
                  return (
                    <div key={entry.id} className="tn-pref-memory-item">
                      <span className="tn-pref-memory-item__text" title={entry.text}>{entry.text}</span>
                      <span className="tn-pref-memory-item__tag">
                        {isPending ? (en ? 'Pending' : '待确认') : isUserNorm ? (en ? 'Norm' : '手写') : (en ? 'Learned' : '学到')}
                      </span>
                      {isPending && (
                        <button type="button" title={en ? 'Confirm' : '确认生效'} aria-label={en ? 'Confirm preference' : '确认生效'} onClick={() => { void confirmMemory(scopeId, entry.id); }}>
                          <Check size={12} />
                        </button>
                      )}
                      <button type="button" title={en ? 'Remove' : '删除'} aria-label={en ? 'Remove preference' : '删除偏好'} onClick={() => { void removeMemory(scopeId, entry.id, { caller: 'user' }); }}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4. 项目说明 */}
          <div className="tn-pref-section">
            <div className="tn-pref-row">
              <span className="tn-pref-label">{en ? `Project brief · ${projectTitle}` : `项目说明 · ${projectTitle}`}</span>
              {briefSavedNotice && <span className="tn-pref-memory-item__tag">{en ? 'Saved' : '已保存'}</span>}
            </div>
            <textarea
              className="tn-pref-textarea"
              data-testid="pref-project-brief"
              value={briefDraft}
              placeholder={en ? 'e.g. Draft storyboard cards first; wait for my confirmation before rendering.' : '比如：先出分镜草图，我确认后再出成片'}
              aria-label={en ? 'Project brief' : '项目说明'}
              onChange={event => setBriefDraft(event.target.value)}
              onBlur={() => { void handleSaveBrief(); }}
              onKeyDown={event => event.stopPropagation()}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="tn-pref-btn is-primary" data-testid="pref-save-brief-btn" onClick={() => { void handleSaveBrief(); }}>
                {en ? 'Save brief' : '保存项目说明'}
              </button>
            </div>
          </div>
        </section>
        </div>
      )}
    </div>
  );
}
