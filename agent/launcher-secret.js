/**
 * 启动器密钥（`agent/launcher-secret.js`，本地访问加固，2026-12-20）。
 *
 * Tauri Rust 拉起 Managed Agent 时生成 32 字节随机密钥，经 **stdin 第一行** 交给 Agent
 * （`IRIS_LAUNCHER_SECRET_STDIN=1`），不放进环境变量 / 命令行 / 配置文件，所以同机其他进程
 * （包括只拿到 agent.json 持久 token 的进程）拿不到。Rust 申请写入 / 执行批准时在请求头
 * `x-iris-launcher-secret` 里带上它，Agent 才认为“这是弹过原生确认框的桌面版”。
 *
 * 兼容：`IRIS_LAUNCHER_SECRET` 环境变量（测试 / 自建启动器用；读完立即从 process.env 删除，子进程继承不到）。
 */

const MIN_LENGTH = 32;

export function createLauncherSecretSource({ env = process.env, stdin = process.stdin, timeoutMs = 5000 } = {}) {
  let secret = null;
  const accept = value => {
    const trimmed = String(value || '').trim();
    if (trimmed.length >= MIN_LENGTH && /^[A-Za-z0-9_-]+$/.test(trimmed)) secret = trimmed;
  };
  if (env.IRIS_LAUNCHER_SECRET) {
    accept(env.IRIS_LAUNCHER_SECRET);
    delete env.IRIS_LAUNCHER_SECRET;
  }
  let ready = Promise.resolve();
  if (!secret && env.IRIS_LAUNCHER_SECRET_STDIN === '1' && stdin) {
    ready = new Promise(resolve => {
      let buffer = '';
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        stdin.off?.('data', onData);
        stdin.off?.('end', finish);
        try { stdin.pause?.(); } catch { /* ignore */ }
        resolve();
      };
      const onData = chunk => {
        buffer += chunk.toString('utf8');
        if (buffer.length > 4096) return finish();
        const newline = buffer.indexOf('\n');
        if (newline >= 0) {
          accept(buffer.slice(0, newline));
          finish();
        }
      };
      const timer = setTimeout(finish, timeoutMs);
      timer.unref?.();
      stdin.on('data', onData);
      stdin.on('end', () => { accept(buffer); finish(); });
      stdin.on('error', finish);
      stdin.resume?.();
    });
  }
  delete env.IRIS_LAUNCHER_SECRET_STDIN;
  return { get: () => secret, ready };
}
