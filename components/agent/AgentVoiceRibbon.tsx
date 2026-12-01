// 语音输入时输入框顶部的「薄荷丝带」波形 + 实时转写行（参考 Inspora「voice-model」，登记见 docs/design/references.md）。
// 只是听写的可视反馈：Web Speech API 不给音量，所以波形是装饰性的柔和起伏，不假装是电平表；
// 减弱动效时波形静止。转写行用 aria-live 播报，最终结果仍由 useVoiceInput 追加到输入框。
import { useReducedMotion } from 'motion/react';
import '../../styles/chatComposerPlus.css';

type Lang = 'en' | 'zho';

/** 三条错相的正弦丝带；路径宽 480（两个视口宽、每 240 一个周期），translateX(-240) 正好无缝循环；两端由 CSS mask 淡出。 */
const RIBBONS: ReadonlyArray<{ amp: number; phase: number; className: string }> = [
  { amp: 7, phase: 0, className: 'is-a' },
  { amp: 5, phase: 0.9, className: 'is-b' },
  { amp: 3.5, phase: 1.8, className: 'is-c' },
];

export function ribbonPath(amp: number, phase: number, width = 480, mid = 12, steps = 96): string {
  const points: string[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const x = (width * i) / steps;
    const y = mid + Math.sin((x / width) * Math.PI * 4 + phase) * amp;
    points.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(2)}`);
  }
  return points.join(' ');
}

export function AgentVoiceRibbon({ listening, transcript, error, language = 'zho' }: {
  listening: boolean;
  transcript: string;
  error?: string | null;
  language?: Lang;
}) {
  const reduce = useReducedMotion();
  if (!listening && !error) return null;
  const en = language === 'en';
  if (!listening) {
    return <p className="agent-voice-ribbon__error" role="alert" data-testid="agent-voice-error">{error}</p>;
  }
  return (
    <div className="agent-voice-ribbon" data-testid="agent-voice-ribbon" data-static={reduce ? '' : undefined}>
      <svg className="agent-voice-ribbon__wave" viewBox="0 0 240 24" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        {RIBBONS.map(ribbon => <path key={ribbon.className} className={`agent-voice-ribbon__line ${ribbon.className}`} d={ribbonPath(ribbon.amp, ribbon.phase)} />)}
      </svg>
      <p className="agent-voice-ribbon__transcript" aria-live="polite" data-testid="agent-voice-transcript" data-empty={transcript ? undefined : ''}>
        {transcript || (en ? 'Listening…' : '正在聆听…')}
      </p>
    </div>
  );
}
