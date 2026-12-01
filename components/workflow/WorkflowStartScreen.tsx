import { ArrowUp, Camera, ChevronDown, ChevronUp, Clapperboard, Cpu, Film, FolderSearch, ImagePlus, Layers, Loader2, Music2, Package, Plus, RefreshCw, Sparkles, Sun, UserRound } from 'lucide-react';
import { useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ZERO_KEY_TASKS, type ZeroKeyTaskId } from '../../services/zeroKeyOnboardingRunner';
import { WORKFLOW_TEMPLATES, buildWorkflowTemplate, matchWorkflowTemplate } from './templates';
import type { WorkflowTemplateId, WorkflowTemplateSeed } from './templates';

const ICONS: Record<WorkflowTemplateId, typeof Sparkles> = {
  'text-to-image': Sparkles,
  'reference-edit': ImagePlus,
  'storyboard-video': Clapperboard,
  'product-scene': Package,
  'character-turnaround': UserRound,
  'multi-angle-studio': Camera,
  'commercial-three-shot': Film,
  'video-extend-retake': RefreshCw,
  'relight-portrait': Sun,
  'music-beat-edit': Music2,
};

const ZERO_KEY_META: Record<ZeroKeyTaskId, { icon: typeof Layers; index: string; tag: string }> = {
  'prepare-subject-composite': { icon: Layers, index: '01', tag: '$0 · <1s' },
  'triage-messy-assets': { icon: FolderSearch, index: '02', tag: '$0 · <50ms' },
  'code-motion-project': { icon: Cpu, index: '03', tag: '$0 · LIVE' },
};

const INITIAL_VISIBLE_TEMPLATES = 4;

