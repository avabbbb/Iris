import React from 'react';
import type { ProductModelMode, UserApiKey } from '../../types';
import {
  getKeyDirectModelsForKey,
  KEY_DIRECT_SOURCE_LABEL,
  resolveKeyDirectCapabilities,
  type ProductModelDefinition,
} from '../../services/productModelCatalog';
import {
  clearKeyDirectLearned,
  getKeyDirectOverride,
  getKeyDirectOverridesVersion,
  setKeyDirectManualPatch,
  subscribeKeyDirectOverrides,
  type KeyDirectManualPatch,
} from '../../services/keyDirectCapabilities';
import { getLastKeyDocsSync, syncKeyModelDocs, type KeyDocsSyncResult } from '../../services/keyModelDocsSync';
import { buildOpenModelCodingAgentPrompt, openModelRegistry } from '../../services/openModelRegistry';

const IMAGE_MODES: readonly ProductModelMode[] = ['text-to-image', 'image-to-image', 'image-inpaint', 'image-layer-split'];
const VIDEO_MODES: readonly ProductModelMode[] = [
  'text-to-video', 'image-to-video', 'reference-to-video', 'first-last-frame', 'video-extension', 'video-edit', 'camera-control', 'motion-transfer',
];

type Props = {
  userApiKeys: UserApiKey[];
  onUpdateApiKey: (id: string, patch: Partial<Omit<UserApiKey, 'id' | 'createdAt'>>) => void;
  modeLabel: (mode: ProductModelMode) => string;
};

/** Agent 补全说明：模型名 + 该 Key 的文档地址 + 要求 officialModelIds 指向这个模型。 */
export function buildKeyDirectAgentBrief(model: ProductModelDefinition, docsUrl?: string): string {
  const modelId = model.keyDirect?.modelId || model.name;
  return [
    buildOpenModelCodingAgentPrompt(model.name, docsUrl ? `文档：${docsUrl}` : ''),
    '',
    `这是用户 Key「${model.company}」里的模型 ${modelId}。清单的 officialModelIds 必须包含 "${modelId}"，origin 填 "agent"。`,
    docsUrl ? `请先读取文档 ${docsUrl}，只按文档声明的能力填写。` : '没有文档地址时，请先搜索该模型的官方或中转站文档，找不到依据的能力不要开。',
    '写好后用 iris_media_compatibility 的 register_open_model 登记；需要自定义请求格式时再附 adapterSpec 并先 dry_run_model_adapter。',
  ].join('\n');
}

function SyncLine({ result }: { result?: KeyDocsSyncResult }) {
  if (!result) return null;
  const when = new Date(result.at).toLocaleString();
  if (!result.ok) return <p className="conn-status-line text-[var(--isl-sun)]">{when} · {result.error}</p>;
  const updated = result.models.filter(item => item.status === 'updated');
  const missing = result.models.filter(item => item.status === 'not-found').map(item => item.modelId);
  return <p className="conn-status-line">
    {when} · {updated.length ? `更新 ${updated.length} 个：${updated.map(item => `${item.modelId}（${item.changes.join('；')}）`).join('；')}` : '没有变化'}
    {missing.length ? ` · 文档里没找到：${missing.join('、')}` : ''}
  </p>;
}

