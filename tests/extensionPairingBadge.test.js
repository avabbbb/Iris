// 守卫（2026-12-15）：有网页画布在「请求连接」时插件图标挂待批准数；批准 / 拒绝后消失；导入进度优先。不自动批准。
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { actionBadgeFor, countPendingPairings, setBridgeBadgeState, setPendingPairingBadge } from '../extension/background/action-badge.js';

const read = file => readFileSync(path.resolve(process.cwd(), file), 'utf8');

function fakeAction() {
  return {
    setBadgeText: vi.fn(async () => {}),
    setBadgeBackgroundColor: vi.fn(async () => {}),
    setBadgeTextColor: vi.fn(async () => {}),
    setTitle: vi.fn(async () => {}),
  };
}

describe('extension pairing badge', () => {
  it('counts only pending pairings', () => {
    expect(countPendingPairings({ a: { status: 'pending' }, b: { status: 'approved' }, c: { status: 'pending' } })).toBe(2);
    expect(countPendingPairings(undefined)).toBe(0);
  });

  it('shows the pending count, lets import progress win, and clears once approved or rejected', async () => {
    expect(actionBadgeFor('', 1)).toMatchObject({ text: '1', pairing: true });
    expect(actionBadgeFor('error', 1)).toMatchObject({ text: '!', pairing: false });
    expect(actionBadgeFor('', 12).text).toBe('9+');
    const action = fakeAction();
    await setBridgeBadgeState('', action);
    await setPendingPairingBadge({ 'https://iris.avabbbb.com': { status: 'pending' } }, action);
    expect(action.setBadgeText).toHaveBeenLastCalledWith({ text: '1' });
    await setPendingPairingBadge({ 'https://iris.avabbbb.com': { status: 'approved' } }, action);
    expect(action.setBadgeText).toHaveBeenLastCalledWith({ text: '' });
    await setPendingPairingBadge({ 'https://iris.avabbbb.com': { status: 'pending' } }, action);
    await setPendingPairingBadge({}, action);
    expect(action.setBadgeText).toHaveBeenLastCalledWith({ text: '' });
  });

  it('is wired into the bridge and service worker, and never auto-approves', () => {
    const bridge = read('extension/background/web-bridge.js');
    expect(bridge).toMatch(/setPendingPairingBadge\(after\)/);
    expect(bridge).not.toMatch(/setPairingStatus\(origin, 'approved'/);
    expect(read('extension/background/service-worker.js')).toMatch(/setBridgeBadgeState\(state\)/);
  });

  it('popup copy says the canvas requests automatically and you click Allow here', () => {
    const zh = JSON.parse(read('extension/_locales/zh_CN/messages.json'));
    const en = JSON.parse(read('extension/_locales/en/messages.json'));
    expect(zh.canvas_none.message).toContain('自动请求连接');
    expect(zh.canvas_none.message).toContain('允许');
    expect(zh.canvas_none.message).not.toContain('设置 → 安全');
    expect(en.canvas_none.message).toMatch(/automatically/);
    expect(en.canvas_none.message).toMatch(/Allow/);
    expect(zh.action_title_pairing.message).toBeTruthy();
    expect(en.action_title_pairing.message).toBeTruthy();
    expect(JSON.parse(read('extension/manifest.json')).version).toBe('1.10.0');
  });
});
