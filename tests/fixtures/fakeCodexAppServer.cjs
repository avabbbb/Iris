// 假的 `codex app-server`：按 openai/codex app-server-protocol v2 的形状回 initialize / thread/list / thread/read。
// FAKE_MODE=hang 时 initialize 也不回（测超时）；记录收到的每条消息到 FAKE_LOG。
const fs = require('fs');
const mode = process.env.FAKE_MODE || '';
const log = process.env.FAKE_LOG;
let buf = '';
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const threads = [
  { id: '019b0000-aaaa-7000-8000-000000000001', sessionId: 's1', preview: '帮我把分镜整理成表格', cwd: '/work/film', model: 'gpt-5.5', createdAt: 1765600000, updatedAt: 1765603600, status: { type: 'notLoaded' }, parentThreadId: null, turns: [] },
  { id: '019b0000-bbbb-7000-8000-000000000002', sessionId: 's2', preview: 'x'.repeat(500), cwd: '/work/other', model: null, createdAt: 1765500000, updatedAt: 1765500100, status: { type: 'idle' }, parentThreadId: null, turns: [] },
];
process.stdin.on('data', (chunk) => {
  buf += chunk.toString();
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (log) fs.appendFileSync(log, line + '\n');
    if (mode === 'hang') continue;
    if (msg.method === 'initialize') { out({ id: msg.id, result: { userAgent: 'fake/0' } }); out({ method: 'account/updated', params: {} }); continue; }
    if (msg.method === 'thread/list') { out({ id: msg.id, result: { data: threads, nextCursor: 'c2', backwardsCursor: null } }); continue; }
    if (msg.method === 'thread/read') {
      const t = threads.find(x => x.id === msg.params.threadId);
      if (!t) { out({ id: msg.id, error: { code: -32600, message: 'thread not found: ' + msg.params.threadId } }); continue; }
      const turns = [];
      for (let n = 0; n < 25; n++) {
        turns.push({ id: 't' + n, items: [
          { type: 'userMessage', id: 'u' + n, content: [{ type: 'text', text: '第 ' + n + ' 句' + (n === 23 ? '\n\n[Iris Workspace Context] Read `.iris/runs/r/context.json` for project lineage.' : ''), textElements: [] }, { type: 'image', url: 'x' }] },
          { type: 'commandExecution', id: 'c' + n, command: 'ls', aggregatedOutput: 'secret-ish output' },
          { type: 'agentMessage', id: 'a' + n, text: n === 24 ? 'y'.repeat(3000) : '好的 ' + n },
        ] });
      }
      out({ id: msg.id, result: { thread: { ...t, turns } } });
    }
  }
});
