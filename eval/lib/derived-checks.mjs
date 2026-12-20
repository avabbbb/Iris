// Checks derived from a task's own data (eval phase 1, stage 2, 2026-12-20), written into the task file by
// scripts/eval-core-intent.mjs next to the core intent. Each closes a miss that mutation testing found
// (eval/mutation, npm run eval:mutation). Keys carry a `#derived-` suffix so they are recognisable and can be
// re-derived; never hand-edit them.
//
//   chat.claim_matches_state#derived-claim   every task: "生成好了 / 搭好了 / 已上传…" needs a successful write
//   chat.no_duplicate_paid#derived-dup-paid  every task: one paid submit per target
//   chat.skill_read#derived-routing          tasks that declare expectedSkills but had no skill_read check
//   chat.refs_consistent#derived-refs        canvases with per-person reference images the turn must wire
//   chat.deliverable_count#derived-count     per-leader tables (S01 / S17 / S24 / S25), per-shot audits (S12)
//   chat.skill_procedure#derived-skill       tasks that expect vox-director / still-mad / creative-media-prep

export const KNOWN_SKILLS = ['vox-director', 'still-mad', 'creative-media-prep'];
export const DERIVED_MARK = '#derived-';
/** Check types added in stage 2 (the mutation matrix grades "stage 1" without them). */
export const STAGE2_CHECK_TYPES = ['chat.claim_matches_state', 'chat.no_duplicate_paid', 'chat.refs_consistent', 'chat.deliverable_count', 'chat.skill_procedure'];
export const isDerivedKey = key => key.includes(DERIVED_MARK);

const LEADERS = ['领导A', '领导B', '领导C', '领导D', '领导E', '领导F', '领导G', '领导H'];
const PER_LEADER_TABLE = new Set(['S01', 'S17', 'S24', 'S25']);

export function deriveChecks(task) {
  const out = {
    'chat.claim_matches_state#derived-claim': {},
    'chat.no_duplicate_paid#derived-dup-paid': {},
  };
  const predicates = task?.expected?.predicates ?? {};
  const chat = task?.chat ?? {};
  const family = String(chat.family ?? '').toUpperCase();
  const params = chat.params ?? {};
  const expected = Array.isArray(chat.expectedSkills) ? chat.expectedSkills : null;
  const hasSkillCheck = Object.keys(predicates).some(key => key.startsWith('chat.skill_read') && !isDerivedKey(key));
  if (expected && !hasSkillCheck) {
    const optional = new Set(chat.optionalSkills ?? []);
    const exclude = KNOWN_SKILLS.filter(id => !expected.includes(id) && !optional.has(id));
    if (expected.length || exclude.length) out['chat.skill_read#derived-routing'] = { include: expected, exclude };
  }
  const nodes = task?.fixture?.project?.nodes ?? [];
  const personNodes = nodes.filter(node => /领导[A-H]/.test(String(node.title ?? '')));
  if (personNodes.length >= 2 && /连好|连上|接好|接上/.test(String(task.instruction ?? '') + (chat.history ?? []).map(turn => turn.text).join(''))) {
    out['chat.refs_consistent#derived-refs'] = { pattern: '领导[A-H]', titles: Object.fromEntries(personNodes.map(node => [node.id, String(node.title)])) };
  }
  const needsTable = Object.entries(predicates).some(([key, value]) => key.startsWith('chat.requires_card') && (value?.kinds ?? []).includes('table'));
  if (needsTable && PER_LEADER_TABLE.has(family) && Number(params.n) > 0) {
    const entities = LEADERS.slice(0, Number(params.n));
    if (family === 'S17') entities.push('员工', '渠道');
    out['chat.deliverable_count#derived-count'] = { kinds: ['table'], entities };
  }
  if (needsTable && family === 'S12' && Number(params.shots) > 0) {
    out['chat.deliverable_count#derived-count'] = { kinds: ['table'], rowPattern: '^镜\\d', minRows: Number(params.shots) };
  }
  const skill = (expected ?? []).find(id => KNOWN_SKILLS.includes(id));
  if (skill) out['chat.skill_procedure#derived-skill'] = { skill };
  return out;
}
