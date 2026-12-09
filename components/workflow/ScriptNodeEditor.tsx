import { Bot, Clapperboard, FileText, Image as ImageIcon, Plus, Trash2, Video, X } from 'lucide-react';
import { useState } from 'react';
import { Button, ConfigProvider, Modal, Segmented, theme as antdTheme } from 'antd';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { useResolvedTheme } from '../../hooks/useResolvedTheme';
import { generateTextWithProvider } from '../../services/aiGateway';
import { resolveRouteMappingForSubmit, type RouteFallbackResolution } from '../../services/routeMapping';
import type { UserApiKey } from '../../types';
import type { ScriptAsset, ScriptBreakdown, ScriptShot, WorkflowNode, WorkflowNodeMetadata } from './types';
import { CAMERA_MOVEMENTS } from './constants';
import { migrateScriptShot, scriptShotExplicitPrompt } from './scriptMaterialize';

const BREAKDOWN_SYSTEM_PROMPT = `你是一个专业的剧本拆解助手。用户会给你一段剧本或故事描述，你需要将其拆解为结构化的分镜数据。

输出严格的 JSON 格式（不要 markdown 代码块，不要其他文字）：
{
  "assets": [
    { "kind": "character", "name": "角色名", "description": "外貌、性格描述" },
    { "kind": "scene", "name": "场景名", "description": "场景描述" },
    { "kind": "prop", "name": "道具名", "description": "道具描述" }
  ],
  "shots": [
    {
      "index": 0,
      "emotion": "情绪/表情",
      "action": "动作描述",
      "dialogue": "台词",
      "sfx": "音效/音乐",
      "scene": "场景名",
      "shotSize": "景别：特写/近景/中景/全景/远景",
      "camera": "运镜：推镜/横移/手持跟拍...",
      "lighting": "光影与氛围",
      "imagePrompt": "用于 AI 生图的英文 prompt，包含角色、场景、动作、光影、构图等静态画面细节",
      "videoPrompt": "用于 AI 生视频的英文 prompt，包含主体运动、镜头运动、节奏、时序变化与结束状态"
    }
  ]
}

规则：
- 每个分镜必须有 index（从 0 开始）、action、imagePrompt、videoPrompt
- imagePrompt 与 videoPrompt 都用英文撰写，但分别面向静态图片和动态视频生成，不得复用同一段描述
- 尽量覆盖剧本的关键画面，通常 4-12 个分镜
- assets 列出所有出现的角色、场景和道具`;

// 项目未开启 strictNullChecks，布尔判别字段不会收窄联合，故两个成员都声明全部字段。
type BreakdownParseResult =
  | { ok: true; breakdown: ScriptBreakdown; reason?: undefined }
  | { ok: false; reason: string; breakdown?: undefined };

// 模型输出逐字段宽松校验：类型不对的字段丢弃，而不是让整次拆解失败。
const OptionalText = z.unknown().transform(value => (typeof value === 'string' && value.trim() ? value.trim() : undefined));
const RawShot = z.object({
  index: z.number().optional().catch(undefined),
  emotion: OptionalText,
  action: OptionalText,
  dialogue: OptionalText,
  sfx: OptionalText,
  scene: OptionalText,
  shotSize: OptionalText,
  camera: OptionalText,
  lighting: OptionalText,
  imagePrompt: OptionalText,
  videoPrompt: OptionalText,
  // 旧字段：模型偶尔仍按旧格式输出，读入后由 migrateScriptShot 迁到 imagePrompt / videoPrompt
  imagePromptOverride: OptionalText,
  videoPromptOverride: OptionalText,
});
const RawAsset = z.object({
  kind: z.enum(['character', 'scene', 'prop']).catch('character'),
  name: OptionalText,
  description: OptionalText,
});
const RawBreakdown = z.object({
  shots: z.array(z.unknown()),
  assets: z.array(z.unknown()).catch([]),
});

