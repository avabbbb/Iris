// Browser-safe helpers for the frozen generation library (评测工作台 → 生成). No Node imports:
// components/evalReview imports this file directly; eval/review/gen-store.mjs uses it on disk.
//
// A library is a directory the reviewer keeps locally (never in the repo):
//   manifest.jsonl              one GenItem per line (types/evalGen.ts, eval/schema/gen-item.schema.json)
//   media/…, refs/…             the files the manifest points at, by path relative to the directory
//   labels.jsonl                append-only GenAnnotation rows written by the workbench (newest per item + reviewer wins)
//   annotations.export.jsonl    flat export for later steps (critic validation, repair loop), written on demand

export const GEN_ITEM_SCHEMA = 'iris.gen-item/1';
export const GEN_ANNOTATION_SCHEMA = 'iris.gen-annotation/1';
const KINDS = new Set(['image', 'video']);

/** A path inside the library: relative, forward slashes, no `..`, no scheme. Returns the clean path or null. */
export function safeLibraryPath(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/\\/g, '/');
  if (!text || text.startsWith('/') || /^[A-Za-z]:/.test(text) || /^[a-z][a-z0-9+.-]*:/i.test(text)) return null;
  const parts = text.split('/').filter(part => part && part !== '.');
  if (!parts.length || parts.some(part => part === '..')) return null;
  return parts.join('/');
}

/** Why a manifest row is unusable, or null. */
export function genItemError(row) {
  if (!row || typeof row !== 'object') return 'row must be an object';
  if (row.schema !== GEN_ITEM_SCHEMA) return `schema must be ${GEN_ITEM_SCHEMA}`;
  if (typeof row.id !== 'string' || !row.id) return 'id required';
  if (typeof row.group !== 'string' || !row.group) return 'group required';
  if (!KINDS.has(row.kind)) return 'kind must be image | video';
  if (!row.placeholder && !safeLibraryPath(row.media)) return 'media must be a path inside the library';
  if (row.brief !== null && typeof row.brief !== 'string') return 'brief must be a string or null';
  if (typeof row.source !== 'string' || !row.source) return 'source required';
  if (row.references !== undefined && !Array.isArray(row.references)) return 'references must be an array';
  for (const ref of row.references ?? []) {
    if (!ref || typeof ref !== 'object') return 'reference must be an object';
    if (ref.path !== null && !safeLibraryPath(ref.path)) return 'reference path must be inside the library or null';
  }
  return null;
}

/** Parse manifest.jsonl. Bad lines are reported, not thrown; a duplicate id keeps the first row. */
export function parseGenManifest(text) {
  const items = [];
  const problems = [];
  const seen = new Set();
  String(text ?? '').split('\n').forEach((line, index) => {
    if (!line.trim()) return;
    let row;
    try { row = JSON.parse(line); } catch { problems.push({ line: index + 1, error: 'not JSON' }); return; }
    const error = genItemError(row);
    if (error) { problems.push({ line: index + 1, id: row?.id, error }); return; }
    if (seen.has(row.id)) { problems.push({ line: index + 1, id: row.id, error: 'duplicate id' }); return; }
    seen.add(row.id);
    items.push({ ...row, media: row.placeholder ? (safeLibraryPath(row.media) ?? '') : safeLibraryPath(row.media), references: (row.references ?? []).map(ref => ({ ...ref, path: ref.path === null ? null : safeLibraryPath(ref.path) })) });
  });
  return { items, problems };
}

/** group → item ids, in manifest order. */
export function genGroups(items) {
  const groups = new Map();
  for (const item of items) groups.set(item.group, [...(groups.get(item.group) ?? []), item.id]);
  return groups;
}

/** Counts for the CLI and the queue header. */
export function genLibrarySummary(items) {
  const count = (pick) => items.reduce((acc, item) => { const key = pick(item) ?? 'unknown'; acc[key] = (acc[key] ?? 0) + 1; return acc; }, {});
  const groups = genGroups(items);
  return {
    items: items.length,
    byKind: count(item => item.kind),
    bySource: count(item => item.source),
    groups: groups.size,
    groupsWithVariants: [...groups.values()].filter(ids => ids.length > 1).length,
    withoutBrief: items.filter(item => !item.brief).length,
  };
}

/** Validate a label before it is stored. Returns an error string or null. */
export function genAnnotationError(annotation) {
  if (!annotation || typeof annotation !== 'object') return 'annotation must be an object';
  if (annotation.schema !== GEN_ANNOTATION_SCHEMA) return `schema must be ${GEN_ANNOTATION_SCHEMA}`;
  if (typeof annotation.itemId !== 'string' || !annotation.itemId) return 'itemId required';
  if (typeof annotation.group !== 'string' || !annotation.group) return 'group required';
  if (!['pass', 'fail', 'unknown'].includes(annotation.verdict)) return 'verdict must be pass | fail | unknown';
  if (typeof annotation.critique !== 'string') return 'critique must be a string';
  if (annotation.critique.length > 8000) return 'critique too long (max 8000)';
  if (typeof annotation.reviewer !== 'string' || !annotation.reviewer) return 'reviewer required';
  if (typeof annotation.timestamp !== 'string' || !annotation.timestamp) return 'timestamp required';
  return null;
}

/** Newest label per (item, reviewer), from append-only rows. */
export function latestGenAnnotations(rows) {
  const latest = new Map();
  for (const row of rows) if (!genAnnotationError(row)) latest.set(`${row.itemId}\u0000${row.reviewer}`, row);
  return [...latest.values()];
}

/** The flat export row; the manifest supplies kind / source / model / attempt when the item is known. */
export function genAnnotationExportRow(annotation, item) {
  return {
    item_id: annotation.itemId,
    group: annotation.group,
    kind: item?.kind ?? null,
    source: item?.source ?? null,
    model: item?.model ?? null,
    attempt: item?.attempt ?? null,
    verdict: annotation.verdict,
    critique: annotation.critique,
    reviewer: annotation.reviewer,
    timestamp: annotation.timestamp,
  };
}

export function genExportJsonl(annotations, items) {
  const byId = new Map(items.map(item => [item.id, item]));
  const rows = annotations.map(row => JSON.stringify(genAnnotationExportRow(row, byId.get(row.itemId))));
  return rows.join('\n') + (rows.length ? '\n' : '');
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', avif: 'image/avif', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4' };
/** Content type for a library file, or null when it is not a media type the workbench shows. */
export function genMediaType(path) {
  const ext = String(path ?? '').split('.').pop()?.toLowerCase() ?? '';
  return MIME[ext] ?? null;
}
