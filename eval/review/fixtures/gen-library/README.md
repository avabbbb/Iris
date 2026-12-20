# 生成库示例（mock）

`manifest.jsonl` 是评测工作台「生成」队列用的示例清单：6 个产物，全是 `source: "mock"`，**没有任何真实媒体**。
`npm run eval:review -- gen-demo` 按它写出一个演示库，图片是代码画的 SVG 占位图，视频那条只显示占位。
真实的生成库只放在自己电脑上（`eval/review-data/gen-library/` 或 `IRIS_GEN_LIBRARY`），不进仓库。