export function WorkflowStartScreen({ language, onStart, onBlank, onSample, onRunZeroKey }: {
  language: string;
  onStart: (seed: WorkflowTemplateSeed) => void;
  onBlank: () => void;
  onSample?: () => void;
  onRunZeroKey?: (taskId: ZeroKeyTaskId) => Promise<void> | void;
}) {
  const zh = language === 'zho';
  const [prompt, setPrompt] = useState('');
  const [selectedZeroKeyIdx, setSelectedZeroKeyIdx] = useState<number | null>(null);
  const [busyZeroKeyId, setBusyZeroKeyId] = useState<ZeroKeyTaskId | null>(null);
  const [showAllTemplates, setShowAllTemplates] = useState(false);

  const trimmed = prompt.trim();
  const matched = trimmed ? matchWorkflowTemplate(trimmed) : null;
  const matchedTemplate = matched ? WORKFLOW_TEMPLATES.find(item => item.id === matched) : undefined;
  const activeZeroKeyTask = !trimmed && selectedZeroKeyIdx !== null ? ZERO_KEY_TASKS[selectedZeroKeyIdx] : undefined;

  const featuredTemplates = WORKFLOW_TEMPLATES.filter(template => template.featuredOnStart !== false);
  const visibleTemplates = showAllTemplates || Boolean(matched)
    ? featuredTemplates
    : featuredTemplates.slice(0, INITIAL_VISIBLE_TEMPLATES);
  const hiddenTemplateCount = Math.max(0, featuredTemplates.length - INITIAL_VISIBLE_TEMPLATES);

  const launchZeroKey = async (taskId: ZeroKeyTaskId) => {
    if (!onRunZeroKey || busyZeroKeyId) return;
    setBusyZeroKeyId(taskId);
    try {
      await onRunZeroKey(taskId);
    } finally {
      setBusyZeroKeyId(null);
    }
  };

  const submit = () => {
    if (matched) {
      onStart(buildWorkflowTemplate(matched, prompt, language));
      return;
    }
    if (activeZeroKeyTask && onRunZeroKey) {
      void launchZeroKey(activeZeroKeyTask.id);
    }
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Tab' && !event.shiftKey && !trimmed && onRunZeroKey) {
      event.preventDefault();
      setSelectedZeroKeyIdx(prev => (prev === null ? 0 : (prev + 1) % ZERO_KEY_TASKS.length));
      return;
    }
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  return (
    <div className={'workflow-start'} data-testid={'workflow-start'}>
      <div className={'workflow-start__stage'}>
        <header className={'workflow-start__hero'}>
          <div className={'workflow-start__eyebrow'}>
            <span className={'workflow-start__eyebrow-dot'} aria-hidden={'true'} />
            <span>{zh ? 'IRIS CANVAS · ZERO-KEY READY' : 'IRIS CANVAS · ZERO-KEY READY'}</span>
          </div>
          <h1 className={'workflow-start__title'}>
            {zh ? (
              <>想做点<span className={'workflow-start__title-accent'}>什么？</span></>
            ) : (
              <>What will you <span className={'workflow-start__title-accent'}>create?</span></>
            )}
          </h1>
          <p className={'workflow-start__lead'}>
            {zh
              ? '一句话自动搭建画布节点与连线；也可免 Key 直接实跑下方本地工作流。'
              : 'Describe a shot to wire the canvas automatically, or launch a zero-key local run below.'}
          </p>
        </header>

        <div className={'workflow-start-composer'}>
          <textarea
            value={prompt}
            rows={2}
            autoFocus
            aria-label={zh ? '一句话描述你想做的内容' : 'Describe what you want to make'}
            placeholder={zh
              ? '例如：清晨海边女孩追风筝，5 秒电影感短片（空输入按 Tab 可速选本地实跑）'
              : 'e.g. A girl chasing a kite at dawn, 5s cinematic clip (Tab to pick a local run)'}
            onChange={event => {
              setPrompt(event.target.value);
              if (event.target.value.trim()) setSelectedZeroKeyIdx(null);
            }}
            onKeyDown={onKeyDown}
          />
          <button
            type={'button'}
            className={'workflow-start-send'}
            disabled={(!trimmed && !activeZeroKeyTask) || Boolean(busyZeroKeyId)}
            onClick={submit}
            aria-label={zh ? '开始' : 'Start'}
          >
            {busyZeroKeyId ? <Loader2 size={17} className="animate-spin" /> : <ArrowUp size={17} />}
          </button>
        </div>

        <p className={'workflow-start-hint'} aria-live={'polite'}>
          {matchedTemplate
            ? (zh ? '已匹配「' + matchedTemplate.title.zho + '」，按回车开始搭建' : 'Matched “' + matchedTemplate.title.eng + '” — press Enter to build')
            : activeZeroKeyTask
              ? (zh ? `已选中「${activeZeroKeyTask.titleZho}」· 按回车立即本地运行（Tab 切换）` : `Selected "${activeZeroKeyTask.titleEn}" · Enter to run locally (Tab to switch)`)
              : (zh ? '输入提示词自动选模板 · 空输入按 [Tab] 切换本地免 Key 体验' : 'Type a prompt to auto-match a workflow · Press [Tab] for zero-key local runs')}
        </p>

        {onRunZeroKey && (
          <section className={'workflow-start-zerokey'} data-testid={'workflow-zero-key-section'} aria-label={zh ? '免 Key 真实本地体验' : 'Real zero-key local runs'}>
            <div className={'workflow-start-section__head'}>
              <span className={'workflow-start-section__eyebrow'}>
                {zh ? 'LOCAL ENGINE · 免 KEY 实跑' : 'LOCAL ENGINE · ZERO-KEY'}
              </span>
              <span className={'workflow-start-section__sub'}>
                {zh ? '浏览器内本地算力直接落盘可编辑节点' : 'Runs real local engines directly onto editable Canvas nodes'}
              </span>
            </div>
            <div className={'workflow-start-zerokey__grid'}>
              {ZERO_KEY_TASKS.map((task, idx) => {
                const meta = ZERO_KEY_META[task.id];
                const Icon = meta.icon;
                const isSelected = !trimmed && selectedZeroKeyIdx === idx;
                const isBusy = busyZeroKeyId === task.id;
                return (
                  <button
                    key={task.id}
                    type={'button'}
                    data-testid={`workflow-zero-key-${task.id}`}
                    disabled={Boolean(busyZeroKeyId)}
                    className={`workflow-start-zerokey__card${isSelected ? ' is-active' : ''}${isBusy ? ' is-busy' : ''}`}
                    onClick={() => void launchZeroKey(task.id)}
                  >
                    <div className={'workflow-start-zerokey__banner'} aria-hidden={'true'}>
                      <span className={'workflow-start-zerokey__index'}>{meta.index}</span>
                      <span className={'workflow-start-zerokey__icon'}>
                        {isBusy ? <Loader2 size={16} className="animate-spin" /> : <Icon size={16} />}
                      </span>
                      <span className={'workflow-start-zerokey__tag'}>{meta.tag}</span>
                    </div>
                    <div className={'workflow-start-zerokey__body'}>
                      <strong>{zh ? task.titleZho : task.titleEn}</strong>
                      <span className={'workflow-start-zerokey__sub'}>{zh ? task.subtitleZho : task.subtitleEn}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section className={'workflow-start-templates-wrap'} aria-label={zh ? '工作流模板' : 'Workflow templates'}>
          <div className={'workflow-start-section__head'}>
            <span className={'workflow-start-section__eyebrow'}>
              {zh ? 'WORKFLOW TEMPLATES · 快捷起手' : 'WORKFLOW TEMPLATES'}
            </span>
            {hiddenTemplateCount > 0 && !matched && (
              <button
                type={'button'}
                className={'workflow-start-toggle'}
                onClick={() => setShowAllTemplates(open => !open)}
              >
                {showAllTemplates
                  ? (zh ? '收起模板' : 'Show fewer')
                  : (zh ? `全部模板 (${featuredTemplates.length})` : `All templates (${featuredTemplates.length})`)}
                {showAllTemplates ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
            )}
          </div>
          <div className={'workflow-start-templates'}>
            {visibleTemplates.map(template => {
              const Icon = ICONS[template.id];
              return (
                <button
                  key={template.id}
                  type={'button'}
                  className={matched === template.id ? 'workflow-start-card is-active' : 'workflow-start-card'}
                  onClick={() => onStart(buildWorkflowTemplate(template.id, prompt, language))}
                >
                  <div className={'workflow-start-card__head'}>
                    <span className={'workflow-start-card__icon'} aria-hidden={'true'}><Icon size={15} /></span>
                    <strong>{zh ? template.title.zho : template.title.eng}</strong>
                  </div>
                  <span>{zh ? template.description.zho : template.description.eng}</span>
                </button>
              );
            })}
          </div>
        </section>

        <div className={'workflow-start-actions'}>
          {onSample && (
            <button type={'button'} className={'workflow-start-action'} data-testid={'workflow-open-sample'} onClick={onSample}>
              <Sparkles size={13} aria-hidden={'true'} />
              <span>{zh ? '打开示例画布（免 Key）' : 'Open sample canvas (no key)'}</span>
            </button>
          )}
          <button type={'button'} className={'workflow-start-action is-ghost'} onClick={onBlank}>
            <Plus size={13} aria-hidden={'true'} />
            <span>{zh ? '新建空白画布' : 'New blank canvas'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
