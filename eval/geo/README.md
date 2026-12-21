# GEO 评测（生成式引擎可见度）

衡量 AI 回答引擎和搜索引擎在被问到「AI 画布」类问题时，会不会提到、推荐、引用 Iris AI Canvas，以及说得对不对。

- `queries.json`：50 条固定问题（中英），六个家族：品牌 5、品类 10、竞品替代 10、Agent 接入 10、创作场景 10、对比 5。改题请加新版本，别原地改，否则前后基线不可比。
- `facts.json`：用来判对错的事实（MIT、原名 Flovart、仓库地址、在线地址、免费 + 自带密钥、本地优先、版本 0.1.1 内测）。只在提到 Iris 的句子里判。
- `score.mjs`：读一份 JSONL 回答记录，算六个数：品牌提及率、推荐率、官方引用率、前三率、事实准确率、声量份额（Share of Voice），按总体 / 家族 / 语言 / 平台分别给出。

```bash
node eval/geo/score.mjs answers.jsonl --md score.md --json score.json
```

一行记录：`{"query_id":"geo-01","platform":"chatgpt","model":"…","date":"2026-12-21","language":"en","web":true,"answer":"…","cited_urls":["https://…"],"labels":{"recommended":true,"rank":2}}`。`labels` 可选：人工标了就用人工的，没标就用规则判。

记录怎么来：需要账号的平台（ChatGPT、Gemini、Perplexity、豆包、千问、Kimi、DeepSeek）手动或用浏览器逐条问、原样粘回答和引用链接；搜索引擎基线可以把每条问题的结果标题、摘要和链接按顺序记成一条。原始回答不进仓库（可能含第三方内容），只把汇总数字写进报告。不调用任何付费模型。
