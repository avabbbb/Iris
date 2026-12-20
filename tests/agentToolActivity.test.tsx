// 守卫（2026-12-14，用户「你看看 codex 是咋样的」）：工具调用按 Codex 写法呈现——一组一行汇总、一行一个「动词 对象」、
// 输出默认收起且只给 ≤5 行等宽预览；技能读取写「使用技能 X」，不把 SKILL.md 原文 / frontmatter 摊进对话。
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AgentToolSteps } from '../components/agent/AgentToolSteps';
import { describeToolActivity, toolActivityHeadline, toolOutputPreview } from '../components/agent/agentToolSummary';
import type { WorkflowAgentDisplayMessage } from '../components/workflow/WorkflowAgentMessages';

const text = (value: string) => ({ content: [{ type: 'text', text: value }] });

describe('Codex-style tool activity', () => {
  it('verb + target per call, from real args / results only', () => {
    expect(describeToolActivity({ toolName: 'iris_skill_read', args: { id: 'vox-director', forced: true }, result: text('【技能 vox-director · SKILL.md】\n# x'), status: 'success', title: '读取技能' }))
      .toEqual({ kind: 'skill', verb: '使用技能', target: 'vox-director' });
    expect(describeToolActivity({ toolName: 'iris_skill_read', result: text('【技能 still-mad · references/a.md】\n已读过（…）'), status: 'success' }).target)
      .toBe('still-mad · references/a.md（已读过）');
    expect(describeToolActivity({ toolName: 'iris_web_search', args: { query: '雨夜 海报 参考' }, status: 'success', title: '联网搜索' }))
      .toEqual({ kind: 'explore', verb: '联网搜索', target: '雨夜 海报 参考' });
    expect(describeToolActivity({ toolName: 'iris_workflow_apply', args: { operations: [1, 2, 3] }, status: 'success', title: '修改画布' }))
      .toEqual({ kind: 'edit', verb: '修改画布', target: '3 项修改' });
    expect(describeToolActivity({ toolName: 'iris_generate', args: { type: 'image', title: '镜头 1 · 雨夜街头' }, status: 'success', title: '生成' }))
      .toEqual({ kind: 'run', verb: '生成图片', target: '镜头 1 · 雨夜街头' });
    expect(describeToolActivity({ toolName: 'iris_canvas_summary', result: text('{"nodeCount":3,"nodes":[]}'), status: 'success', title: '读取画布概要' }))
      .toEqual({ kind: 'explore', verb: '读取画布概要', target: '3 个节点' });
    // 未登记工具：用面板标题当动词，JSON 结果不进对象。
    expect(describeToolActivity({ toolName: 'plugin_x', result: text('{"a":1}'), status: 'success', title: 'plugin_x' }))
      .toEqual({ kind: 'run', verb: 'plugin_x', target: '' });
    expect(describeToolActivity({ toolName: 'iris_skill_read', args: { id: 'v' }, status: 'success', language: 'en' }).verb).toBe('Used skill');
  });

  it('one summary line per group (Codex desktop: "Explored 2 files, 2 searches")', () => {
    const skill = { kind: 'skill' as const, verb: '使用技能', target: 'vox', status: 'success' as const };
    const look = { kind: 'explore' as const, verb: '读取画布', target: '', status: 'success' as const };
    const run = { kind: 'run' as const, verb: '运行生成', target: '', status: 'error' as const };
    expect(toolActivityHeadline([skill])).toBe('使用技能 vox');
    expect(toolActivityHeadline([skill, look, look])).toBe('使用了 1 个技能，已浏览 2 项');
    expect(toolActivityHeadline([look, run])).toBe('已浏览 1 项，已执行 1 项（1 个失败）');
    expect(toolActivityHeadline([look, { ...look, status: 'pending' }])).toBe('已浏览 2 项（已中断）');
    expect(toolActivityHeadline([skill, look], 'en')).toBe('Used 1 skill, explored 1');
  });

  it('output preview: ≤5 lines + omitted count, skill header stripped, JSON pretty-printed and sanitized', () => {
    const many = Array.from({ length: 9 }, (_, i) => `line ${i + 1}`).join('\n');
    expect(toolOutputPreview('x', text(many), 'success')).toEqual({ lines: ['line 1', 'line 2', 'line 3', 'line 4', 'line 5'], omitted: 4 });
    expect(toolOutputPreview('iris_skill_read', text('【技能 v · SKILL.md】\n# V'), 'success')).toEqual({ lines: ['# V'], omitted: 0 });
    expect(toolOutputPreview('x', text('{"a":1}'), 'success').lines).toEqual(['{', '  "a": 1', '}']);
    expect(toolOutputPreview('x', undefined, 'pending')).toEqual({ lines: [], omitted: 0 });
    expect(toolOutputPreview('x', text('x'.repeat(400)), 'success').lines[0].length).toBe(160);
  });

  it('a card restored from a snapshot (no args / detail, result only in text) still reads 「使用技能 X」, not a bare tool name', () => {
    const restored: WorkflowAgentDisplayMessage = {
      id: 'entry-1', role: 'tool', toolName: 'iris_skill_read', title: '读取技能', status: 'success',
      text: '【技能 vox-director · SKILL.md】\n---\nname: vox-director\n---',
    };
    render(<AgentToolSteps tools={[restored]} running={false} />);
    expect(screen.getByTestId('agent-steps-canvas-receipt')).toHaveTextContent('使用技能 vox-director');
    fireEvent.click(screen.getByTestId('agent-steps-receipt'));
    expect(screen.getByTestId('agent-skill-content').textContent).toBe('---\nname: vox-director\n---');
  });

  // 2026-12-14（用户批准）：单调用组的收据与展开后那一行是同一句——折成一层。
  describe('a single-call group is ONE row', () => {
    const skill: WorkflowAgentDisplayMessage = {
      id: 'tool-s1', role: 'tool', title: '读取技能', toolName: 'iris_skill_read', status: 'success', startedAt: 1000, endedAt: 1100,
      args: { id: 'vox-director' }, text: '读取技能',
      detail: text('【技能 vox-director · SKILL.md】\n' + Array.from({ length: 8 }, (_, i) => `l${i + 1}`).join('\n')),
    };

    it('the headline is the call\'s verb + target; one click opens its output (5 lines + 另有 N 行 + 原始数据), no intermediate row or left rule', () => {
      render(<AgentToolSteps tools={[skill]} running={false} />);
      const group = screen.getByTestId('agent-tool-steps');
      expect(group).toHaveAttribute('data-single');
      // 画布会话卡的跳转仍能落到这次调用上。
      expect(group).toHaveAttribute('data-message-id', 'tool-s1');
      expect(group).toHaveAttribute('data-tool-call-id', 's1');
      const receipt = screen.getByTestId('agent-steps-receipt');
      expect(receipt.querySelector('.agent-steps__count')?.textContent).toBe('使用技能 vox-director');
      expect(receipt).toHaveAttribute('aria-expanded', 'false');
      expect(group.querySelector('.agent-steps__list')).toBeNull();
      expect(screen.queryByTestId('agent-act-output')).toBeNull();
      fireEvent.click(receipt);
      expect(receipt).toHaveAttribute('aria-expanded', 'true');
      expect(screen.queryByTestId('agent-act-row')).toBeNull();
      expect(screen.queryByTestId('agent-tool-card')).toBeNull();
      expect(group.querySelector('.agent-steps__list')).toBeNull();
      const out = screen.getByTestId('agent-act-output');
      expect(receipt).toHaveAttribute('aria-controls', out.id);
      expect(out.querySelector('pre')?.textContent).toBe('l1\nl2\nl3\nl4\nl5');
      expect(screen.getByText('… 另有 3 行')).toBeInTheDocument();
      expect(out.querySelector('.agent-act__raw summary')?.textContent).toBe('原始数据');
      // 「使用技能 vox-director」整组只出现一次。
      expect(group.textContent!.split('使用技能').length - 1).toBe(1);
      fireEvent.click(receipt);
      expect(screen.queryByTestId('agent-act-output')).toBeNull();
    });

    it('failed / interrupted single calls keep their mark in the one row', () => {
      const { rerender } = render(<AgentToolSteps tools={[{ ...skill, status: 'error', detail: text('目录不存在') }]} running={false} />);
      expect(screen.getByTestId('agent-steps-receipt').querySelector('.agent-steps__count')?.textContent).toMatch(/（1 个失败）$/);
      expect(screen.getByTestId('agent-steps-receipt').querySelector('.agent-steps__state i')).not.toBeNull();
      fireEvent.click(screen.getByTestId('agent-steps-receipt'));
      expect(screen.getByTestId('agent-act-output').querySelector('pre')?.textContent).toBe('目录不存在');
      rerender(<AgentToolSteps tools={[{ ...skill, id: 'tool-p', status: 'pending', endedAt: undefined, detail: undefined }]} running={false} />);
      expect(screen.getByTestId('agent-steps-receipt').querySelector('.agent-steps__count')?.textContent).toMatch(/（已中断）$/);
    });

    it('thumbnails of a single call show once it is opened, above the output', () => {
      const view: WorkflowAgentDisplayMessage = {
        id: 'tool-v', role: 'tool', title: '查看画面', toolName: 'iris_workflow_media_view', status: 'success', startedAt: 1000, endedAt: 1200,
        args: { nodeIds: ['n1'] }, text: '查看画面',
        detail: { content: [{ type: 'text', text: '图片1' }, { type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' }] },
      };
      render(<AgentToolSteps tools={[view]} running={false} />);
      expect(screen.queryByTestId('agent-act-thumbs')).toBeNull();
      fireEvent.click(screen.getByTestId('agent-steps-receipt'));
      const thumbs = screen.getByTestId('agent-act-thumbs');
      expect(thumbs.querySelectorAll('img')).toHaveLength(1);
      expect(thumbs.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=');
      expect(thumbs.nextElementSibling).toHaveAttribute('data-testid', 'agent-act-output');
    });

    it('a folded-in thought sits above as its own flat row; multi-call groups keep two levels; the live card is unchanged', () => {
      const { rerender } = render(<AgentToolSteps tools={[skill]} running={false} thought={{ text: '先读技能。', ms: 1500 }} />);
      const flat = document.querySelector('.agent-steps__list[data-flat]')!;
      expect(flat).not.toHaveAttribute('hidden');
      expect(within(flat as HTMLElement).getByTestId('agent-step-thought')).toHaveTextContent('已思考 2s');
      expect(flat.nextElementSibling).toBe(screen.getByTestId('agent-steps-receipt'));
      const second = { ...skill, id: 'tool-s2', args: { id: 'still-mad' }, detail: text('【技能 still-mad · SKILL.md】\n# S') };
      rerender(<AgentToolSteps tools={[skill, second]} running={false} />);
      expect(screen.getByTestId('agent-tool-steps')).not.toHaveAttribute('data-single');
      fireEvent.click(screen.getByTestId('agent-steps-receipt'));
      expect(screen.queryByTestId('agent-act-output')).toBeNull();
      expect(screen.getAllByTestId('agent-act-row')).toHaveLength(2);
      rerender(<AgentToolSteps tools={[{ ...skill, status: 'pending', endedAt: undefined, detail: skill.args }]} running />);
      expect(screen.getByTestId('agent-tool-steps')).toHaveAttribute('data-live-card');
      expect(screen.getByTestId('agent-tool-steps')).not.toHaveAttribute('data-single');
      expect(screen.queryByTestId('agent-steps-receipt')).toBeNull();
    });
  });
});
