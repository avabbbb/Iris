// EvalReviewStore backends (interface: types/evalTrace.ts).
//
//   LocalJsonlStore  default, zero setup: JSONL files under eval/review-data/ (gitignored) or
//                    IRIS_EVAL_REVIEW_DIR. Traces, annotations and batches are append-only; the
//                    newest record for an id wins on read.
//   LangfuseStore    optional mirror to a Langfuse project (self-hosted or cloud) through its
//                    public REST API: traces go in over OTLP/HTTP JSON, review batches become an
//                    annotation queue, each verdict becomes a categorical score (pass / fail /
//                    unknown) with the critique as its comment. The local store stays the source
//                    the workbench reads, so Langfuse being down never loses a label.
//
// Credentials come from the environment only (LANGFUSE_HOST, LANGFUSE_PUBLIC_KEY,
// LANGFUSE_SECRET_KEY, optional LANGFUSE_PROJECT_ID). They are never logged, never returned by
// info(), and stripped from any error message this module produces.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { annotationError, isoTime, summarizeTrace } from './trace.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULT_REVIEW_DIR = join(REPO_ROOT, 'eval', 'review-data');
export const VERDICT_SCORE_NAME = 'iris_review_verdict';
export const VERDICT_CATEGORIES = [
  { label: 'pass', value: 1 },
  { label: 'fail', value: 0 },
  { label: 'unknown', value: -1 },
];
export const DEFAULT_QUEUE_NAME = 'iris-eval-review';

// ------------------------------------------------------------ jsonl io
function readJsonl(file) {
  if (!existsSync(file)) return [];
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* a torn last line is skipped, not fatal */ }
  }
  return out;
}

function appendJsonl(file, rows) {
  if (!rows.length) return;
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
}

function latestBy(rows, key) {
  const map = new Map();
  for (const row of rows) map.set(key(row), row);
  return [...map.values()];
}

// --------------------------------------------------------- local store
export class LocalJsonlStore {
  constructor({ dir = DEFAULT_REVIEW_DIR } = {}) {
    this.dir = resolve(dir);
    this.files = {
      traces: join(this.dir, 'traces.jsonl'),
      annotations: join(this.dir, 'annotations.jsonl'),
      batches: join(this.dir, 'batches.jsonl'),
      patterns: join(this.dir, 'patterns.json'),
    };
  }

  info() {
    return { kind: 'local', location: this.dir, langfuse: { configured: false, host: null } };
  }

  async putTraces(traces) {
    appendJsonl(this.files.traces, traces);
    return { written: traces.length };
  }

  #traces() {
    return latestBy(readJsonl(this.files.traces), trace => trace.id);
  }

  async listTraces() {
    return this.#traces().map(summarizeTrace);
  }

  async getTrace(id) {
    return this.#traces().find(trace => trace.id === id) ?? null;
  }

  async saveAnnotation(annotation) {
    const problem = annotationError(annotation);
    if (problem) throw Object.assign(new Error(problem), { code: 'INVALID_ANNOTATION' });
    const row = { schema: 'iris.eval-annotation/1', ...annotation, timestamp: annotation.timestamp || isoTime() };
    appendJsonl(this.files.annotations, [row]);
    return row;
  }

  /** Newest label per (trace, reviewer). */
  async listAnnotations() {
    return latestBy(readJsonl(this.files.annotations), row => `${row.traceId}\u0000${row.reviewer}`);
  }

  async saveBatch(batch) {
    appendJsonl(this.files.batches, [batch]);
    return batch;
  }

  async listBatches() {
    return latestBy(readJsonl(this.files.batches), batch => batch.id);
  }

  /** Failure modes written by the offline taxonomy script, if it has run. */
  async readPatterns() {
    if (!existsSync(this.files.patterns)) return null;
    try {
      const data = JSON.parse(readFileSync(this.files.patterns, 'utf8'));
      const list = Array.isArray(data) ? data : data?.failureModes;
      return Array.isArray(list) ? list : null;
    } catch {
      return null;
    }
  }

  readJson(name, fallback) {
    const file = join(this.dir, name);
    if (!existsSync(file)) return fallback;
    try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; }
  }

  writeJson(name, value) {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(join(this.dir, name), JSON.stringify(value, null, 2) + '\n');
  }
}

// ------------------------------------------------------- langfuse store
/** 32-hex OTLP trace id / 16-hex span id derived from our ids (stable across pushes). */
export function langfuseTraceId(traceId) {
  return createHash('sha256').update(`iris-eval:${traceId}`).digest('hex').slice(0, 32);
}
function spanId(traceId, stepId) {
  return createHash('sha256').update(`iris-eval:${traceId}:${stepId}`).digest('hex').slice(0, 16);
}
export function langfuseScoreId(traceId, reviewer) {
  return `iris-review-${createHash('sha256').update(`${traceId}\u0000${reviewer}`).digest('hex').slice(0, 24)}`;
}

