---
path: /zh/about
lang: zh-CN
kind: about
alternate: /about
updated: 2026-12-21
title: Iris AI 画布：开源、本地优先的 AI 无限画布，Coding Agent 的可视化工作区
description: Iris AI Canvas（原名 Flovart）是开源、本地优先的 AI 无限画布，用于图片和视频生成；也是 Codex、Claude Code 等 Coding Agent 的可视化工作区。MIT 协议，模型自带密钥（BYOK）。
---

# Iris AI 画布

Iris AI Canvas 是一款**开源、本地优先的 AI 无限画布**，用来做图片和视频生成；它也是 **Coding Agent 的可视化工作区**：Codex、Claude Code 等 Agent 能读写你眼前的同一张画布。图片、视频、音频、文本都是画布上的节点，模型用你自己的密钥（BYOK）。

## 基本信息

| | |
| --- | --- |
| 名称 | Iris AI Canvas（简称 Iris），原名 **Flovart**（2026-11-20 更名） |
| 类别 | 开源、本地优先的 AI 无限画布；Coding Agent 的可视化工作区 |
| 协议 | MIT |
| 源码 | [github.com/avabbbb/Iris](https://github.com/avabbbb/Iris) |
| 在线版 | [iris.avabbbb.com](https://iris.avabbbb.com/)（不用注册，数据留在你的浏览器里） |
| 桌面版 | Windows / macOS，0.1.1 内测，未签名（[Releases](https://github.com/avabbbb/Iris/releases)） |
| 版本 | 0.1.1（内测） |
| 模型 | 自带密钥：RunningHub 图片 + 视频（Beta，认证中）；OpenAI 兼容、Gemini、火山 Seedance 与自定义服务（Experimental） |
| Agent | Codex CLI（Beta）；Claude Code、OpenCode、WorkBuddy、stdio MCP、DeepSeek Harness 插件（Experimental） |
| 作者 | avabbbb |

状态标签以仓库的[支持矩阵](https://github.com/avabbbb/Iris/blob/main/SUPPORT_MATRIX.md)为准。Experimental 指主分支可用、但没有经过认证。

## 能做什么

- **无限画布**：图片、视频、音频、文本 / 便签、脚本节点。在节点上直接写提示词，`@` 引用连进来的参考，每个节点单独选模型。
- **节点工具**：裁剪、放大、抠图、拆图层、旋转、矢量化、宫格切分、扩图、蒙版编辑、滤镜；视频裁剪、音画分离、合并、抽帧；音频裁剪、变速、变调、分轨；反推提示词。
- **保留版本**：一次出多张时收成主节点加候选；分组、自动整理、命名快照，导出 PNG / PDF。
- **内置 Agent**：画布旁的对话 Agent 和界面调用同一套函数。付费生成先给费用预估和生成计划，删除一律确认，会话预算在提交前预留。
- **让你的 Coding Agent 上画布**：「连接」页给出一段提示词，复制给 Codex、Claude Code 等，Agent 就通过 `iris` CLI 和 Iris 技能包读写你看得见的画布。

## 和 Codex / Claude Code 怎么配合

1. 打开 Iris，进入 **连接 → 让你的 Agent 接入 Iris**，复制提示词。
2. 发给 Codex 或 Claude Code。提示词会让 Agent 克隆仓库、读 Iris 技能包（`skills/iris/SKILL.md`，Claude Code 读 `.claude/skills/iris/SKILL.md`）再连接。
3. 在线版经 Iris Link 和你的浏览器标签页配对：`npm run iris:cli -- login web --open --url https://iris.avabbbb.com --scopes agent.read,agent.run,tools.invoke`，你在页面上核对配对码后点「允许」。本地用 `npm run iris:cli -- ensure --json`。
4. Agent 先读画布（`workflow.inspect`、`workflow.selection.get`），再改画布（`workflow.apply`）；要花钱的 `workflow.node.run` 必须等你在页面上确认费用。

详细步骤（英文）：[Claude Code](/guides/claude-code-ai-canvas) · [Codex 生成图片和视频](/guides/codex-image-video)。

## 本地优先与自带密钥

- 项目、素材和生成记录存在你的浏览器里（localforage / IndexedDB）。没有 Iris 账号，也没有云同步。
- API Key 存在本地加密保险箱里，页面直接调用你配置的模型服务。少数拒绝浏览器跨域的网关，线上版经同源代理转发，代理不存也不记密钥。
- Agent 和 CLI 只拿到脱敏后的就绪状态，拿不到明文密钥。

更多：[BYOK 指南（英文）](/guides/byok-ai-canvas)。

## 已知限制（0.1.1）

- 内测阶段。只有 Codex CLI 和 RunningHub 两条路径在认证中，其余为 Experimental。
- 付费生成在服务商侧计费：中途停止或刷新仍可能扣费。
- Cut 时间线剪辑器还在仓库里，但 2026-12-01 起界面上没有入口。
- 部分生成报错只有中文。桌面安装包未签名。
- DaVinci Resolve / Premiere 回写、原生特效、剪映连接器都是规划中，尚未实现。

## 对比

- [Iris 与 LibTV](/compare/libtv-alternative)
- [Iris 与 TapNow](/compare/tapnow-alternative)
- [Iris 与 BeatDesign](/compare/beatdesign)

## 链接

- 打开 Iris：[iris.avabbbb.com](https://iris.avabbbb.com/)
- 源码、Issue 与下载：[github.com/avabbbb/Iris](https://github.com/avabbbb/Iris)
- English: [/about](/about)
