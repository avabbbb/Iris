// The frozen generation library on disk (评测工作台 → 生成). Read-only for media and the manifest;
// labels are append-only JSONL next to the manifest. Default directory eval/review-data/gen-library/
// (gitignored with the rest of eval/review-data/) or IRIS_GEN_LIBRARY. Nothing here generates or calls a model.

import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isoTime } from './shape.mjs';
import { GEN_ANNOTATION_SCHEMA, GEN_COMPARISON_SCHEMA, genAnnotationError, genComparisonError, genExportJsonl, genMediaType, latestGenAnnotations, latestGenComparisons, parseGenManifest, safeLibraryPath } from './gen-shape.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULT_GEN_LIBRARY_DIR = join(REPO_ROOT, 'eval', 'review-data', 'gen-library');

function readJsonl(file) {
  if (!existsSync(file)) return [];
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* torn line */ }
  }
  return out;
}

export class GenLibraryStore {
  constructor({ dir = DEFAULT_GEN_LIBRARY_DIR } = {}) {
    this.dir = resolve(dir);
    this.files = {
      manifest: join(this.dir, 'manifest.jsonl'),
      labels: join(this.dir, 'labels.jsonl'),
      comparisons: join(this.dir, 'comparisons.jsonl'),
      checks: join(this.dir, 'creative-checks.json'),
      export: join(this.dir, 'annotations.export.jsonl'),
    };
  }

  configured() {
    return existsSync(this.files.manifest);
  }

  /** { items, problems } from manifest.jsonl; an absent manifest is an empty library, not an error. */
  read() {
    if (!this.configured()) return { items: [], problems: [] };
    return parseGenManifest(readFileSync(this.files.manifest, 'utf8'));
  }

  info() {
    return { location: this.dir, items: this.read().items.length, configured: this.configured() };
  }

  async listItems() {
    return this.read().items;
  }

  /**
   * Absolute path and content type of a media / reference file, or null. Only paths inside the library
   * directory (after resolving symlinks) and only media types: the dev API never serves anything else.
   */
  mediaFile(relative) {
    const clean = safeLibraryPath(relative);
    const type = clean ? genMediaType(clean) : null;
    if (!clean || !type) return null;
    const file = join(this.dir, ...clean.split('/'));
    if (!existsSync(file)) return null;
    let real;
    let base;
    try { real = realpathSync(file); base = realpathSync(this.dir); } catch { return null; }
    if (real !== base && !real.startsWith(base + sep)) return null;
    if (!statSync(real).isFile()) return null;
    return { path: real, type };
  }

  async saveAnnotation(annotation) {
    const row = { schema: GEN_ANNOTATION_SCHEMA, ...annotation, timestamp: annotation?.timestamp || isoTime() };
    const problem = genAnnotationError(row);
    if (problem) throw Object.assign(new Error(problem), { code: 'INVALID_ANNOTATION' });
    if (!this.read().items.some(item => item.id === row.itemId)) throw Object.assign(new Error(`unknown item ${row.itemId}`), { code: 'INVALID_ANNOTATION' });
    mkdirSync(this.dir, { recursive: true });
    appendFileSync(this.files.labels, JSON.stringify(row) + '\n');
    return row;
  }

  /** Anonymous A/B: both items must exist and share the comparison's group. Append-only comparisons.jsonl. */
  async saveComparison(comparison) {
    const row = { schema: GEN_COMPARISON_SCHEMA, ...comparison, timestamp: comparison?.timestamp || isoTime() };
    const problem = genComparisonError(row);
    if (problem) throw Object.assign(new Error(problem), { code: 'INVALID_ANNOTATION' });
    const byId = new Map(this.read().items.map(item => [item.id, item]));
    if (byId.get(row.a)?.group !== row.group || byId.get(row.b)?.group !== row.group) throw Object.assign(new Error('a and b must be items of the same group'), { code: 'INVALID_ANNOTATION' });
    mkdirSync(this.dir, { recursive: true });
    appendFileSync(this.files.comparisons, JSON.stringify(row) + '\n');
    return row;
  }

  /**
   * Measured checks per item written by eval/creative/probe.mjs (`--library DIR` → creative-checks.json, local only),
   * or null when the probe has not been run on this library.
   */
  async listChecks() {
    if (!existsSync(this.files.checks)) return null;
    try {
      const doc = JSON.parse(readFileSync(this.files.checks, 'utf8'));
      return doc?.schema === 'iris.creative-checks/1' && Array.isArray(doc.items) ? doc : null;
    } catch { return null; }
  }

  /** Newest comparison per (pair, reviewer, mode). */
  async listComparisons() {
    return latestGenComparisons(readJsonl(this.files.comparisons));
  }

  /** Newest label per (item, reviewer). */
  async listAnnotations() {
    return latestGenAnnotations(readJsonl(this.files.labels));
  }

  /** The flat export text; `write` also saves it as annotations.export.jsonl in the library. */
  async exportAnnotations({ write = false, reviewer } = {}) {
    const rows = (await this.listAnnotations()).filter(row => !reviewer || row.reviewer === reviewer);
    const text = genExportJsonl(rows, this.read().items);
    if (write) writeFileSync(this.files.export, text);
    return text;
  }
}

export function createGenLibraryStore({ env = process.env, dir = undefined } = {}) {
  return new GenLibraryStore({ dir: dir ?? env.IRIS_GEN_LIBRARY ?? DEFAULT_GEN_LIBRARY_DIR });
}
