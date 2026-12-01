/**
 * Shared Live Bridge Heartbeat & Bounded Action Poller for Studio Host Panels
 * (DaVinci Resolve Workflow Integration & Adobe After Effects CEP / Premiere / Photoshop).
 *
 * Zero-dependency UMD/ESM-safe helper that connects an official host plugin panel directly to
 * the local authenticated Iris Bridge (`agent/index.js`), enabling Iris Web (`https://iris.avabbbb.com`)
 * to read live Resolve / AE context and dispatch bounded allowlisted actions without a heavy EXE.
 */

export function createStudioBridgeConnector(options) {
  const host = String(options.host || '').trim();
  const bridgeUrl = String(options.bridgeUrl || '').replace(/\/+$/, '');
  const token = String(options.token || '').trim();
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const heartbeatIntervalMs = Math.max(2000, Number(options.heartbeatIntervalMs) || 10000);
  const pollIntervalMs = Math.max(300, Number(options.pollIntervalMs) || 1200);
  const readContext = options.readContext;
  const actionHandlers = options.actionHandlers || {};

  let running = false;
  let hbTimer = null;
  let pollTimer = null;
  let inFlightPoll = false;

  const headers = (hasBody = false) => ({
    'x-iris-agent-token': token,
    'x-flovart-agent-token': token,
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
  });

  async function sendHeartbeatOnce() {
    const ctx = await readContext();
    const res = await fetchImpl(`${bridgeUrl}/studio-hosts/heartbeat`, {
      method: 'POST',
      headers: headers(true),
      body: JSON.stringify({
        host,
        status: ctx?.documentId ? 'online' : 'no_document',
        ...ctx,
      }),
    });
    return res.json();
  }

  async function pollAndExecuteOnce() {
    if (inFlightPoll) return [];
    inFlightPoll = true;
    const completed = [];
    try {
      const res = await fetchImpl(`${bridgeUrl}/studio-hosts/actions/poll?host=${encodeURIComponent(host)}`, {
        method: 'GET',
        headers: headers(false),
      });
      if (!res.ok) return [];
      const body = await res.json();
      const actions = Array.isArray(body?.actions) ? body.actions : [];

      for (const action of actions) {
        const handler = actionHandlers[action.action];
        try {
          if (action.action === 'refresh_context') {
            const fresh = await readContext();
            await fetchImpl(`${bridgeUrl}/studio-hosts/actions/${action.actionId}/complete`, {
              method: 'POST',
              headers: headers(true),
              body: JSON.stringify({
                status: 'confirmed',
                result: { refreshed: true },
                updatedContext: { host, status: fresh?.documentId ? 'online' : 'no_document', ...fresh },
              }),
            });
            completed.push({ actionId: action.actionId, status: 'confirmed' });
          } else if (typeof handler === 'function') {
            const out = await handler(action.payload || {}, action);
            const fresh = await readContext().catch(() => null);
            await fetchImpl(`${bridgeUrl}/studio-hosts/actions/${action.actionId}/complete`, {
              method: 'POST',
              headers: headers(true),
              body: JSON.stringify({
                status: 'confirmed',
                result: out && typeof out === 'object' ? out : { ok: true },
                ...(fresh ? { updatedContext: { host, status: fresh?.documentId ? 'online' : 'no_document', ...fresh } } : {}),
              }),
            });
            completed.push({ actionId: action.actionId, status: 'confirmed' });
          } else {
            await fetchImpl(`${bridgeUrl}/studio-hosts/actions/${action.actionId}/complete`, {
              method: 'POST',
              headers: headers(true),
              body: JSON.stringify({
                status: 'rejected',
                error: { code: 'HANDLER_UNAVAILABLE', message: `宿主面板 ${host} 尚未挂载动作处理器：${action.action}` },
              }),
            });
            completed.push({ actionId: action.actionId, status: 'rejected' });
          }
        } catch (err) {
          await fetchImpl(`${bridgeUrl}/studio-hosts/actions/${action.actionId}/complete`, {
            method: 'POST',
            headers: headers(true),
            body: JSON.stringify({
              status: 'rejected',
              error: { code: 'HOST_EXECUTION_ERROR', message: err instanceof Error ? err.message : String(err) },
            }),
          }).catch(() => undefined);
          completed.push({ actionId: action.actionId, status: 'rejected' });
        }
      }
      return completed;
    } finally {
      inFlightPoll = false;
    }
  }

  async function start() {
    if (running) return;
    running = true;
    await sendHeartbeatOnce().catch(() => undefined);
    hbTimer = setInterval(() => { void sendHeartbeatOnce().catch(() => undefined); }, heartbeatIntervalMs);
    pollTimer = setInterval(() => { void pollAndExecuteOnce().catch(() => undefined); }, pollIntervalMs);
  }

  async function stop() {
    running = false;
    if (hbTimer) { clearInterval(hbTimer); hbTimer = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    await fetchImpl(`${bridgeUrl}/studio-hosts/disconnect`, {
      method: 'POST',
      headers: headers(true),
      body: JSON.stringify({ host }),
    }).catch(() => undefined);
  }

  return {
    start,
    stop,
    sendHeartbeatOnce,
    pollAndExecuteOnce,
  };
}
