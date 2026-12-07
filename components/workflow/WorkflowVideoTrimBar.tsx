// 视频节点内嵌裁剪条（P1-5）：替代 TrimDialog 弹窗，就地设置入出点；产物仍走 video.trim@1 生成新版本，不覆盖原视频。
// 2026-12-07 重做：胶片缩略图轨道 + 选区外压暗 + 可抓的入出点把手；「设为入点 / 出点」「播放选区」按钮；
// 精确 / 快速两种剪法；剪辑中原地变成进度胶囊，可随时停止。
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { ArrowLeftToLine, ArrowRightToLine, Magnet, Pause, Play, Square } from 'lucide-react';
import { createTrimState, formatTrimTime, setTrimRange, snapTrimSec, trimKeyReducer, trimPlaybackGuard, type TrimState } from './trimKeys';
import { buildVideoFilmstrip, cachedFilmstrip } from './videoFilmstrip';
import { cancelActiveFFmpegTask, subscribeFFmpegTaskProgress, type FFmpegTaskProgress, type VideoTrimMode } from '../../services/videoTools';

export interface WorkflowVideoTrimConfirmOptions { mode: VideoTrimMode }

export interface WorkflowVideoTrimBarProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  durationSec: number;
  currentTimeSec: number;
  busy?: boolean;
  language?: 'zh' | 'en';
  onConfirm: (startSec: number, endSec: number, options: WorkflowVideoTrimConfirmOptions) => void;
  onCancel: () => void;
}

const FILMSTRIP_FRAMES = 8;
const MODE_STORAGE_KEY = 'iris.trim.mode';
const SNAP_STORAGE_KEY = 'iris.trim.snap';

function loadSnap(): boolean {
  try { return localStorage.getItem(SNAP_STORAGE_KEY) === 'on'; } catch { return false; }
}

function saveSnap(snap: boolean): void {
  try { localStorage.setItem(SNAP_STORAGE_KEY, snap ? 'on' : 'off'); } catch { /* 不记也能用 */ }
}

function loadMode(): VideoTrimMode {
  try { return localStorage.getItem(MODE_STORAGE_KEY) === 'fast' ? 'fast' : 'precise'; } catch { return 'precise'; }
}

function saveMode(mode: VideoTrimMode): void {
  try { localStorage.setItem(MODE_STORAGE_KEY, mode); } catch { /* 隐私模式等：不记也能用 */ }
}