function ModelRow({ model, docsUrl, modeLabel }: { model: ProductModelDefinition; docsUrl?: string; modeLabel: Props['modeLabel'] }) {
  const cardId = model.id;
  const override = getKeyDirectOverride(cardId);
  const caps = model.capabilities;
  const allModes = model.capability === 'video' ? VIDEO_MODES : IMAGE_MODES;
  const [notice, setNotice] = React.useState('');
  const patch = (next: KeyDirectManualPatch) => setKeyDirectManualPatch(cardId, { ...(override?.manual || {}), ...next });
  const toggleMode = (mode: ProductModelMode) => {
    const modes = caps.modes.includes(mode) ? caps.modes.filter(item => item !== mode) : [...caps.modes, mode];
    if (!modes.length) return;
    patch({ modes: allModes.filter(item => modes.includes(item)) });
  };
  const reset = () => {
    setKeyDirectManualPatch(cardId, undefined);
    clearKeyDirectLearned(cardId);
  };
  const askAgent = async () => {
    const brief = buildKeyDirectAgentBrief(model, docsUrl);
    try {
      await navigator.clipboard?.writeText(brief);
      setNotice('已复制给 Agent 的说明，发到 Iris Agent 对话里即可让它写清单。');
    } catch {
      setNotice(brief);
    }
  };
  const source = model.capabilitySource || 'generic';
  const manifestId = model.keyDirect ? resolveKeyDirectCapabilities(model.capability, model.keyDirect.modelId, cardId).manifestId : undefined;
  const canRollback = manifestId ? (openModelRegistry.getEntry(manifestId)?.revisions.length || 0) > 0 : false;
  const learnedEvents = override?.learned?.events || [];
  const refInput = (label: string, value: number, field: 'maxImageReferences' | 'maxVideoReferences' | 'maxAudioReferences', max: number) => (
    <label className="flex items-center justify-between gap-2 rounded-lg bg-[var(--isl-surface-2)] px-2.5 py-1.5 text-[11px] text-[var(--isl-ink-soft)]">
      <span>{label}</span>
      <input
        type="number" min={0} max={max} value={value} aria-label={`${model.name} ${label}`}
        onChange={event => patch({ [field]: Math.max(0, Math.min(max, Number(event.target.value) || 0)) })}
        className="isl-well h-6 w-14 px-1.5 text-xs text-[var(--isl-ink)] outline-none"
      />
    </label>
  );
  return <div className="space-y-2 py-2" data-testid={`key-direct-caps-${cardId}`}>
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--isl-ink)]">
      <span className="font-medium">{model.name}</span>
      <span className="isl-chip h-5 px-1.5 text-[10px]" title="能力来源">{KEY_DIRECT_SOURCE_LABEL[source]}</span>
      {model.capabilityAdjusted && <span className="isl-chip h-5 px-1.5 text-[10px]">已调整</span>}
    </div>
    <div className="flex flex-wrap gap-1.5">
      {allModes.map(mode => {
        const active = caps.modes.includes(mode);
        return <button
          key={mode} type="button" aria-pressed={active} onClick={() => toggleMode(mode)}
          className={`h-7 rounded-lg px-2.5 text-[11px] font-medium ${active ? 'isl-chip--active' : 'isl-chip'}`}
        >{modeLabel(mode)}</button>;
      })}
    </div>
    <div className="grid gap-2 md:grid-cols-3">
      {refInput('参考图上限', caps.maxImageReferences, 'maxImageReferences', 30)}
      {model.capability === 'video' && refInput('参考视频上限', caps.maxVideoReferences, 'maxVideoReferences', 10)}
      {model.capability === 'video' && refInput('参考音频上限', caps.maxAudioReferences, 'maxAudioReferences', 10)}
    </div>
    {learnedEvents.length > 0 && <div className="space-y-0.5">
      {learnedEvents.slice(-3).map(event => <p key={event.at} className="conn-status-line text-[var(--isl-sun)]">供应商拒绝后已{event.change}</p>)}
    </div>}
    <div className="flex flex-wrap gap-1.5">
      <button type="button" onClick={askAgent} className="isl-chip h-7 px-2.5 text-[11px]">让 Agent 补全</button>
      {(override?.manual || override?.learned) && <button type="button" onClick={reset} className="isl-chip h-7 px-2.5 text-[11px]">恢复推断</button>}
      {canRollback && manifestId && <button type="button" onClick={() => openModelRegistry.rollback(manifestId)} className="isl-chip h-7 px-2.5 text-[11px]">回滚清单</button>}
    </div>
    {notice && <p className="conn-status-line whitespace-pre-wrap">{notice}</p>}
  </div>;
}

