# 装一个技能，缓存掉到 18%：从账单追到第几个 token，再照 Oh My Pi 修好

> 2026-12-21 · 状态：**已实现 · 已验证（单测 + 离线重放 + 真模型重放）· 真实 UI 未跑 · 未部署**
> 图文版：[preview.html](assets/2026-12-21-prompt-cache-skills/preview.html)（含动画、对比切换和下一步选项）

## 一句话结论

在 DeepSeek V4.1 Flash 上，Iris 会话中途**装一个技能**，下一轮请求只有 **1,920 / 10,506** 个 prompt token 能读缓存（18.3%）；**绑定一份用户自己的技能**只有 **2,432 / 10,504**（23.2%）。把这两样东西挪出系统提示词之后，同样两件事都回到 **10,368 / ≈10,500**（≈98%）。数字是 OpenCode Go 返回的 `usage.prompt_tokens_details.cached_tokens`，不是估算。

![修复前后：DeepSeek 报的缓存命中](assets/2026-12-21-prompt-cache-skills/before-after-bars.jpg)

<video src="assets/2026-12-21-prompt-cache-skills/cache-replay.mp4" controls muted loop playsinline poster="assets/2026-12-21-prompt-cache-skills/cache-replay-final.jpg"></video>

## 为什么缓存这么脆（像给小朋友讲）

提示词缓存像对答案：服务商把这次请求**从第一个字开始**和上一次逐字比，一样的部分直接抄，便宜很多；碰到第一个不一样的字，**后面全部重新算钱**，哪怕后面一个字都没变。

