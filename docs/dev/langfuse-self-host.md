# 自托管 Langfuse（评测工作台的可选后端）

> 可选。不接 Langfuse，评测工作台照样用本地文件（`eval/review-data/`）。Iris 不打包、不启动 Langfuse，也没有把它的 compose 加进 Iris 的安装或启动脚本。

Langfuse 是 MIT 许可的开源 LLM 观测平台；标注队列（annotation queues）在 v3.65（2025-06-04）开源。Iris 用它的公开 API 做三件事：

| Iris | Langfuse |
| --- | --- |
| 一条 EvalTrace | 一条 trace（OTLP/HTTP JSON 写入 `/api/public/otel/v1/traces`；工具调用是 `tool` 观测，花费 / 媒体是 `event`） |
| 一个复核批次 | 标注队列 `iris-eval-review` 里的条目（`/api/public/annotation-queues/{id}/items`） |
| 一条结论 | 分类分数 `iris_review_verdict`（`pass` / `fail` / `unknown`，分数配置自动创建），理由和批注片段写在 comment 里；同一人改结论按固定 id 覆盖 |

本地文件始终是工作台读的那一份；Langfuse 挂了只会在保存时提示「已保存在本地；同步失败」，不会丢标注。

## 1. 起一个 Langfuse

按官方文档用 docker compose（在 Iris 仓库之外的目录）：

```bash
git clone https://github.com/langfuse/langfuse.git
cd langfuse
docker compose up -d        # 默认 http://localhost:3000
```

生产使用前按官方说明改掉 compose 里的默认密码和 `NEXTAUTH_SECRET` / `SALT` / `ENCRYPTION_KEY`。参考：https://langfuse.com/self-hosting 。

打开 http://localhost:3000 ，注册、建组织和项目，在项目设置里创建 API Key（得到 `pk-lf-…` 和 `sk-lf-…`）。

## 2. 让 Iris 用它

密钥**只放在启动开发服务的环境变量里**：不进浏览器、不写文件、不打日志，`/__iris_eval/info` 只返回 host。

```bash
export IRIS_EVAL_STORE=langfuse
export LANGFUSE_HOST=http://localhost:3000
export LANGFUSE_PUBLIC_KEY=pk-lf-...
export LANGFUSE_SECRET_KEY=sk-lf-...
# 可选：Langfuse v4 的 OTLP 实时写入要项目 id
export LANGFUSE_PROJECT_ID=...
npm run dev
```

只设了密钥、没设 `IRIS_EVAL_STORE=langfuse` 时，连接页显示「已填密钥，未启用」，数据仍只在本地。

已有的本地轨迹可以一次推过去：`npm run eval:review -- push-langfuse`。

## 3. 已知限制

- 只对模拟的 Langfuse HTTP 服务做过单测（`tests/evalReviewStore.test.ts`），**没有连真实 Langfuse 实例验证过**。
- 认证用 Basic（public key : secret key），这是 v3 自托管的方式；Langfuse v4 云端文档写的是 project id : secret key，以及 OTLP 用 Bearer + `langfuse-project-id`。设了 `LANGFUSE_PROJECT_ID` 时 Iris 会带上 `langfuse-project-id` 和 `x-langfuse-ingestion-version: 4` 头，但 v4 的认证差异还要真机确认。
- 除 OTLP 外的公开 API 有约 10 分钟延迟（Langfuse 官方说明）。
- 工作台不从 Langfuse 读回别人在 Langfuse 界面里打的分。
