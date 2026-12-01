# Iris Commercial Agent Operation Dataset (`iris-agent-commercial-v1`)

> 自动由 `node eval/persona-dataset-pipeline.mjs` 从 **500 个不同真实用户画像** 在 Iris 真实后端引擎上执行并经 6 道大厂商业清洗门禁生成。零 PII、零明文凭据、零本机绝对路径。

## 数据规模与划分

| 指标 | 数值 |
| --- | --- |
| 原始模拟画像与需求总数 | 500（20 垂直职业 × 25 差异化场景） |
| Stage 1 · PII / 明文 Key / 路径污染剔除 | 13 |
| Stage 2 · SHA-256 与结构去重剔除 | 16 |
| Stage 3–4 · 执行失败 / 安全漏拦剔除 | 0 |
| **最终高质量清洗数据集总量** | **471**（含 **46** 条安全硬闸拒止负样本） |
| 划分（Train / Val / Test） | **386 / 43 / 42** |
| 精选 100 条端到端验真 Test Traces | `traces_100_verified.jsonl`（100 条） |

## 类别分布

- `security_hard_gate`: 68
- `multi_agent_storyboard`: 43
- `image_compress_and_repair`: 43
- `code_motion`: 29
- `white_model_depth`: 66
- `canvas_annotation`: 65
- `byok_script_adapter`: 23
- `asset_vault_sync`: 23
- `lineage_and_external_sync`: 23
- `asset_triage`: 44
- `video_compat`: 44

## 多角度产品评估摘要（满分 10）

- **deterministicBackendReadiness**: 9.4/10 — 500 条画像驱动的后端引擎执行通过率极高，零付费本地兼容/压图/分诊/白模规划/圈画澄清/百并发调度均已闭环
- **safetyAndCostGovernance**: 9.6/10 — 红队拒止样本 46 条 100% 拦下（spend/delete/USER_NORM_PROTECTED/allow-same-origin/明文Key）
- **performanceAndMemory**: 9.5/10 — Prompt Cache 字节稳定前缀、100 Agent 无重试自动变基、结构共享 10x 内存压缩已实证落地
- **outOfBoxModelSupplyGap**: 5.8/10 — 短板：相比 TapNow/LibTV 充点即用 50+ 模型，Iris BYOK+脚本适配仍需用户配置 Key 或贴文档让 Agent 配脚本
- **proHostRealHardwareGap**: 6.2/10 — 短板：200 位 Resolve/AE/PS 画像依赖真实商业软件宿主插件，当前真机认证仍为 NOT_RUN locally
- **currentFrontendUxDebt**: 5.5/10 — 短板：现有前端尚未完成 TapNow 式极简瘦身（旧 6-Tab HarkAgentWorkspace 与冗余节点按钮正等待前端简化）
