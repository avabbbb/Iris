import { ArrowUp, Camera, Clapperboard, Cpu, Film, FolderSearch, ImagePlus, Layers, Loader2, Music2, Package, RefreshCw, Sparkles, Sun, UserRound } from 'lucide-react';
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

const ZERO_KEY_ICONS: Record<ZeroKeyTaskId, typeof Layers> = {
  'prepare-subject-composite': Layers,
  'triage-messy-assets': FolderSearch,
  'code-motion-project': Cpu,
};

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
  const trimmed = prompt.trim();
  const matched = trimmed ? matchWorkflowTemplate(trimmed) : null;
  const matchedTemplate = matched ? WORKFLOW_TEMPLATES.find(item => item.id === matched) : undefined;
  const activeZeroKeyTask = !trimmed && selectedZeroKeyIdx !== null ? ZERO_KEY_TASKS[selectedZeroKeyIdx] : undefined;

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
      <h1>{zh ? '想做点什么？' : 'What do you want to make?'}</h1>
      <p>{zh ? '一句话描述，Iris 会搭好节点和连线，你确认后再生成；也可免 Key 直接实跑本地工具链。' : 'Describe it in one sentence, or run a real zero-key local workflow right in your browser.'}</p>
      <div className={'workflow-start-composer'}>
        <textarea
          value={prompt}
          rows={3}
          autoFocus
          aria-label={zh ? '一句话描述你想做的内容' : 'Describe what you want to make'}
          placeholder={zh ? '例如：清晨的海边，一个女孩追着风筝奔跑，做成 5 秒短片（空输入时按 Tab 可速选免 Key 实跑任务）' : 'e.g. A girl chasing a kite at dawn, 5s clip (press Tab while empty to pick a real zero-key run)'}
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
          {busyZeroKeyId ? <Loader2 size={18} className="animate-spin" /> : <ArrowUp size={18} />}
        </button>
      </div>
      <p className={'workflow-start-hint'} aria-live={'polite'}>
        {matchedTemplate
          ? (zh ? '将按「' + matchedTemplate.title.zho + '」搭建，回车开始' : 'Will use “' + matchedTemplate.title.eng + '”. Press Enter to start')
          : activeZeroKeyTask
            ? (zh ? `已选中「${activeZeroKeyTask.titleZho}」· 按回车立即本地运行（[Tab] 切换）` : `Selected "${activeZeroKeyTask.titleEn}" · Enter to run locally ([Tab] to switch)`)
            : (zh ? '按 [Tab] 速选免 Key 本地实跑任务，或选用下方生成模板' : 'Press [Tab] to pick a zero-key local run, or choose a template below')}
      </p>

      {onRunZeroKey && (
        <section className={'workflow-start-zerokey'} data-testid={'workflow-zero-key-section'} aria-label={zh ? '免 Key 真实本地体验' : 'Real zero-key local runs'}>
          <div className={'workflow-start-zerokey__head'}>
            <span className={'workflow-start-zerokey__badge'}>
              {zh ? '真实本地运算 · 免 Key · $0' : 'Real local compute · No Key · $0'}
            </span>
            <span className={'workflow-start-zerokey__note'}>
              {zh ? '非预制动画：现场执行本地算法并落盘可编辑画布节点' : 'Not a canned demo: runs real local engines and drops live editable Canvas nodes'}
            </span>
          </div>
          <div className={'workflow-start-zerokey__grid'}>
            {ZERO_KEY_TASKS.map((task, idx) => {
              const Icon = ZERO_KEY_ICONS[task.id];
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
                  <div className={'workflow-start-zerokey__top'}>
                    {isBusy ? <Loader2 size={16} className="animate-spin" /> : <Icon size={16} />}
                    <strong>{zh ? task.titleZho : task.titleEn}</strong>
                  </div>
                  <span className={'workflow-start-zerokey__sub'}>{zh ? task.subtitleZho : task.subtitleEn}</span>
                  <ol className={'workflow-start-zerokey__steps'}>
                    {(zh ? task.stepsZho : task.stepsEn).map(step => <li key={step}>{step}</li>)}
                  </ol>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div className={'workflow-start-templates'}>
        {WORKFLOW_TEMPLATES.filter(template => template.featuredOnStart !== false).map(template => {
          const Icon = ICONS[template.id];
          return (
            <button key={template.id} type={'button'} className={matched === template.id ? 'workflow-start-card is-active' : 'workflow-start-card'} onClick={() => onStart(buildWorkflowTemplate(template.id, prompt, language))}>
              <Icon size={18} />
              <strong>{zh ? template.title.zho : template.title.eng}</strong>
              <span>{zh ? template.description.zho : template.description.eng}</span>
              <em>{zh ? template.samplePrompt.zho : template.samplePrompt.eng}</em>
            </button>
          );
        })}
      </div>
      <div className={'workflow-start-actions'}>
        {onSample && <button type={'button'} className={'workflow-start-blank'} data-testid={'workflow-open-sample'} onClick={onSample}>{zh ? '打开示例画布（示例，免 Key）' : 'Open sample canvas (sample, no key)'}</button>}
        <button type={'button'} className={'workflow-start-blank'} onClick={onBlank}>{zh ? '新建画布' : 'New canvas'}</button>
      </div>
    </div>
  );
}
