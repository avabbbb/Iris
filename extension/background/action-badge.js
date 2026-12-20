// 插件图标上的角标：导入 / 反推的进度（… ✓ !）优先；没有进度时，若有网页画布在「请求连接」，显示待批准数（2026-12-15）。
// 配对仍要用户在弹窗里点「允许」，这里只负责提醒，不自动批准。
const MINT = '#3ad9c9';
const CORAL = '#e8615a';

let bridgeState = '';
let pendingPairings = 0;

/** 存储里的配对表 → 处于 pending 的画布数。 */
export function countPendingPairings(pairings) {
  if (!pairings || typeof pairings !== 'object') return 0;
  return Object.values(pairings).filter(entry => entry && entry.status === 'pending').length;
}

/** 当前该显示的角标（纯函数，便于测试）。 */
export function actionBadgeFor(state, pending) {
  const progress = state === 'importing' || state === 'connecting' ? '…' : state === 'error' ? '!' : state === 'imported' ? '✓' : '';
  if (progress) return { text: progress, color: state === 'error' ? CORAL : MINT, textColor: state === 'error' ? '#ffffff' : '#0a0a0b', pairing: false };
  if (pending > 0) return { text: pending > 9 ? '9+' : String(pending), color: MINT, textColor: '#0a0a0b', pairing: true };
  return { text: '', color: MINT, textColor: '#0a0a0b', pairing: false };
}

async function applyBadge(action = globalThis.chrome?.action) {
  if (!action?.setBadgeText) return;
  const badge = actionBadgeFor(bridgeState, pendingPairings);
  await action.setBadgeText({ text: badge.text });
  if (badge.text) {
    await action.setBadgeBackgroundColor?.({ color: badge.color });
    await action.setBadgeTextColor?.({ color: badge.textColor })?.catch?.(() => {});
  }
  const title = badge.pairing ? globalThis.chrome?.i18n?.getMessage?.('action_title_pairing') : '';
  await action.setTitle?.({ title: title || globalThis.chrome?.i18n?.getMessage?.('action_title') || '' })?.catch?.(() => {});
}

/** 导入 / 反推状态变化（service-worker 的 setBridgeStatus 调用）。 */
export function setBridgeBadgeState(state, action) {
  bridgeState = state || '';
  return applyBadge(action);
}

/** 配对表变化：重新数 pending。 */
export function setPendingPairingBadge(pairings, action) {
  pendingPairings = countPendingPairings(pairings);
  return applyBadge(action);
}