function parseBreakdownResponse(text: string): BreakdownParseResult {
  // 兼容模型在 JSON 外包代码块或前后缀文字：取第一个 { 到最后一个 }。
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return { ok: false, reason: '模型没有返回 JSON 对象' };
  let json: unknown;
  try {
    json = JSON.parse(text.slice(start, end + 1));
  } catch {
    return { ok: false, reason: 'JSON 不完整或格式错误，可能被输出长度上限截断' };
  }
  const raw = RawBreakdown.safeParse(json);
  if (!raw.success) return { ok: false, reason: '缺少 shots 数组' };
  const shots: ScriptShot[] = raw.data.shots.flatMap((item, position) => {
    const shot = RawShot.safeParse(item);
    return shot.success ? [migrateScriptShot({ ...shot.data, id: nanoid(), index: shot.data.index ?? position })] : [];
  });
  if (!shots.length) return { ok: false, reason: 'shots 为空' };
  const assets: ScriptAsset[] = raw.data.assets.flatMap((item, index) => {
    const asset = RawAsset.safeParse(item);
    return asset.success
      ? [{ id: nanoid(), kind: asset.data.kind, name: asset.data.name || '资产' + (index + 1), description: asset.data.description }]
      : [];
  });
  return { ok: true, breakdown: { assets, shots, sourceText: undefined } };
}

