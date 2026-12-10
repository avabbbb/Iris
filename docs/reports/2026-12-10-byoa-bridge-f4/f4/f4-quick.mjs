// F4 复跑：便签里打字后立刻刷新，看字还在不在。只用正常 UI 操作（点击、双击、键盘、刷新），
// 判断依据是刷新后画布上便签节点里看得见的文字（Playwright 读 DOM 文本），不往页面里注入脚本、不读写存储。
// 用法: node f4-quick.mjs <port> <tag> [delays]
import { chromium } from '/workspace/work/iris-020/node_modules/playwright/index.mjs';
import fs from 'fs';
const [port, TAG, delaysArg] = process.argv.slice(2);
const URL0 = `http://127.0.0.1:${port}/`;
const dir = `f4-quick-${TAG}`; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
const out = []; const log = s => { out.push(s); console.log(s); };
const nodes = p => p.locator('[data-workflow-node-id]');
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: `${dir}/video` } });
const p = await ctx.newPage(); const cl = []; p.on('console', m => { if (m.type() === 'error') cl.push(m.text().slice(0, 200)); });
await p.goto(URL0, { waitUntil: 'networkidle' }); await p.click('[data-testid=home-from-blank]'); await p.waitForTimeout(2500);
await p.getByRole('button', { name: 'Close', exact: true }).first().click({ timeout: 3000 }).catch(() => {});
await p.getByRole('button', { name: '收起右侧面板' }).first().click({ timeout: 3000 }).catch(() => {});
await p.waitForTimeout(600);
await p.mouse.dblclick(500, 300); await p.waitForTimeout(600);
await p.click('[data-testid=workflow-create-menu] [data-type=text]'); await p.waitForTimeout(900);
await p.mouse.click(1250, 760); await p.waitForTimeout(1200);
await p.screenshot({ path: `${dir}/00-created.png` });
for (const delay of (delaysArg || '0,100,300,450,1200').split(',').map(Number)) {
  const n = nodes(p).first(); const bb = await n.boundingBox();
  await p.mouse.dblclick(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.waitForTimeout(300);
  await p.keyboard.press('End'); const tag = ` d${delay}`; await p.keyboard.type(tag);
  if (delay === 0) await p.screenshot({ path: `${dir}/typed-before-reload-d0.png` });
  await p.waitForTimeout(delay);
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(2500);
  await p.getByRole('button', { name: 'Close', exact: true }).first().click({ timeout: 1500 }).catch(() => {});
  const count = await nodes(p).count();
  const ta = nodes(p).first().locator('textarea');
  const text = (await ta.count()) ? await ta.inputValue() : await nodes(p).first().innerText();
  await p.screenshot({ path: `${dir}/after-reload-delay-${delay}ms.png` });
  log(`delay=${delay}ms visibleAfterReload=${text.includes(tag.trim())} text=${JSON.stringify(text)} nodes=${count}`);
}
await ctx.close(); fs.writeFileSync(`${dir}/result.txt`, out.join('\n') + '\n'); fs.writeFileSync(`${dir}/console-errors.log`, cl.join('\n') + '\n');
await b.close();
