// 示例教程写进对话（2026-12-08 · P5）：每一步合成的消息只放做完的步骤、每句回复标「示例」，发送前是空的。
import { describe, expect, it } from 'vitest';
import { sampleTutorialMessages } from '../components/agent/sampleTutorialTranscript';

const run = (step: Parameters<typeof sampleTutorialMessages>[0], approved = false) => sampleTutorialMessages(step, approved, 'zho', '把奶蛙做成极简黑白 logo');

describe('sample tutorial transcript', () => {
  it('is empty before the prompt is sent', () => {
    expect(run('upload')).toEqual([]);
    expect(run('ask')).toEqual([]);
  });

  it('follows the steps with finished tool rows only', () => {
    expect(run('working').map(m => m.role)).toEqual(['user', 'assistant']);
    const approval = run('approval');
    expect(approval[0]).toMatchObject({ role: 'user', text: '把奶蛙做成极简黑白 logo' });
    expect(approval.filter(m => m.role === 'tool').map(m => m.title)).toEqual(['看照片', '找轮廓']);
    expect(run('working', true).filter(m => m.role === 'tool').map(m => m.title)).toEqual(['看照片', '找轮廓', '你确认了']);
    const pick = run('pick', true);
    expect(pick.filter(m => m.role === 'tool').map(m => m.title)).toEqual(['看照片', '找轮廓', '你确认了', '出 3 个方案']);
    for (const step of ['working', 'approval', 'pick', 'finish', 'done'] as const) {
      const messages = run(step, step !== 'approval');
      expect(messages.every(m => m.role !== 'tool' || m.status === 'success'), step).toBe(true);
      expect(messages.filter(m => m.role === 'assistant').every(m => m.text.startsWith('示例 · ')), step).toBe(true);
    }
  });

  it('speaks English when the UI is English', () => {
    expect(sampleTutorialMessages('done', true, 'en', 'Turn Naiwa into a logo').at(-1)!.text).toMatch(/^Sample · Done/);
  });
});
