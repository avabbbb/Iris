import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAgentThreadFeedStore } from '../components/agent/agentThreadFeedStore';

describe('agent thread feed store', () => {
  beforeEach(() => useAgentThreadFeedStore.getState().clear('p1'));

  it('does not notify subscribers when the same content is published with new array references (React #185 loop)', () => {
    const listener = vi.fn();
    const unsubscribe = useAgentThreadFeedStore.subscribe(listener);
    const publish = () => useAgentThreadFeedStore.getState().publish({
      projectId: 'p1',
      sessionId: 's1',
      subagents: [],
      queue: [{ id: 'q1', kind: 'text', text: 'hi' }],
    });
    publish();
    expect(listener).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 60; i += 1) publish();
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('still publishes real changes', () => {
    const store = useAgentThreadFeedStore.getState();
    store.publish({ projectId: 'p1', sessionId: 's1', subagents: [], queue: [] });
    store.publish({ projectId: 'p1', sessionId: 's1', subagents: [], queue: [{ id: 'q2', kind: 'text', text: 'next' }] });
    expect(useAgentThreadFeedStore.getState().queue.map(item => item.id)).toEqual(['q2']);
    store.publish({ projectId: 'p1', sessionId: 's2', subagents: [], queue: [{ id: 'q2', kind: 'text', text: 'next' }] });
    expect(useAgentThreadFeedStore.getState().sessionId).toBe('s2');
  });
});
