import { describe, expect, it } from 'vitest';
import {
  BOUND_USER_SKILL_TITLE,
  SKILL_CATALOG_DELTA_TITLE,
  boundUserSkillTurnBlock,
  formatSkillCatalogDelta,
  formatTurnDeltaEnvelope,
  onceInUserMessages,
} from '../services/promptCacheEngine';

// 2026-12-21 prefix-cache fix: a skill installed or a user skill bound mid-session must not touch the system
// prompt (DeepSeek renders tools after it, so one changed byte re-bills system + tools). These helpers carry the
// change in the trailing user message instead.

describe('formatSkillCatalogDelta', () => {
  const a = { id: 'alpha', description: 'A skill' };
  const b = { id: 'beta', description: 'B skill' };

  it('is empty when the catalog did not change', () => {
    expect(formatSkillCatalogDelta([a, b], [b, a])).toBe('');
  });

  it('lists added skills with their description and removed ones by id', () => {
    const text = formatSkillCatalogDelta([a], [b]);
    expect(text.startsWith(SKILL_CATALOG_DELTA_TITLE)).toBe(true);
    expect(text).toContain('+ beta：B skill');
    expect(text).toContain('- alpha');
  });

  it('is deterministic (sorted), so the same change yields the same bytes', () => {
    const c = { id: 'gamma', description: 'C' };
    expect(formatSkillCatalogDelta([], [c, b])).toBe(formatSkillCatalogDelta([], [b, c]));
  });
});

describe('boundUserSkillTurnBlock', () => {
  const skill = '# 我的海报规范\n主色 #FF6A00';

  it('injects the skill once with a version marker', () => {
    const block = boundUserSkillTurnBlock(skill, []);
    expect(block).toContain(BOUND_USER_SKILL_TITLE);
    expect(block).toContain('主色 #FF6A00');
  });

  it('returns empty once that version is already in a user message', () => {
    const block = boundUserSkillTurnBlock(skill, []);
    const messages = [{ role: 'user', content: [{ type: 'text', text: block }] }, { role: 'assistant', content: 'ok' }];
    expect(boundUserSkillTurnBlock(skill, messages)).toBe('');
  });

  it('re-injects when the skill text changes or after the old injection is gone', () => {
    const block = boundUserSkillTurnBlock(skill, []);
    const messages = [{ role: 'user', content: block }];
    expect(boundUserSkillTurnBlock(`${skill}\n新增一条`, messages)).not.toBe('');
    expect(boundUserSkillTurnBlock(skill, [{ role: 'user', content: '压缩摘要' }])).not.toBe('');
  });

  it('ignores the marker in assistant messages', () => {
    const block = boundUserSkillTurnBlock(skill, []);
    expect(boundUserSkillTurnBlock(skill, [{ role: 'assistant', content: block }])).not.toBe('');
  });

  it('is empty when nothing is bound', () => {
    expect(boundUserSkillTurnBlock('', [])).toBe('');
  });
});

describe('formatTurnDeltaEnvelope with the new fields', () => {
  it('carries the catalog delta and the bound skill inside <iris_turn_context>', () => {
    const text = formatTurnDeltaEnvelope({ skillCatalogDelta: `${SKILL_CATALOG_DELTA_TITLE} x`, boundUserSkill: `${BOUND_USER_SKILL_TITLE} y` });
    expect(text.startsWith('<iris_turn_context>')).toBe(true);
    expect(text).toContain(SKILL_CATALOG_DELTA_TITLE);
    expect(text).toContain(BOUND_USER_SKILL_TITLE);
  });

  it('stays empty with nothing to say', () => {
    expect(formatTurnDeltaEnvelope({})).toBe('');
  });
});

describe('onceInUserMessages', () => {
  it('sends a notice once, then stays quiet while it is in context', () => {
    const notice = `${SKILL_CATALOG_DELTA_TITLE} 会话开始后技能目录有变化\n+ beta：B`;
    expect(onceInUserMessages(notice, [])).toBe(notice);
    expect(onceInUserMessages(notice, [{ role: 'user', content: [{ type: 'text', text: `<iris_turn_context>\n${notice}\n</iris_turn_context>\n\n做海报` }] }])).toBe('');
    expect(onceInUserMessages(notice, [{ role: 'assistant', content: notice }])).toBe(notice);
    expect(onceInUserMessages('', [])).toBe('');
  });
});