const attr = (key, value) => {
  if (Array.isArray(value)) return { key, value: { arrayValue: { values: value.map(item => ({ stringValue: String(item) })) } } };
  if (typeof value === 'number') return { key, value: { doubleValue: value } };
  if (typeof value === 'boolean') return { key, value: { boolValue: value } };
  return { key, value: { stringValue: typeof value === 'string' ? value : JSON.stringify(value) } };
};

/** OTLP/HTTP JSON ExportTraceServiceRequest for a batch of EvalTraces. */
export function toOtlpRequest(traces, now = Date.now()) {
  const spans = [];
  for (const trace of traces) {
    const tid = langfuseTraceId(trace.id);
    const root = spanId(trace.id, 'root');
    const start = BigInt(Date.parse(trace.createdAt) || now) * 1_000_000n;
    const common = [
      attr('langfuse.trace.name', `chat · ${trace.task.id}`),
      attr('langfuse.trace.tags', ['iris-eval', `source:${trace.source}`, `family:${trace.task.family}`, ...trace.task.dimensions.map(d => `dim:${d}`)]),
      attr('langfuse.trace.metadata.iris_trace_id', trace.id),
      attr('langfuse.trace.metadata.run_id', trace.runId),
      attr('langfuse.trace.metadata.family', trace.task.family),
      attr('langfuse.trace.metadata.source', trace.source),
      attr('langfuse.environment', trace.source === 'mock' ? 'eval-mock' : 'eval'),
    ];
    const reply = trace.steps.filter(step => step.kind === 'message' || step.kind === 'card').map(step => (step.kind === 'message' ? step.text : `[${step.cardKind}] ${step.title ?? ''}\n${step.body}`));
    spans.push({
      traceId: tid, spanId: root, name: `iris-chat-turn ${trace.task.id}`, kind: 1,
      startTimeUnixNano: String(start), endTimeUnixNano: String(start + 1_000_000n * BigInt(Math.max(1, trace.steps.length))),
      attributes: [
        ...common,
        attr('langfuse.observation.type', 'agent'),
        attr('langfuse.observation.input', { instruction: trace.task.instruction, priorTurns: trace.priorTurns }),
        attr('langfuse.observation.output', reply.join('\n\n')),
        attr('langfuse.observation.metadata.facts', trace.facts),
        attr('langfuse.observation.metadata.checks_failed', trace.checks.failed.map(check => check.name)),
      ],
    });
    trace.steps.forEach((step, index) => {
      if (step.kind === 'message' || step.kind === 'card') return;
      const at = start + BigInt(index) * 1_000_000n;
      const base = { traceId: tid, spanId: spanId(trace.id, step.id), parentSpanId: root, kind: 1, startTimeUnixNano: String(at), endTimeUnixNano: String(at + 500_000n) };
      if (step.kind === 'tool_call') {
        spans.push({ ...base, name: step.name, attributes: [...common, attr('langfuse.observation.type', 'tool'), attr('langfuse.observation.input', step.args ?? {}), attr('langfuse.observation.output', step.result ?? {}), ...(step.ok ? [] : [attr('langfuse.observation.level', 'ERROR')])] });
      } else if (step.kind === 'spend') {
        spans.push({ ...base, name: `spend ${step.status}`, attributes: [...common, attr('langfuse.observation.type', 'event'), attr('langfuse.observation.input', { nodeId: step.nodeId ?? null, approved: step.approved }), ...(step.approved ? [] : [attr('langfuse.observation.level', 'WARNING')])] });
      } else if (step.kind === 'media') {
        spans.push({ ...base, name: `media ${step.media.kind}`, attributes: [...common, attr('langfuse.observation.type', 'event'), attr('langfuse.observation.output', step.media)] });
      }
    });
  }
  return {
    resourceSpans: [{
      resource: { attributes: [attr('service.name', 'iris-eval')] },
      scopeSpans: [{ scope: { name: 'iris-eval', version: '1' }, spans }],
    }],
  };
}

export function scoreComment(annotation) {
  const lines = [annotation.critique.trim()];
  const spans = (annotation.spans ?? []).filter(span => span.status !== 'dismissed');
  if (spans.length) {
    lines.push('', '标注片段：');
    for (const span of spans) lines.push(`- 「${span.quote}」 ${span.note}`.trim());
  }
  return lines.join('\n').slice(0, 5000);
}