export function WorkflowVideoTrimBar({ videoRef, durationSec, currentTimeSec, busy, language = 'zh', onConfirm, onCancel }: WorkflowVideoTrimBarProps) {
  const en = language === 'en';
  const L = (zh: string, english: string) => (en ? english : zh);
  const [state, setState] = useState<TrimState>(() => createTrimState(durationSec, currentTimeSec));
  const [mode, setMode] = useState<VideoTrimMode>(loadMode);
  const [snap, setSnap] = useState<boolean>(loadSnap);
  const [progress, setProgress] = useState<FFmpegTaskProgress | null>(null);
  const [frames, setFrames] = useState<string[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  // 时长在元数据加载后才知道：首次拿到时把出点放到片尾。
  useEffect(() => {
    if (durationSec > 0 && stateRef.current.durationSec !== durationSec) {
      setState(previous => previous.durationSec > 0 ? { ...previous, durationSec } : createTrimState(durationSec, currentTimeSec));
    }
  }, [currentTimeSec, durationSec]);

  useEffect(() => { rootRef.current?.focus(); }, []);

  // 胶片缩略图：用节点 <video> 的地址另起一个隐藏 video 抽 8 帧；拿不到地址（测试替身）就只画纯色轨道。
  const sourceUrl = videoRef.current?.currentSrc || videoRef.current?.src || '';
  useEffect(() => {
    if (!sourceUrl || !(durationSec > 0)) return;
    const hit = cachedFilmstrip(sourceUrl, FILMSTRIP_FRAMES);
    if (hit) { setFrames(hit); return; }
    const controller = new AbortController();
    void buildVideoFilmstrip(sourceUrl, FILMSTRIP_FRAMES, 40, controller.signal).then(setFrames, () => undefined);
    return () => controller.abort();
  }, [sourceUrl, durationSec]);

  // 剪辑中：订阅 ffmpeg 进度。
  useEffect(() => {
    if (!busy) { setProgress(null); return; }
    return subscribeFFmpegTaskProgress(setProgress);
  }, [busy]);

  // 播放头跟随 <video>；预览播放到出点自动停。
  useEffect(() => {
    const guard = trimPlaybackGuard(stateRef.current, currentTimeSec);
    if (guard.stop) {
      videoRef.current?.pause();
      if (videoRef.current) videoRef.current.currentTime = guard.playheadSec;
      setState(previous => ({ ...previous, playing: false, playheadSec: guard.playheadSec }));
    } else if (guard.playheadSec !== stateRef.current.playheadSec) {
      setState(previous => ({ ...previous, playheadSec: guard.playheadSec }));
    }
  }, [currentTimeSec, videoRef]);

  const seek = (sec: number) => { if (videoRef.current) videoRef.current.currentTime = sec; };

  const togglePlay = (next: TrimState) => {
    const video = videoRef.current;
    if (!video) return;
    if (next.playing) {
      if (next.playheadSec < next.inSec || next.playheadSec >= next.outSec) video.currentTime = next.inSec;
      void video.play()?.catch?.(() => undefined);
    } else video.pause();
  };

  const apply = (key: string, shiftKey = false) => {
    const result = trimKeyReducer(stateRef.current, { key, shiftKey, snap });
    if (!result.handled) return false;
    if (result.effect === 'confirm') { onConfirm(result.state.inSec, result.state.outSec, { mode }); return true; }
    if (result.effect === 'cancel') { videoRef.current?.pause(); onCancel(); return true; }
    if (result.effect === 'seek') { videoRef.current?.pause(); seek(result.state.playheadSec); }
    if (result.effect === 'toggle-play') togglePlay(result.state);
    setState(result.state);
    return true;
  };

  const handleKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (busy) return;
    if ((event.target as HTMLElement).tagName === 'INPUT' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return; // 让滑块自己处理左右键
    if ((event.target as HTMLElement).tagName === 'BUTTON' && (event.key === ' ' || event.key === 'Enter')) return; // 按钮自己的激活键
    if (!apply(event.key, event.shiftKey)) return;
    event.preventDefault();
    event.stopPropagation();
  };

  // 点轨道空白处：播放头跳过去（把手本身由 range 处理）。
  const handleTrackPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (busy || (event.target as HTMLElement).tagName === 'INPUT') return;
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const sec = Math.round(ratio * stateRef.current.durationSec * 1000) / 1000;
    videoRef.current?.pause();
    seek(sec);
    setState(previous => ({ ...previous, playheadSec: sec, playing: false }));
  };

  const chooseMode = (next: VideoTrimMode) => { setMode(next); saveMode(next); };
  const toggleSnap = () => { setSnap(previous => { saveSnap(!previous); return !previous; }); };
  const snapped = (sec: number) => (snap ? snapTrimSec(sec, stateRef.current.durationSec) : sec);

  const duration = Math.max(state.durationSec, 0.01);
  const pct = (sec: number) => (sec / duration) * 100;
  const length = state.outSec - state.inSec;
  const ratio = progress?.ratio;
  const percentLabel = ratio === undefined ? '' : ` ${Math.round(ratio * 100)}%`;
  return (
    <div
      ref={rootRef}
      tabIndex={0}
      className={'workflow-node__trim-bar' + (busy ? ' is-busy' : '')}
      data-workflow-overlay
      data-testid="video-trim-bar"
      role="group"
      aria-label={L('裁剪视频：I/O 设入出点，←/→ 移动选区，↑/↓ 步进，Shift 精调，空格播放', 'Trim video: I/O set in/out, ←/→ move selection, ↑/↓ step, Shift fine, Space play')}
      onPointerDown={event => event.stopPropagation()}
      onKeyDown={handleKey}
    >
      <div className="workflow-node__trim-track" ref={trackRef} onPointerDown={handleTrackPointer}>
        <div className="workflow-node__trim-film" aria-hidden="true">
          {frames.length > 0
            ? frames.map((src, index) => <img key={index} src={src} alt="" draggable={false} />)
            : <span className="workflow-node__trim-film-empty" />}
        </div>
        <div className="workflow-node__trim-shade is-left" style={{ width: pct(state.inSec) + '%' }} />
        <div className="workflow-node__trim-shade is-right" style={{ left: pct(state.outSec) + '%' }} />
        <div className="workflow-node__trim-selection" style={{ left: pct(state.inSec) + '%', width: pct(length) + '%' }}>
          <span className="workflow-node__trim-grip is-in" />
          <span className="workflow-node__trim-grip is-out" />
        </div>
        <div className="workflow-node__trim-playhead" style={{ left: pct(state.playheadSec) + '%' }} />
        <input type="range" aria-label={L('入点', 'In point')} min={0} max={duration} step={0.01} value={state.inSec} disabled={busy}
          onChange={event => { const next = setTrimRange(state, snapped(Number(event.target.value)), state.outSec); setState(next); seek(next.inSec); }} />
        <input type="range" aria-label={L('出点', 'Out point')} min={0} max={duration} step={0.01} value={state.outSec} disabled={busy}
          onChange={event => { const next = setTrimRange(state, state.inSec, snapped(Number(event.target.value))); setState(next); seek(next.outSec); }} />
      </div>

      <div className="workflow-node__trim-meta">
        <button type="button" className="workflow-node__trim-icon" disabled={busy} aria-label={state.playing ? L('暂停', 'Pause') : L('播放选区', 'Play selection')} title={(state.playing ? L('暂停', 'Pause') : L('播放选区', 'Play selection')) + ' (Space)'} onClick={() => apply(' ')}>
          {state.playing ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
        </button>
        <button type="button" className="workflow-node__trim-icon" disabled={busy} aria-label={L('设为入点', 'Set in point')} title={L('播放头设为入点', 'Set in at playhead') + ' (I)'} onClick={() => apply('i')}>
          <ArrowLeftToLine size={12} />
        </button>
        <button type="button" className="workflow-node__trim-icon" disabled={busy} aria-label={L('设为出点', 'Set out point')} title={L('播放头设为出点', 'Set out at playhead') + ' (O)'} onClick={() => apply('o')}>
          <ArrowRightToLine size={12} />
        </button>
        <button type="button" className={'workflow-node__trim-icon' + (snap ? ' is-active' : '')} disabled={busy} aria-pressed={snap}
          data-testid="trim-snap" aria-label={L('磁吸到整秒', 'Snap to whole seconds')}
          title={snap ? L('磁吸：把手吸附到整秒（点击关闭，Shift+方向键仍可精调）', 'Snap on: handles stick to whole seconds (click to turn off)') : L('自由：把手可停在任意位置（点击开启磁吸）', 'Free: handles stop anywhere (click to snap)')}
          onClick={toggleSnap}>
          <Magnet size={12} />
        </button>
        <span className="workflow-node__trim-range" data-testid="trim-range">{formatTrimTime(state.inSec)} – {formatTrimTime(state.outSec)}</span>
        <span className="workflow-node__trim-length">{length.toFixed(2)}s</span>
      </div>

      {busy ? (
        <div className="workflow-node__trim-progress" role="status" aria-live="polite">
          <div className="workflow-node__trim-progress-bar" aria-hidden="true">
            <span style={ratio === undefined ? undefined : { width: Math.round(ratio * 100) + '%' }} className={ratio === undefined ? 'is-indeterminate' : undefined} />
          </div>
          <span className="workflow-node__trim-progress-label">{(mode === 'fast' ? L('快速剪辑中', 'Fast trimming') : L('剪辑中', 'Trimming')) + percentLabel}</span>
          <button type="button" className="workflow-node__trim-stop" aria-label={L('停止剪辑', 'Stop trimming')} onClick={() => { cancelActiveFFmpegTask(); }}>
            <Square size={10} fill="currentColor" />{L('停止', 'Stop')}
          </button>
        </div>
      ) : (
        <div className="workflow-node__trim-actions">
          <div className="workflow-node__trim-mode" role="radiogroup" aria-label={L('剪法', 'Trim mode')}>
            <button type="button" role="radio" aria-checked={mode === 'precise'} className={mode === 'precise' ? 'is-active' : undefined}
              title={L('逐帧准确，重新编码；长视频要等一会', 'Frame-accurate, re-encodes; slower on long clips')} onClick={() => chooseMode('precise')}>
              {L('精确', 'Precise')}
            </button>
            <button type="button" role="radio" aria-checked={mode === 'fast'} className={mode === 'fast' ? 'is-active' : undefined}
              title={L('关键帧直切，不重编码，几乎秒出；起点可能提前到前一个关键帧', 'Keyframe cut, no re-encode, near-instant; start may snap to the previous keyframe')} onClick={() => chooseMode('fast')}>
              {L('快速', 'Fast')}
            </button>
          </div>
          <span style={{ flex: 1 }} />
          <button type="button" onClick={() => { videoRef.current?.pause(); onCancel(); }}>{L('取消', 'Cancel')}</button>
          <button type="button" className="is-primary" disabled={length <= 0} onClick={() => onConfirm(state.inSec, state.outSec, { mode })}>
            {L('剪成新版本', 'Trim as new take')}
          </button>
        </div>
      )}
    </div>
  );
}
