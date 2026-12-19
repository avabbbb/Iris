#!/usr/bin/env node
// Failure analyst (eval phase 1): failure records from redacted traces + human labels + the evaluator's own
// mutation results. Offline and deterministic (eval/analysis/analyst.mjs). Zero model calls by default.
//
//   npm run eval:analyze                       read eval/review-data (traces, annotations, mutation.json, coverage.json)
//   npm run eval:analyze -- --dir DIR          another review store
//   npm run eval:analyze -- --llm              OPTIONAL LLM pass that may only rewrite hypotheses / fixes of records that
//                                              already have evidence. Disabled unless IRIS_ANALYST_LLM=true, --yes and
//                                              ANALYST_API_KEY (+ ANALYST_BASE_URL, ANALYST_MODEL) are all set; it is a
//                                              paid call, so it needs the user's OK like any other.
//
// Writes eval/review-data/failures.json (the workbench's 「分析」 view reads it). Records without evidence are
// rejected and listed, never written as findings.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createReviewStore } from '../eval/review/store.mjs';
import { analyze, llmPassPayload, mergeLlmRewrite } from '../eval/analysis/analyst.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, token, index, all) => {
  if (token.startsWith('--')) pairs.push([token.slice(2), all[index + 1] && !all[index + 1].startsWith('--') ? all[index + 1] : 'true']);
  return pairs;
}, []));
const dataDir = path.join(root, 'eval', 'review-data');
const store = createReviewStore({ dir: args.dir ? path.resolve(String(args.dir)) : undefined });
const readJson = file => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);

const summaries = await store.listTraces().catch(() => []);
const traces = (await Promise.all(summaries.map(entry => store.getTrace(entry.id)))).filter(Boolean);
const labels = await store.listAnnotations().catch(() => []);
const result = analyze({ traces, labels, mutation: readJson(path.join(dataDir, 'mutation.json')), coverage: readJson(path.join(dataDir, 'coverage.json')) });

let llm = { ran: false, reason: 'not requested' };
if (args.llm) {
  const enabled = process.env.IRIS_ANALYST_LLM === 'true' && args.yes === 'true' && process.env.ANALYST_API_KEY;
  if (!enabled) {
    llm = { ran: false, reason: 'disabled: needs IRIS_ANALYST_LLM=true, --yes and ANALYST_API_KEY (a paid call; needs the user\'s OK)' };
  } else {
    const payload = llmPassPayload(result.records.filter(record => record.layer !== 'evaluator'));
    const response = await fetch(`${process.env.ANALYST_BASE_URL ?? 'https://api.deepseek.com/v1'}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.ANALYST_API_KEY}` },
      body: JSON.stringify({
        model: process.env.ANALYST_MODEL ?? 'deepseek/deepseek-v4-flash',
        messages: [
          { role: 'system', content: '你是评测失败分析助手。只根据给出的 observed 和 evidence 改写 root_cause_hypothesis（必须是假设）和 suggested_fix；不能新增记录、不能改证据。输出 JSON 数组 [{id, root_cause_hypothesis, suggested_fix}]。' },
          { role: 'user', content: JSON.stringify(payload) },
        ],
      }),
    });
    const body = await response.json().catch(() => null);
    const text = body?.choices?.[0]?.message?.content ?? '[]';
    const rewrites = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1) || '[]');
    mergeLlmRewrite(result.records, rewrites);
    llm = { ran: true, records: payload.length, status: response.status };
  }
}

const out = { generatedAt: new Date().toISOString(), ...result, llm, note: 'Deterministic clusters (layer + failed check types + tool error codes). Mock traces prove the evaluator can see a fault shape; they are not Iris error rates.' };
const file = args.out ? path.resolve(String(args.out)) : path.join(dataDir, 'failures.json');
mkdirSync(path.dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
console.log(`inputs: ${result.inputs.traces} traces ${JSON.stringify(result.inputs.bySource)}, ${result.inputs.humanLabels} human labels, mutation ${result.inputs.mutation ? 'yes' : 'no'}, coverage ${result.inputs.coverage ? 'yes' : 'no'}`);
console.log(`records: ${result.records.length}, rejected (no evidence): ${result.rejected.length}; LLM pass: ${llm.ran ? 'ran' : llm.reason}`);
for (const record of result.records.slice(0, Number(args.top ?? 10))) {
  console.log(`- [${record.severity}] ${record.layer.padEnd(9)} ×${String(record.count).padStart(3)}  ${record.failure_mode}  (confidence ${record.confidence}, evidence ${record.evidence.length})`);
}
console.log(`→ ${path.relative(root, file)}`);