/** Remove anything credential-like from a message before it leaves this module. */
function scrub(message, secrets) {
  let out = String(message ?? '');
  for (const secret of secrets) if (secret) out = out.split(secret).join('***');
  return out.replace(/(authorization|basic|bearer)\s*[:=]?\s*[A-Za-z0-9+/=._-]{8,}/gi, '$1 ***');
}

export class LangfuseError extends Error {
  constructor(message, { status = null, path = null } = {}) {
    super(message);
    this.name = 'LangfuseError';
    this.code = 'LANGFUSE_ERROR';
    this.status = status;
    this.path = path;
  }
}

export class LangfuseStore {
  /**
   * @param {object} config  { host, publicKey, secretKey, projectId?, queueName? }
   * @param {object} [deps]  { local: LocalJsonlStore, fetchImpl }
   */
  constructor({ host, publicKey, secretKey, projectId = null, queueName = DEFAULT_QUEUE_NAME }, { local = new LocalJsonlStore(), fetchImpl = globalThis.fetch } = {}) {
    if (!host || !publicKey || !secretKey) throw new Error('LangfuseStore needs host, publicKey and secretKey');
    this.host = String(host).replace(/\/+$/, '');
    this.queueName = queueName;
    this.projectId = projectId;
    this.local = local;
    this.fetchImpl = fetchImpl;
    // Kept in a closure-like private field; never serialised.
    this.#auth = `Basic ${Buffer.from(`${publicKey}:${secretKey}`).toString('base64')}`;
    this.#secrets = [publicKey, secretKey, this.#auth];
    this.lastSync = { ok: true, at: null, error: null };
  }

  #auth;
  #secrets;

  info() {
    return { kind: 'langfuse', location: this.host, langfuse: { configured: true, host: this.host } };
  }

