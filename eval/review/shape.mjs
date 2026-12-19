// Browser-safe helpers shared by the review store (Node) and the workbench (browser).
// No Node imports here: components/evalReview imports this file directly.

/** ISO-8601 UTC without relying on Date#toISOString (some sandboxes patch it to a local format). */
export function isoTime(date = new Date()) {
  const pad = (value, size = 2) => String(value).padStart(size, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}.${pad(date.getUTCMilliseconds(), 3)}Z`;
}

export function summarizeTrace(trace) {
  return {
    id: trace.id,
    runId: trace.runId,
    source: trace.source,
    ...(trace.variant ? { variant: trace.variant } : {}),
    taskId: trace.task.id,
    family: trace.task.family,
    ...(trace.task.title ? { title: trace.task.title } : {}),
    instruction: trace.task.instruction,
    dimensions: trace.task.dimensions,
    checksFailed: trace.checks.failed.length,
    ...(trace.verdict?.status ? { status: trace.verdict.status } : {}),
    clusterKey: trace.clusterKey,
    createdAt: trace.createdAt,
  };
}

/** Validate an annotation before it is stored. Returns an error string or null. */
export function annotationError(annotation) {
  if (!annotation || typeof annotation !== 'object') return 'annotation must be an object';
  if (typeof annotation.traceId !== 'string' || !annotation.traceId) return 'traceId required';
  if (!['pass', 'fail', 'unknown'].includes(annotation.verdict)) return 'verdict must be pass | fail | unknown';
  if (typeof annotation.critique !== 'string') return 'critique must be a string';
  if (annotation.critique.length > 8000) return 'critique too long (max 8000)';
  if (!Array.isArray(annotation.spans)) return 'spans must be an array';
  for (const span of annotation.spans) {
    if (typeof span?.stepId !== 'string' || typeof span?.quote !== 'string' || typeof span?.note !== 'string') return 'span needs stepId, quote, note';
  }
  if (typeof annotation.reviewer !== 'string' || !annotation.reviewer) return 'reviewer required';
  return null;
}

/** The flat export the offline taxonomy script reads (annotations.jsonl). */
export function annotationExportRow(annotation) {
  return {
    trace_id: annotation.traceId,
    verdict: annotation.verdict,
    critique: annotation.critique,
    span_quotes: (annotation.spans ?? []).filter(span => span.status !== 'dismissed').map(span => ({ step_id: span.stepId, quote: span.quote, note: span.note, suggested: Boolean(span.suggested) })),
    reviewer: annotation.reviewer,
    timestamp: annotation.timestamp,
    ...(annotation.batchId ? { batch_id: annotation.batchId } : {}),
  };
}

/**
 * Where review data lives, safe to show on a page: never an absolute local path (it leaks the
 * user's directory layout) and never credentials in a URL.
 *   /home/me/Iris/eval/review-data   → eval/review-data
 *   C:\Users\me\Iris\eval\review-data → eval/review-data
 *   /tmp/other/store                  → …/other/store
 *   https://user:pw@lf.example/x      → https://lf.example
 * @param {string | null | undefined} location
 * @param {string} [root]  project root; a location inside it is shown relative to it
 */
export function displayStoreLocation(location, root) {
  if (!location) return '';
  const text = String(location).trim();
  if (/^https?:\/\//i.test(text)) {
    try { return new URL(text).origin; } catch { return text.replace(/\/\/[^@/]*@/, '//'); }
  }
  const absolute = /^(?:\/|[A-Za-z]:[\\/]|~[\\/]|\\\\)/.test(text);
  if (!absolute) return text.replace(/\\/g, '/');
  const normalized = text.replace(/\\/g, '/').replace(/\/+$/, '');
  if (root) {
    const base = String(root).replace(/\\/g, '/').replace(/\/+$/, '');
    if (normalized === base) return '.';
    if (normalized.startsWith(`${base}/`)) return normalized.slice(base.length + 1);
  }
  const marker = normalized.lastIndexOf('/eval/');
  if (marker >= 0) return normalized.slice(marker + 1);
  const parts = normalized.split('/').filter(Boolean);
  return `…/${parts.slice(-2).join('/')}`;
}
