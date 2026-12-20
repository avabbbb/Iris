import { describe, expect, it } from 'vitest';
import { disambiguateLabels, hasMentionToken, insertMentionText, insertMentionToken, mentionQueryBeforeCaret, mentionsInTextOrder, mentionTokenBeforeCaret, removeMentionToken, renameMentionToken } from '../components/agent/agentInlineMentions';
import { turnSkillsContextBlock, userTurnSkills } from '../components/agent/agentMessageRefs';
import { displayUserTurnText } from '../components/agent/agentTurnText';
import { mergeDrafts } from '../components/agent/agentInputQueue';
import { turnSkillsBlock, userSkillAttachment } from '../services/userSkillContext';

describe('agent inline @ mentions', () => {
  it('numbers duplicate labels and leaves unique ones alone', () => {
    const out = disambiguateLabels([{ label: '图片' }, { label: '主视频' }, { label: '图片' }, { label: '图片1' }]);
    expect(out.map(item => item.label)).toEqual(['图片2', '主视频', '图片3', '图片1']);
  });

  it('finds the @ query before the caret, not only at the end', () => {
    expect(mentionQueryBeforeCaret('把@图 换成夜景', 3)).toEqual({ start: 1, query: '图' });
    expect(mentionQueryBeforeCaret('把@图 换成夜景')).toBeNull();
    expect(mentionQueryBeforeCaret('参考 @主')).toEqual({ start: 3, query: '主' });
  });

  it('inserts the token with one trailing space and returns the caret after it', () => {
    expect(insertMentionToken('把@图 换', 1, 3, '图片1')).toEqual({ text: '把@图片1 换', caret: 5 });
    expect(insertMentionToken('参考 @主', 3, 5, '主视频')).toEqual({ text: '参考 @主视频 ', caret: 8 });
  });

  it('treats @图片1 and @图片10 as different tokens', () => {
    const labels = ['图片1', '图片10'];
    expect(hasMentionToken('看 @图片10', '图片1', labels)).toBe(false);
    expect(hasMentionToken('看 @图片10 和 @图片1', '图片1', labels)).toBe(true);
    expect(mentionTokenBeforeCaret('看 @图片10', 7, labels)).toEqual({ start: 2, end: 7 });
    expect(mentionTokenBeforeCaret('看 @图片10 ', 8, labels)).toBeNull();
    expect(removeMentionToken('@图片10 和 @图片1 换色', '图片1', labels)).toBe('@图片10 和 换色');
    expect(renameMentionToken('@图片10 @图片1', '图片1', '角色', labels)).toBe('@图片10 @角色');
  });

  it('@ 技能：每个还在正文里的 token 都生效，按正文顺序、去重；删掉 token 的不算（oh-my-pi #12535）', () => {
    const vox = { id: 'community.vox-director', label: 'VOX Skill' };
    const board = { id: 'user-storyboard', label: '分镜助手' };
    // 选择顺序是 VOX → 分镜，但正文里分镜在前：按正文顺序。
    const text = '使用 @分镜助手 技能 再 使用 @VOX Skill 技能 最后再按 @分镜助手 检查';
    expect(mentionsInTextOrder(text, [vox, board], [], item => item.id)).toEqual([board, vox]);
    // 同一个技能被选了两次：只算一次。
    expect(mentionsInTextOrder(text, [vox, board, vox], [], item => item.id)).toEqual([board, vox]);
    // token 被删掉的不再带上。
    expect(mentionsInTextOrder(removeMentionToken(text, 'VOX Skill'), [vox, board], [], item => item.id)).toEqual([board]);
    // 前缀遮挡：@技能A10 不算 @技能A1。
    expect(mentionsInTextOrder('@技能A10 好', [{ id: 'a1', label: '技能A1' }], ['技能A1', '技能A10'])).toEqual([]);
  });

  it('选第二个技能是追加：插入不再去掉前一个技能的 token', () => {
    const first = insertMentionText('', 0, 0, '使用 @VOX Skill 技能 ');
    const second = insertMentionText(first.text, first.text.length, first.text.length, '使用 @分镜助手 技能 ');
    expect(second.text).toBe('使用 @VOX Skill 技能 使用 @分镜助手 技能 ');
  });

  it('本轮技能段：写进请求、气泡里还原成技能胶囊、显示文本里去掉技能原文与清单', () => {
    const skills = [{ id: 'user-storyboard', label: '分镜助手' }, { id: 'community.vox-director', label: 'VOX Skill' }];
    const block = turnSkillsContextBlock(skills);
    expect(block).toBe('本轮技能：\n- @分镜助手（skillId=user-storyboard）\n- @VOX Skill（skillId=community.vox-director）');
    expect(turnSkillsContextBlock([])).toBe('');
    const body = turnSkillsBlock([userSkillAttachment({ id: 'user-storyboard', name: '分镜助手', slug: 's', description: '', prompt: '每个镜头写景别。\n\n第二段说明。', createdAt: '' })], [{ id: 'user-storyboard', name: '分镜助手', slug: 's', description: '', prompt: '每个镜头写景别。\n\n第二段说明。', createdAt: '' }]);
    expect(body).toContain('每个镜头写景别。');
    const stored = `<iris_turn_context>\n[本轮指定技能] user-storyboard\n</iris_turn_context>\n\n${body}\n\n使用 @分镜助手 技能 拆一下\n\n${block}`;
    expect(userTurnSkills(stored)).toEqual(skills);
    expect(displayUserTurnText(stored)).toBe('使用 @分镜助手 技能 拆一下');
  });

  it('合并草稿（取回排队消息编辑）保留各自 @ 的技能并去重', () => {
    const a = { text: 'A', quote: null, references: [], attachments: [], skills: [{ id: 's1', label: '技能一' }] };
    const b = { text: 'B', quote: null, references: [], attachments: [], skills: [{ id: 's1', label: '技能一' }, { id: 's2', label: '技能二' }] };
    expect(mergeDrafts([a], b).skills).toEqual([{ id: 's1', label: '技能一' }, { id: 's2', label: '技能二' }]);
    expect(mergeDrafts([{ ...a, skills: undefined }], { ...b, skills: undefined })).not.toHaveProperty('skills');
  });
});