  async #request(method, path, body, extraHeaders = {}) {
    let response;
    try {
      response = await this.fetchImpl(`${this.host}${path}`, {
        method,
        headers: { authorization: this.#auth, 'content-type': 'application/json', accept: 'application/json', ...extraHeaders },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch (error) {
      throw new LangfuseError(scrub(`Langfuse unreachable at ${this.host}: ${error?.message ?? error}`, this.#secrets), { path });
    }
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text.slice(0, 300) }; }
    if (!response.ok) {
      const reason = data?.message ?? data?.error ?? data?.raw ?? response.statusText;
      throw new LangfuseError(scrub(`Langfuse ${method} ${path} → ${response.status}: ${reason}`, this.#secrets), { status: response.status, path });
    }
    return data;
  }

  async #sync(work) {
    try {
      const result = await work();
      this.lastSync = { ok: true, at: isoTime(), error: null };
      return result;
    } catch (error) {
      this.lastSync = { ok: false, at: isoTime(), error: scrub(error?.message ?? String(error), this.#secrets) };
      throw error;
    }
  }

  /** Find or create the categorical Pass / Fail / 无法判断 score config. */
  async ensureScoreConfig() {
    const cached = this.local.readJson('langfuse.json', {});
    if (cached.host === this.host && cached.scoreConfigId) return cached.scoreConfigId;
    const list = await this.#request('GET', '/api/public/score-configs?page=1&limit=100');
    const found = (list?.data ?? []).find(config => config.name === VERDICT_SCORE_NAME && config.dataType === 'CATEGORICAL' && !config.isArchived);
    const id = found?.id ?? (await this.#request('POST', '/api/public/score-configs', {
      name: VERDICT_SCORE_NAME,
      dataType: 'CATEGORICAL',
      categories: VERDICT_CATEGORIES,
      description: 'Iris 评测：人工二元判定（pass / fail，unknown = 无法判断），理由写在评论里。',
    }))?.id;
    if (!id) throw new LangfuseError('Langfuse did not return a score config id', { path: '/api/public/score-configs' });
    this.local.writeJson('langfuse.json', { ...cached, host: this.host, scoreConfigId: id });
    return id;
  }

  /** Find or create the annotation queue the review batches go into. */
  async ensureQueue() {
    const cached = this.local.readJson('langfuse.json', {});
    if (cached.host === this.host && cached.queueId && cached.queueName === this.queueName) return cached.queueId;
    const configId = await this.ensureScoreConfig();
    const list = await this.#request('GET', '/api/public/annotation-queues?page=1&limit=100');
    const found = (list?.data ?? []).find(queue => queue.name === this.queueName);
    const id = found?.id ?? (await this.#request('POST', '/api/public/annotation-queues', {
      name: this.queueName,
      description: 'Iris 评测工作台的复核批次（错误发现）。',
      scoreConfigIds: [configId],
    }))?.id;
    if (!id) throw new LangfuseError('Langfuse did not return an annotation queue id', { path: '/api/public/annotation-queues' });
    this.local.writeJson('langfuse.json', { ...this.local.readJson('langfuse.json', {}), host: this.host, queueId: id, queueName: this.queueName });
    return id;
  }

  async putTraces(traces) {
    const written = await this.local.putTraces(traces);
    if (!traces.length) return written;
    const headers = this.projectId ? { 'langfuse-project-id': this.projectId, 'x-langfuse-ingestion-version': '4' } : {};
    await this.#sync(() => this.#request('POST', '/api/public/otel/v1/traces', toOtlpRequest(traces), headers));
    return written;
  }

  listTraces() { return this.local.listTraces(); }
  getTrace(id) { return this.local.getTrace(id); }
  listAnnotations() { return this.local.listAnnotations(); }
  listBatches() { return this.local.listBatches(); }
  readPatterns() { return this.local.readPatterns(); }

  async saveBatch(batch) {
    const saved = await this.local.saveBatch(batch);
    await this.#sync(async () => {
      const queueId = await this.ensureQueue();
      const items = this.local.readJson('langfuse-items.json', {});
      for (const traceId of batch.traceIds) {
        if (items[traceId]) continue;
        const item = await this.#request('POST', `/api/public/annotation-queues/${encodeURIComponent(queueId)}/items`, { objectId: langfuseTraceId(traceId), objectType: 'TRACE' });
        if (item?.id) items[traceId] = item.id;
      }
      this.local.writeJson('langfuse-items.json', items);
    });
    return saved;
  }

  async saveAnnotation(annotation) {
    // Local first: a Langfuse outage must not lose the reviewer's label.
    const saved = await this.local.saveAnnotation(annotation);
    await this.#sync(async () => {
      const configId = await this.ensureScoreConfig();
      const queueId = await this.ensureQueue();
      await this.#request('POST', '/api/public/scores', {
        id: langfuseScoreId(saved.traceId, saved.reviewer),
        traceId: langfuseTraceId(saved.traceId),
        name: VERDICT_SCORE_NAME,
        value: saved.verdict,
        dataType: 'CATEGORICAL',
        configId,
        queueId,
        comment: scoreComment(saved),
        metadata: { reviewer: saved.reviewer, irisTraceId: saved.traceId, spans: saved.spans, ...(saved.batchId ? { batchId: saved.batchId } : {}) },
      });
      const itemId = this.local.readJson('langfuse-items.json', {})[saved.traceId];
      if (itemId) await this.#request('PATCH', `/api/public/annotation-queues/${encodeURIComponent(queueId)}/items/${encodeURIComponent(itemId)}`, { status: 'COMPLETED' });
    });
    return saved;
  }
}

// ------------------------------------------------------------ factory
/** What the environment says about Langfuse, without the secrets. */
export function langfuseEnv(env = process.env) {
  const host = env.LANGFUSE_HOST || env.LANGFUSE_BASE_URL || null;
  const configured = Boolean(host && env.LANGFUSE_PUBLIC_KEY && env.LANGFUSE_SECRET_KEY);
  return { configured, host: host ? String(host).replace(/\/+$/, '') : null, enabled: configured && env.IRIS_EVAL_STORE === 'langfuse' };
}

/**
 * Local by default. Langfuse only when IRIS_EVAL_STORE=langfuse and host + both keys are set.
 * `info().langfuse.configured` tells the UI whether keys exist even when it is not enabled.
 */
/**
 * @param {{ env?: Record<string, string | undefined>, dir?: string, fetchImpl?: typeof fetch }} [options]
 */
export function createReviewStore({ env = process.env, dir = undefined, fetchImpl = undefined } = {}) {
  const local = new LocalJsonlStore({ dir: dir ?? env.IRIS_EVAL_REVIEW_DIR ?? DEFAULT_REVIEW_DIR });
  const lf = langfuseEnv(env);
  if (lf.enabled) {
    return new LangfuseStore({ host: lf.host, publicKey: env.LANGFUSE_PUBLIC_KEY, secretKey: env.LANGFUSE_SECRET_KEY, projectId: env.LANGFUSE_PROJECT_ID || null, queueName: env.IRIS_EVAL_LANGFUSE_QUEUE || DEFAULT_QUEUE_NAME }, { local, fetchImpl });
  }
  const info = local.info();
  local.info = () => ({ ...info, langfuse: { configured: lf.configured, host: lf.host } });
  return local;
}