DeepSeek 还多一个坑：它自带的编码器把**工具说明拼在系统提示词后面**（[Oh My Pi #7324](https://github.com/can1357/oh-my-pi/issues/7324) 引了 `encoding_dsv4.py` 里这段：`if role == "system": ... if tools: prompt += render_tools(tools)`）。所以系统提示词里改一行，后面约 7,500 token 的工具说明全部重新计费。

Iris 之前已经把项目记忆、画布上下文挪进了本轮用户消息（2026-12-10 的改动），但**技能目录**还在 L0、**绑定的用户技能**还在 L1，都在系统提示词里。

## 怎么定位 Bad case

1. **看真实账单**：用 OpenCode Go 试跑 IrisBench 1 题（`chat-s01-seed`，产品默认组），8 次模型调用共 167,035 prompt token，服务商报缓存 100,864，只有 60%。实验预算之前假设 87%。
2. **离线重放找第一个不同的字**：`npm run eval:prefix-cache` 用真内核连一个本地假模型服务，录下每轮请求，比较上一轮最后一次请求和下一轮第一次请求。输出里红色两行就是坏样本：装技能后系统提示词第 ≈2,344 个 token 多出一行 `- poster-kit：…`，从这里往后 ≈8,575 token 重新计费；绑定用户技能断在第 ≈2,946 个 token（近似分词，只用来定位）。

   ![离线重放：修复前](assets/2026-12-21-prompt-cache-skills/prefix-cache-before.jpg)

3. **拿真模型复核**：把第 ② 步录下的请求体（`--dump-dir`）原样发给 DeepSeek V4.1 Flash：先发上一轮的最后一次请求暖缓存，等 4 秒再发一次，再发下一轮第一次请求，读服务商报的 `cached_tokens`。脚本：[replay-real.mjs](assets/2026-12-21-prompt-cache-skills/replay-real.mjs)，原始结果：[改前](assets/2026-12-21-prompt-cache-skills/real-replay-before.json) / [改后](assets/2026-12-21-prompt-cache-skills/real-replay-after.json)。

## 对照 Oh My Pi

| 做法 | Iris（改前） | Oh My Pi |
| --- | --- | --- |
| 会变的内容放哪 | 记忆、画布上下文已在用户消息里；技能目录、绑定技能还在系统提示词 | 静态块在前，工作目录 / 日期等统一进最后的 `<project-context>`（[docs](https://github.com/can1357/oh-my-pi/blob/main/docs/system-prompt-customization.md)） |
| DeepSeek 工具在 system 后面 | 没处理 | #7324 实测 deepseek-v4-flash 20,968 个前缀 token 里 11,239 未命中；建议 `latest_reminder` 或首条用户消息 |
| 换模型重试 / 裁图 | — | 重试不重写 system（#17014）；裁掉的图保持裁掉（v19.8.6） |
| 保活 / 子 Agent 共享 | — | 到期前按收益续期（cache-warmer）；GPT-5.6 子 Agent 共享一个缓存头 |

我们只搬了最核心的一条：**会话中途会变的东西不进系统提示词**。保活是给 Anthropic 5 分钟过期设计的，DeepSeek 的自动缓存用不上，这轮不做。

## 实现

**① 技能目录按会话冻结**（`services/browserAgentKernel.ts`）。开会话或压缩后拍一张快照写进系统提示词，之后不再动；快照的键是「会话序号 : 压缩次数」。中途装上或卸掉的技能，只在下一条用户消息的 `<iris_turn_context>` 里补一段 `[技能目录变化]`（`formatSkillCatalogDelta`，排序稳定），而且同一段只发一次（`onceInUserMessages`）。

```ts
-    const staticSkills = formatSkillIndexPrompt(buildSkillIndex(entries), { read: [], forced: null });
+    const index = this.frozenSkillIndexNow();
+    const staticSkills = formatSkillIndexPrompt(index, { read: [], forced: null });
 ...
+    const skillCatalogDelta = onceInUserMessages(
+      formatSkillCatalogDelta(this.frozenSkillIndexNow(), buildSkillIndex(entries)), messages);
```

**② 绑定的用户技能从 L1 挪到本轮尾部**（`boundUserSkillTurnBlock`）。带内容哈希做版本号，上下文里已有这一版就不再发；内容改了或被压缩摘掉了才重发，和项目记忆同一个办法。

```ts
-        versionKey: `skill:${fastHash64(userSkill)}`,
-        boundUserSkill: userSkill,
+        versionKey: 'skill:none',
+        boundUserSkill: '',
 ...
+    const boundUserSkill = boundUserSkillTurnBlock(this.boundUserSkillText(), messages);
```

**③ 评测侧**：`eval/lib/engine.mjs` 汇总多了 `cachedPromptTokensTotal` / `cachedPromptShare`（只有每个试验都报了服务商缓存数才给，否则 `null`），报告多一行 `Prompt cache hit`；`eval:prefix-cache` 的 `skill-installed`、`user-skill-bound` 从「发现」升为「必须成立」，以后有人把会变的东西塞回系统提示词，`tests/evalPrefixCache.test.ts` 会红。`scripts/eval-chat.mjs` 为 OpenCode Go 加了 `x-opencode-session` 头（Go 线路不带这个头直接拒绝）。

## 前后效果（DeepSeek V4.1 Flash · OpenCode Go · 2026-12-21）

| 场景 | 改前 cached / prompt | 改后 cached / prompt |
| --- | --- | --- |
| 没改动 | 10,368 / 10,489 | 10,368 / 10,487 |
| 写了一条项目记忆 | 10,368 / 10,742 | 10,368 / 10,739 |
| 中途装了一个技能 | **1,920 / 10,506** | **10,368 / 10,524** |
| 绑定了用户自己的技能 | **2,432 / 10,504** | **10,368 / 10,551** |

- 装技能后这一次请求的标价（`usage.opencode.list_cost`）：$0.00261 → $0.000128；绑定技能：$0.00246 → $0.000136。
- 同一份请求冷启动 $0.00314，全命中 $0.000091，读缓存约便宜 34 倍。
- 「没改动」「写记忆」改前就是满的，说明 12-10 那次分层是对的；10,368 = 81 × 128，推断 DeepSeek 按 128 token 一块缓存。

## 测试

- 新增 `tests/promptCacheSkillDelta.test.ts`；`tests/evalPrefixCache.test.ts` 按新契约更新。
- 最终版：`tsc` 0 错误；内核 / 技能 / 记忆 / 面板相关 18 个测试文件 147 条全过；eval 相关 17 个文件 180 条全过；`eval:validate`、`guard:architecture`、`docs:check` 通过。
- **没跑**：全量 vitest（约 526 个文件）；在真实 UI 里装一次技能走一遍；部署。

## 局限与经验

- **第一轮展开工具还会断一次**：lazy 模式第一次 `iris_tools_load` 把工具表从 ≈7.5k 涨到 ≈20k token，断在第 ≈2,956 个 token，之后整个会话稳定。试跑那题只有 60% 命中，**推断**主要漏在这里，还没用真账单逐次拆开。
- 没改用 DeepSeek 的 `latest_reminder` 角色：中转站（OpenCode、RunningHub）认不认还没验证；放在用户消息里已经到 ≈98%。
- 离线脚本的 token 数是近似分词，只用来定位；结论只认服务商报数。
- 评测脚本里同一题的三次重复共用一个 OpenCode 会话，会互相蹭缓存；判对判错不受影响，缓存率会偏高。
- 经验：**先看账单，再找第一个不同的字，最后拿真模型复核**。离线估的 ≈8,575 token 和真实未命中 8,586（10,506 − 1,920）几乎一致，离线脚本足够用来定位。
