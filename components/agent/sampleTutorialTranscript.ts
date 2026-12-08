// 新手示例「用奶蛙做一个 LOGO」写进对话（2026-12-08，差距报告「教程步骤未写进对话」· P5）。
// 教程是脚本回放（不调模型、不花钱），以前只改画布，右侧对话一片空白。这里按教程当前这一步，合成同一种消息结构：
// 你说的那句话 → 折叠的工具步骤（看照片 / 找轮廓 / 等你确认 / 出 3 个方案）→ 一句回复。纯函数、只读、每条都标「示例」，不写进会话存档。
import type { WorkflowAgentDisplayMessage } from '../../services/agentDisplayTypes';
import type { SampleLogoStep } from '../workflow/naiFamilySampleLogoTrack';

type Lang = 'en' | 'zho';

const tool = (id: string, status: WorkflowAgentDisplayMessage['status'], title: string, toolName: string, detail?: string): WorkflowAgentDisplayMessage => ({
  id: `sample-logo-tool-${id}`, role: 'tool', text: title, title, toolName, status, ...(detail ? { detail } : {}),
});

/** 教程这一步对应的对话（还没「发送」之前是空的：第 1 步上传、第 2 步还没按发送）。 */
export function sampleTutorialMessages(step: SampleLogoStep, approved: boolean, language: Lang, prompt: string): WorkflowAgentDisplayMessage[] {
  if (step === 'upload' || step === 'ask') return [];
  const en = language === 'en';
  const tag = en ? 'Sample · ' : '示例 · ';
  const out: WorkflowAgentDisplayMessage[] = [{ id: 'sample-logo-user', role: 'user', text: prompt }];
  // 只放做完的步骤：脚本回放不在「运行中」，没做完的工具行会被画成「已中断」，所以进行中的那一步写成一句话。
  if (step === 'working' && !approved) {
    out.push({ id: 'sample-logo-busy', role: 'assistant', text: `${tag}${en ? 'Looking at the photo and finding the outline…' : '在看照片、找轮廓…'}` });
    return out;
  }
  out.push(tool('look', 'success', en ? 'Look at the photo' : '看照片', 'iris_workflow_inspect', en ? 'Sample photo: Naiwa, chin on hand' : '示例照片：托腮的奶蛙'));
  out.push(tool('outline', 'success', en ? 'Find the outline' : '找轮廓', 'iris_workflow_find', en ? 'Head and hand outline found' : '找到了头和手的轮廓'));
  if (step === 'approval') {
    out.push({ id: 'sample-logo-ask', role: 'assistant', text: `${tag}${en ? 'Before drawing 3 logo options I stop and ask: press Confirm beside the node (the sample costs nothing).' : '出 3 个 logo 方案之前先问你：点节点旁的「确认」（示例不花钱）。'}` });
    return out;
  }
  out.push(tool('confirm', 'success', en ? 'You said OK' : '你确认了', 'iris_confirm'));
  if (step === 'working') {
    out.push({ id: 'sample-logo-busy', role: 'assistant', text: `${tag}${en ? 'Drawing 3 logo options…' : '在出 3 个方案…'}` });
    return out;
  }
  out.push(tool('draw', 'success', en ? 'Draw 3 logo options' : '出 3 个方案', 'iris_generate_image', en ? '3 options stacked on the canvas' : '3 个方案叠在画布上'));
  out.push({
    id: 'sample-logo-reply',
    role: 'assistant',
    text: `${tag}${step === 'pick'
      ? (en ? 'The 3 options are on the canvas. Fan them out and pick one, or keep the current one.' : '3 个方案放在画布上了：散开挑一张，或者就用当前这张。')
      : step === 'finish'
        ? (en ? 'Got your pick. Set it as the project cover, or export the original.' : '用你选的这张：可以设为项目封面，或者导出原图。')
        : (en ? 'Done: your first logo. Drop in your own photo to do it for real.' : '做好了：你的第一个 logo。拖入自己的照片，就能真的做一遍。')}`,
  });
  return out;
}
