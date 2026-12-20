// 最后一条回复下面的「下一步」小胶囊（2026-12-20，Raycast taste 余项）。
// 不调模型：只看这一轮真的成功跑过哪些工具（和工具活动行 describeToolActivity 用同一份工具名 / 参数），按固定规则给 2–3 个下一步。
// 点一下把这句话放进输入框（不直接发：生成要花钱，留给用户看一眼再发；发了照样走确认卡）。
import type { WorkflowAgentDisplayMessage } from '../../services/agentDisplayTypes';

export interface NextStepChip {
  id: string;
  label: string;
  prompt: string;
}

type Lang = 'en' | 'zho';

const EDIT_TOOLS = new Set(['iris_workflow_apply', 'iris_note_write', 'iris_canvas_layout']);
const MAX_CHIPS = 3;

function argsOf(message: WorkflowAgentDisplayMessage): Record<string, unknown> {
  return message.args && typeof message.args === 'object' && !Array.isArray(message.args) ? message.args as Record<string, unknown> : {};
}

function titleOf(message: WorkflowAgentDisplayMessage | undefined): string {
  if (!message) return '';
  const args = argsOf(message);
  const raw = String(args.title || args.nodeTitle || '').replace(/\s+/g, ' ').trim();
  return raw.length > 16 ? raw.slice(0, 15) + '…' : raw;
}

/** 最后一轮（最后一条用户消息之后）的消息；没有用户消息时为空。 */
export function lastTurnMessages(messages: readonly WorkflowAgentDisplayMessage[]): WorkflowAgentDisplayMessage[] {
  let start = -1;
  messages.forEach((message, index) => { if (message.role === 'user') start = index; });
  return start < 0 ? [] : messages.slice(start + 1);
}

export function nextStepChips(messages: readonly WorkflowAgentDisplayMessage[], language: Lang = 'zho'): NextStepChip[] {
  const turn = lastTurnMessages(messages);
  if (!turn.length) return [];
  // 这一轮以出错收尾（有重试按钮）或还在等工具：不给建议。
  const last = turn[turn.length - 1];
  if (last.role === 'error' || turn.some(message => message.role === 'tool' && (message.status || 'pending') === 'pending')) return [];
  if (!turn.some(message => message.role === 'assistant' && message.text.trim())) return [];
  const ok = turn.filter(message => message.role === 'tool' && message.status === 'success');
  const zh = language === 'zho';
  const generated = (type: string) => [...ok].reverse().find(message => message.toolName === 'iris_generate' && argsOf(message).type === type);
  const named = (name: string, fallback: string) => (name ? `「${name}」` : fallback);
  const chips: NextStepChip[] = [];
  const image = generated('image');
  const video = generated('video');
  const audio = generated('audio');
  if (image) {
    const it = named(titleOf(image), zh ? '刚才这张图' : 'this image');
    chips.push(
      { id: 'image-variants', label: zh ? '再来 4 张备选' : '4 more variants', prompt: zh ? `按${it}同样的设定再出 4 张备选` : `Make 4 more variants of ${it} with the same settings` },
      { id: 'image-upscale', label: zh ? '放大' : 'Upscale', prompt: zh ? `把${it}放大到更高分辨率` : `Upscale ${it} to a higher resolution` },
      { id: 'image-video', label: zh ? '做成视频' : 'Make a video', prompt: zh ? `用${it}做成一段 5 秒视频` : `Turn ${it} into a 5-second video` },
    );
  } else if (video) {
    const it = named(titleOf(video), zh ? '刚才这段视频' : 'this video');
    chips.push(
      { id: 'video-again', label: zh ? '再来一版' : 'Another take', prompt: zh ? `换个运镜，把${it}再做一版` : `Make another take of ${it} with different camera motion` },
      { id: 'video-music', label: zh ? '配上音乐' : 'Add music', prompt: zh ? `给${it}配一段背景音乐` : `Add background music to ${it}` },
      { id: 'video-cover', label: zh ? '截一帧做封面' : 'Grab a cover frame', prompt: zh ? `从${it}里截一帧做封面` : `Grab a frame from ${it} as the cover` },
    );
  } else if (audio) {
    const it = named(titleOf(audio), zh ? '刚才这段音频' : 'this audio');
    chips.push(
      { id: 'audio-voice', label: zh ? '换个声音' : 'Different voice', prompt: zh ? `换一个声音把${it}再做一版` : `Redo ${it} with a different voice` },
      { id: 'audio-video', label: zh ? '配到视频里' : 'Put it on a video', prompt: zh ? `把${it}配到画布上的视频里` : `Put ${it} on the video on the canvas` },
    );
  } else if (ok.some(message => message.toolName === 'iris_delegate_subagent')) {
    chips.push(
      { id: 'sub-summary', label: zh ? '汇总结果' : 'Summarize results', prompt: zh ? '把几个子 Agent 的结果汇总成一份' : 'Summarize what the subagents produced' },
      { id: 'sub-next', label: zh ? '继续下一步' : 'Next step', prompt: zh ? '继续下一步' : 'Go on to the next step' },
    );
  } else if (ok.some(message => EDIT_TOOLS.has(String(message.toolName)))) {
    chips.push(
      { id: 'edit-check', label: zh ? '检查改动' : 'Review changes', prompt: zh ? '检查一下刚才的改动有没有问题' : 'Check the changes you just made for problems' },
      { id: 'edit-layout', label: zh ? '整理布局' : 'Tidy layout', prompt: zh ? '整理一下画布布局' : 'Tidy up the canvas layout' },
    );
  } else if (ok.some(message => message.toolName === 'iris_web_search')) {
    chips.push(
      { id: 'search-note', label: zh ? '写成备注' : 'Save as a note', prompt: zh ? '把搜到的要点写成画布备注' : 'Write the key findings as a note on the canvas' },
      { id: 'search-more', label: zh ? '再找几个来源' : 'More sources', prompt: zh ? '再找几个不同的来源对照一下' : 'Find a few more sources to compare' },
    );
  }
  return chips.slice(0, MAX_CHIPS);
}