export function ScriptNodeEditor({ node, onChange, onClose, userApiKeys, confirmRouteFallback, onOpenSettings, onBatchGenerate }: {
  node: WorkflowNode;
  onChange: (metadata: WorkflowNodeMetadata) => void;
  onClose: () => void;
  userApiKeys: UserApiKey[];
  confirmRouteFallback?: (resolution: RouteFallbackResolution) => boolean | Promise<boolean>;
  onOpenSettings?: () => void;
  onBatchGenerate?: (mode: 'image' | 'video') => void;
}) {
  const breakdown = node.metadata.scriptBreakdown || { assets: [], shots: [] };
  const [sourceText, setSourceText] = useState(breakdown.sourceText || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'shots' | 'assets'>('shots');
  const dark = useResolvedTheme() === 'dark';

  const updateBreakdown = (patch: Partial<ScriptBreakdown>) => {
    onChange({ ...node.metadata, scriptBreakdown: { ...breakdown, ...patch } });
  };

  const handleBreakdown = async () => {
    if (!sourceText.trim()) { setError('请先输入剧本内容'); return; }
    setBusy(true);
    setError(null);
    try {
      const route = await resolveRouteMappingForSubmit(
        { kind: 'runtime-capability', capability: 'script-breakdown' },
        userApiKeys,
        confirmRouteFallback,
      );
      const result = await generateTextWithProvider(sourceText, route.routeId, route.key, {
        systemPrompt: BREAKDOWN_SYSTEM_PROMPT,
        temperature: 0.7,
        maxTokens: 8192,
        jsonMode: true,
      });
      const parsed = parseBreakdownResponse(result);
      if (!parsed.ok) { setError('AI 返回格式无法解析（' + parsed.reason + '），请重试'); return; }
      updateBreakdown({ ...parsed.breakdown, sourceText });
    } catch (err) {
      setError(err instanceof Error ? err.message : '剧本拆解失败');
    } finally {
      setBusy(false);
    }
  };

  const updateShot = (shotId: string, patch: Partial<ScriptShot>) => {
    updateBreakdown({ shots: breakdown.shots.map(shot => shot.id === shotId ? { ...shot, ...patch } : shot) });
  };

  const deleteShot = (shotId: string) => {
    updateBreakdown({ shots: breakdown.shots.filter(shot => shot.id !== shotId) });
  };

  const addShot = () => {
    const nextIndex = breakdown.shots.length;
    updateBreakdown({ shots: [...breakdown.shots, { id: nanoid(), index: nextIndex }] });
  };

  const updateAsset = (assetId: string, patch: Partial<ScriptAsset>) => {
    updateBreakdown({ assets: breakdown.assets.map(asset => asset.id === assetId ? { ...asset, ...patch } : asset) });
  };

  const deleteAsset = (assetId: string) => {
    updateBreakdown({ assets: breakdown.assets.filter(asset => asset.id !== assetId) });
  };

  const addAsset = (kind: ScriptAsset['kind']) => {
    updateBreakdown({ assets: [...breakdown.assets, { id: nanoid(), kind, name: '' }] });
  };

  // Modal 通过 portal 挂到 body，脱离 .workflow-workspace：必须自带应用主题（亮/暗）和 --wf-* 令牌，
  // 否则 antd 默认亮色白板 + 未定义的 var(--wf-*) 会让编辑器在深色画布上失去边框、底色和品牌色。
  return (
    <ConfigProvider theme={{
      algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
      token: { colorPrimary: '#19c8b9', fontFamily: 'inherit' },
    }}>
    <Modal
      open
      onCancel={busy ? undefined : onClose}
      footer={null}
      centered
      width="90%"
      rootClassName="flv-tool-modal script-editor-modal"
      style={{ maxWidth: 1200 }}
      destroyOnHidden
      mask={{ closable: !busy }}
      title={<div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Clapperboard size={18} />脚本分镜编辑器</div>}
    >
      <div className="script-editor__layout" style={{ display: 'flex', gap: 16, height: '72dvh', minHeight: 500 }}>
        <div className="script-editor__source" style={{ width: 280, display: 'flex', flexDirection: 'column', gap: 10, overflow: 'hidden' }}>
          <div style={{ flexShrink: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6, color: 'var(--wf-text)' }}>剧本原文</div>
            <textarea
              value={sourceText}
              onChange={event => setSourceText(event.target.value)}
              placeholder="粘贴剧本、故事大纲或分镜描述..."
              style={{ width: '100%', height: 180, resize: 'none', padding: 8, border: '1px solid var(--wf-border)', borderRadius: 12, background: 'var(--wf-panel)', color: 'var(--wf-text)', fontSize: 13, lineHeight: 1.5 }}
            />
            <Button type="primary" icon={<Bot size={15} />} loading={busy} onClick={handleBreakdown} block style={{ marginTop: 6 }}>
              AI 拆解剧本
            </Button>
            {error && <div role="alert" style={{ marginTop: 6, fontSize: 12, color: '#ef4444' }}>{error}</div>}
          </div>
          <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--wf-text)' }}>资产列表 ({breakdown.assets.length})</span>
            <div style={{ display: 'flex', gap: 2 }}>
              <button className="isl-icon-btn h-7 w-7" aria-label="添加角色" onClick={() => addAsset('character')}><Plus size={14} /></button>
            </div>
          </div>
          <div style={{ flex: 1, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {breakdown.assets.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--wf-muted)', textAlign: 'center', padding: '20px 0' }}>点击 AI 拆解或手动添加资产</div>
            ) : breakdown.assets.map(asset => (
              <div key={asset.id} style={{ padding: 8, border: '1px solid var(--wf-border)', borderRadius: 12, background: 'var(--wf-panel)', fontSize: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                  <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 3, background: asset.kind === 'character' ? '#6366f1' : asset.kind === 'scene' ? '#10b981' : '#f59e0b', color: '#fff' }}>
                    {asset.kind === 'character' ? '角色' : asset.kind === 'scene' ? '场景' : '道具'}
                  </span>
                  <input
                    value={asset.name}
                    placeholder="名称"
                    onChange={event => updateAsset(asset.id, { name: event.target.value })}
                    style={{ flex: 1, border: 'none', background: 'transparent', color: 'var(--wf-text)', fontSize: 12, fontWeight: 600, outline: 'none' }}
                  />
                  <button className="isl-icon-btn h-5 w-5" aria-label="删除资产" onClick={() => deleteAsset(asset.id)}><X size={12} /></button>
                </div>
                <textarea
                  value={asset.description || ''}
                  placeholder="描述"
                  onChange={event => updateAsset(asset.id, { description: event.target.value })}
                  rows={2}
                  style={{ width: '100%', resize: 'none', border: 'none', background: 'transparent', color: 'var(--wf-muted)', fontSize: 11, outline: 'none', lineHeight: 1.4 }}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="script-editor__shots" style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <Segmented
              value={activeTab}
              onChange={value => setActiveTab(value as 'shots' | 'assets')}
              options={[{ label: `分镜 (${breakdown.shots.length})`, value: 'shots' }, { label: `资产 (${breakdown.assets.length})`, value: 'assets' }]}
            />
            {activeTab === 'shots' && (
              <div style={{ display: 'flex', gap: 6 }}>
                <Button icon={<ImageIcon size={15} />} onClick={() => onBatchGenerate?.('image')} size="small" disabled={breakdown.shots.length === 0}>批量生图</Button>
                <Button icon={<Video size={15} />} onClick={() => onBatchGenerate?.('video')} size="small" disabled={breakdown.shots.length === 0}>批量生视频</Button>
                <Button icon={<Plus size={15} />} onClick={addShot} size="small">添加分镜</Button>
              </div>
            )}
          </div>

          <div style={{ flex: 1, overflow: 'auto' }}>
            {activeTab === 'shots' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {breakdown.shots.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--wf-muted)' }}>
                    <FileText size={32} style={{ display: 'block', margin: '0 auto 8px', opacity: 0.4 }} />
                    <div style={{ fontSize: 13 }}>还没有分镜，输入剧本后点击"AI 拆解剧本"</div>
                  </div>
                ) : breakdown.shots.map(shot => (
                  <ShotCard
                    key={shot.id}
                    shot={shot}
                    onChange={patch => updateShot(shot.id, patch)}
                    onDelete={() => deleteShot(shot.id)}
                  />
                ))}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {breakdown.assets.map(asset => (
                  <div key={asset.id} style={{ padding: 12, border: '1px solid var(--wf-border)', borderRadius: 12, background: 'var(--wf-panel)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 4, background: asset.kind === 'character' ? '#6366f1' : asset.kind === 'scene' ? '#10b981' : '#f59e0b', color: '#fff' }}>
                        {asset.kind === 'character' ? '角色' : asset.kind === 'scene' ? '场景' : '道具'}
                      </span>
                      <input
                        value={asset.name}
                        placeholder="资产名称"
                        onChange={event => updateAsset(asset.id, { name: event.target.value })}
                        style={{ flex: 1, border: '1px solid var(--wf-border)', borderRadius: 8, padding: '4px 8px', background: 'var(--wf-bg)', color: 'var(--wf-text)', fontSize: 13, fontWeight: 600, outline: 'none' }}
                      />
                      <button className="isl-icon-btn h-7 w-7" aria-label="删除资产" onClick={() => deleteAsset(asset.id)}><Trash2 size={14} /></button>
                    </div>
                    <textarea
                      value={asset.description || ''}
                      placeholder="详细描述（外貌、性格、场景细节等）"
                      onChange={event => updateAsset(asset.id, { description: event.target.value })}
                      rows={3}
                      style={{ width: '100%', resize: 'vertical', border: '1px solid var(--wf-border)', borderRadius: 8, padding: '6px 8px', background: 'var(--wf-bg)', color: 'var(--wf-text)', fontSize: 12, outline: 'none', lineHeight: 1.5 }}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
    </ConfigProvider>
  );
}

function ShotCard({ shot, onChange, onDelete }: {
  shot: ScriptShot;
  onChange: (patch: Partial<ScriptShot>) => void;
  onDelete: () => void;
}) {
  const field = (label: string, key: keyof ScriptShot, placeholder?: string) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span style={{ fontSize: 10, color: 'var(--wf-muted)' }}>{label}</span>
      <input
        value={String(shot[key] || '')}
        placeholder={placeholder}
        onChange={event => onChange({ [key]: event.target.value } as Partial<ScriptShot>)}
        style={{ border: '1px solid var(--wf-border)', borderRadius: 8, padding: '3px 6px', background: 'var(--wf-bg)', color: 'var(--wf-text)', fontSize: 12, outline: 'none' }}
      />
    </label>
  );
  return (
    <div style={{ padding: 10, border: '1px solid var(--wf-border)', borderRadius: 12, background: 'var(--wf-panel)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{ fontSize: 16, fontWeight: 700, color: 'var(--wf-text)', minWidth: 32 }}>#{shot.index + 1}</span>
        {shot.imageNodeId && <span title="已关联图片节点" style={{ fontSize: 10, padding: '1px 5px', borderRadius: 3, background: '#6366f1', color: '#fff' }}><ImageIcon size={10} style={{ verticalAlign: 'middle' }} /></span>}
        {shot.videoNodeId && <span title="已关联视频节点" style={{ fontSize: 10, padding: '1px 5px', borderRadius: 3, background: '#ec4899', color: '#fff' }}><Video size={10} style={{ verticalAlign: 'middle' }} /></span>}
        <div style={{ flex: 1 }} />
        <button className="isl-icon-btn h-6 w-6" aria-label="删除分镜" onClick={onDelete}><Trash2 size={13} /></button>
      </div>
      <div className="script-editor__fields script-editor__fields--primary" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
        {field('情绪/表情', 'emotion', '开心、悲伤...')}
        {field('动作', 'action', '角色在做什么')}
        {field('场景', 'scene', '室内/室外')}
        {field('景别', 'shotSize', '特写、中景、全景...')}
        {field('光影', 'lighting', '黄昏逆光、霓虹...')}
      </div>
      <div className="script-editor__fields script-editor__fields--secondary" style={{ display: 'grid', gridTemplateColumns: '76px 1fr 1fr 1fr', gap: 6, marginTop: 6 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 10, color: 'var(--wf-muted)' }}>时长（秒）</span>
          <input
            type="number"
            min={0}
            step={0.5}
            aria-label="镜头时长"
            value={shot.durationSec ?? ''}
            placeholder="3"
            onChange={event => { const value = Number(event.target.value); onChange({ durationSec: event.target.value === '' || !Number.isFinite(value) || value <= 0 ? undefined : value }); }}
            style={{ border: '1px solid var(--wf-border)', borderRadius: 8, padding: '3px 6px', background: 'var(--wf-bg)', color: 'var(--wf-text)', fontSize: 12, outline: 'none' }}
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 10, color: 'var(--wf-muted)' }}>运镜</span>
          <input
            aria-label="运镜"
            list={'script-shot-camera-' + shot.id}
            value={shot.camera || ''}
            placeholder="推进、横移、手持..."
            onChange={event => onChange({ camera: event.target.value || undefined })}
            style={{ border: '1px solid var(--wf-border)', borderRadius: 8, padding: '3px 6px', background: 'var(--wf-bg)', color: 'var(--wf-text)', fontSize: 12, outline: 'none' }}
          />
          <datalist id={'script-shot-camera-' + shot.id}>
            {CAMERA_MOVEMENTS.map(movement => <option key={movement.id} value={movement.name} />)}
          </datalist>
        </label>
        {field('台词', 'dialogue', '角色说的话')}
        {field('音效', 'sfx', '背景音乐/音效')}
      </div>
      <div className="script-editor__fields script-editor__fields--prompts" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 6 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 10, color: 'var(--wf-muted)' }}>生图 Prompt（英文）</span>
          <textarea
            value={scriptShotExplicitPrompt(shot, 'image')}
            placeholder="A close-up still frame of..."
            onChange={event => onChange({ imagePrompt: event.target.value, imagePromptOverride: undefined })}
            rows={2}
            style={{ width: '100%', resize: 'vertical', border: '1px solid var(--wf-border)', borderRadius: 8, padding: '4px 6px', background: 'var(--wf-bg)', color: 'var(--wf-text)', fontSize: 12, outline: 'none', lineHeight: 1.4 }}
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 10, color: 'var(--wf-muted)' }}>生视频 Prompt（英文）</span>
          <textarea
            value={scriptShotExplicitPrompt(shot, 'video')}
            placeholder="A tracking shot where..."
            onChange={event => onChange({ videoPrompt: event.target.value, videoPromptOverride: undefined })}
            rows={2}
            style={{ width: '100%', resize: 'vertical', border: '1px solid var(--wf-border)', borderRadius: 8, padding: '4px 6px', background: 'var(--wf-bg)', color: 'var(--wf-text)', fontSize: 12, outline: 'none', lineHeight: 1.4 }}
          />
        </label>
      </div>
    </div>
  );
}
