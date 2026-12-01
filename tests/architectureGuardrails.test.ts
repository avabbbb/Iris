// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { auditArchitecture, MAX_LEGACY_SERVICES_TO_COMPONENT_TS } from '../scripts/check-architecture.mjs';
import { WORKFLOW_READ_COMMAND_LIST } from '../tools/iris/link/protocol.js';
import { WEB_LINK_READ_COMMANDS } from '../tools/iris/link/web-workspace.js';
import { WORKFLOW_READ_COMMANDS } from '../services/workflowDispatcher';
import { toolApprovalFor } from '../services/agentToolPolicy';

describe('architecture guardrails (anti-entropy CI gate)', () => {
  const report = auditArchitecture();

  it('maintains a 100% acyclic dependency graph across all app source modules', () => {
    expect(report.cycles).toEqual([]);
  });

  it('enforces zero forbidden cross-layer imports (types, utils, stores, hooks, services->TSX)', () => {
    expect(report.forbiddenLayerViolations).toEqual([]);
  });

  it('prevents legacy services -> components/*.ts coupling from growing past the ratchet ceiling', () => {
    expect(report.legacyServicesToComponentTsCount).toBeLessThanOrEqual(MAX_LEGACY_SERVICES_TO_COMPONENT_TS);
  });

  it('keeps styles/ strictly dark-only with zero light-theme regressions', () => {
    expect(report.lightThemeStyleViolations).toEqual([]);
  });

  it('enforces Single Source of Truth parity across read-only workflow commands and Tool Policy', () => {
    expect([...WORKFLOW_READ_COMMANDS].sort()).toEqual([...WORKFLOW_READ_COMMAND_LIST].sort());
    expect([...WEB_LINK_READ_COMMANDS].sort()).toEqual(['provider.status', ...WORKFLOW_READ_COMMAND_LIST].sort());

    for (const command of WORKFLOW_READ_COMMAND_LIST) {
      expect(toolApprovalFor(command).tier, `${command} must be read tier`).toBe('read');
    }
    expect(toolApprovalFor('workflow.media.view').tier).toBe('read');
    expect(toolApprovalFor('agent.task.get').tier).toBe('read');
    expect(toolApprovalFor('workflow.history', { action: 'list_snapshots' }).tier).toBe('read');
    expect(toolApprovalFor('workflow.history', { action: 'undo' }).tier).toBe('write');

    // Safety hard gates remain strictly enforced.
    expect(toolApprovalFor('workflow.node.run')).toMatchObject({ tier: 'exec', override: true, hardGate: 'spend' });
    expect(toolApprovalFor('workflow.node.delete')).toMatchObject({ tier: 'exec', override: true, hardGate: 'delete' });
    expect(toolApprovalFor('workflow.apply', { operations: [{ type: 'delete_nodes', ids: ['n1'] }] }))
      .toMatchObject({ tier: 'exec', override: true, hardGate: 'delete' });
  });
});