function KeyBlock({ apiKey, onUpdateApiKey, modeLabel, models }: { apiKey: UserApiKey; models: ProductModelDefinition[] } & Omit<Props, 'userApiKeys'>) {
  const [draftUrl, setDraftUrl] = React.useState(apiKey.modelDocsUrl || '');
  const [syncing, setSyncing] = React.useState(false);
  const [result, setResult] = React.useState<KeyDocsSyncResult | undefined>(() => getLastKeyDocsSync(apiKey.id));
  React.useEffect(() => { setDraftUrl(apiKey.modelDocsUrl || ''); }, [apiKey.modelDocsUrl]);
  const sync = async () => {
    const url = draftUrl.trim();
    if (url !== (apiKey.modelDocsUrl || '')) onUpdateApiKey(apiKey.id, { modelDocsUrl: url || undefined });
    if (!url) return;
    setSyncing(true);
    try {
      setResult(await syncKeyModelDocs({ ...apiKey, modelDocsUrl: url }, models.map(model => ({ modelId: model.keyDirect!.modelId, capability: model.capability, name: model.name }))));
    } finally {
      setSyncing(false);
    }
  };
  return <div className="conn-row" data-status="on">
    <div className="conn-row__details space-y-2">
      <div className="conn-row__name">{apiKey.name?.trim() || apiKey.provider}</div>
      <div className="flex gap-2">
        <input
          aria-label="模型文档地址" placeholder="模型文档地址（OpenAPI / llms.txt / 文档页），每天自动同步"
          value={draftUrl} onChange={event => setDraftUrl(event.target.value)}
          className="isl-well h-8 min-w-0 flex-1 px-2.5 text-xs text-[var(--isl-ink)] outline-none"
        />
        <button type="button" onClick={sync} disabled={syncing || !draftUrl.trim()} className="isl-chip h-8 px-2.5 text-xs">{syncing ? '同步中…' : '同步'}</button>
      </div>
      <SyncLine result={result} />
      <div className="divide-y divide-[var(--isl-border)]">
        {models.map(model => <ModelRow key={model.id} model={model} docsUrl={apiKey.modelDocsUrl} modeLabel={modeLabel} />)}
      </div>
    </div>
  </div>;
}

/** 设置 → 模型：「我的模型」能力。每张卡显示能力来源，可手动开关、填文档同步、让 Agent 补全。 */
export function KeyDirectCapabilitySection({ userApiKeys, onUpdateApiKey, modeLabel }: Props) {
  const overridesVersion = React.useSyncExternalStore(subscribeKeyDirectOverrides, getKeyDirectOverridesVersion, getKeyDirectOverridesVersion);
  const manifestsVersion = React.useSyncExternalStore(cb => openModelRegistry.subscribe(cb), () => openModelRegistry.getVersion(), () => openModelRegistry.getVersion());
  const groups = React.useMemo(
    () => userApiKeys.map(key => ({ key, models: getKeyDirectModelsForKey(key.id) })).filter(group => group.models.length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userApiKeys, overridesVersion, manifestsVersion],
  );
  if (!groups.length) return null;
  return <div className="conn-page__group settings-group" data-testid="key-direct-capabilities">
    <div className="settings-group__head">
      <h4 className="settings-group__title">我的模型 · 能力</h4>
      <p className="settings-group__detail">来源：文档 / Agent / 清单 / 推断（同家族预设）/ 通用。拿不准的能力默认关，可手动打开；供应商明确拒绝的会自动关掉。</p>
    </div>
    <div className="conn-well">
      {groups.map(group => <KeyBlock key={group.key.id} apiKey={group.key} models={group.models} onUpdateApiKey={onUpdateApiKey} modeLabel={modeLabel} />)}
    </div>
  </div>;
}
