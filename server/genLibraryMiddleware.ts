/**
 * Dev-server API for the eval workbench's 生成 queue (连接 → 评测 → 评测工作台 → 生成). `npm run dev` only,
 * mounted by evalReviewPlugin. Reads the frozen generation library (eval/review-data/gen-library/ or
 * IRIS_GEN_LIBRARY): manifest + media stay on this machine, labels are appended next to the manifest.
 *
 *   GET  /__iris_eval/gen/info                         location (never absolute), item count, configured
 *   GET  /__iris_eval/gen/items                        manifest rows
 *   GET  /__iris_eval/gen/media/<path>                 a media / reference file inside the library (media types only; HEAD and byte ranges)
 *   GET  /__iris_eval/gen/annotations                  newest label per (item, reviewer)
 *   POST /__iris_eval/gen/annotations                  save one label (通过 / 不通过 / 无法判断 + critique)
 *   GET  /__iris_eval/gen/export/annotations.export.jsonl  flat export (also written into the library)
 *   GET  /__iris_eval/gen/comparisons                  newest anonymous A/B choice per (pair, reviewer, mode)
 *   GET  /__iris_eval/gen/checks                       measured checks per item (creative-checks.json from eval/creative/probe.mjs), or null
 *   POST /__iris_eval/gen/comparisons                  save one (A 更好 / B 更好 / 差不多 / 都不能用 + optional reason)
 */
import { createReadStream, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect } from 'vite';
import { displayStoreLocation } from '../eval/review/shape.mjs';
import type { GenAnnotation, GenChecksDocument, GenComparison, GenItem } from '../types/evalGen';

export const GEN_LIBRARY_PREFIX = '/__iris_eval/gen/';
const MAX_BODY = 64_000;

export interface GenLibraryBackend {
  info(): { location: string; items: number; configured: boolean };
  listItems(): Promise<GenItem[]>;
  mediaFile(relative: string): { path: string; type: string } | null;
  listAnnotations(): Promise<GenAnnotation[]>;
  saveAnnotation(annotation: GenAnnotation): Promise<GenAnnotation>;
  exportAnnotations(options?: { write?: boolean }): Promise<string>;
  listComparisons?(): Promise<GenComparison[]>;
  saveComparison?(comparison: GenComparison): Promise<GenComparison>;
  listChecks?(): Promise<GenChecksDocument | null>;
}

function send(res: ServerResponse, status: number, body: unknown, type = 'application/json; charset=utf-8') {
  res.statusCode = status;
  res.setHeader('content-type', type);
  res.setHeader('cache-control', 'no-store');
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw Object.assign(new Error('body too large'), { status: 413 });
    chunks.push(chunk as Buffer);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

/** Stream a library file; byte ranges so a <video> can seek. */
function serveFile(req: IncomingMessage, res: ServerResponse, file: { path: string; type: string }, headOnly: boolean) {
  const size = statSync(file.path).size;
  res.setHeader('content-type', file.type);
  res.setHeader('cache-control', 'private, max-age=300');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('accept-ranges', 'bytes');
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? '').trim());
  let start = 0;
  let end = size - 1;
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = Number(range[1]); end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1; } else { start = Math.max(size - Number(range[2]), 0); }
    if (start > end || start >= size) {
      res.statusCode = 416;
      res.setHeader('content-range', `bytes */${size}`);
      res.end();
      return;
    }
    res.statusCode = 206;
    res.setHeader('content-range', `bytes ${start}-${end}/${size}`);
  } else {
    res.statusCode = 200;
  }
  res.setHeader('content-length', String(end - start + 1));
  if (headOnly || size === 0) { res.end(); return; }
  createReadStream(file.path, { start, end }).on('error', () => res.destroy()).pipe(res);
}

function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

export function createGenLibraryMiddleware(getLibrary: () => GenLibraryBackend, root: string = process.cwd()): Connect.NextHandleFunction {
  return (req, res, next) => {
    const raw = (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? '';
    if (!raw.startsWith(GEN_LIBRARY_PREFIX)) return next();
    const path = raw.slice(GEN_LIBRARY_PREFIX.length).split('?')[0];
    const method = (req.method || 'GET').toUpperCase();
    void (async () => {
      try {
        const library = getLibrary();
        if (method === 'POST' && !sameOrigin(req)) return send(res, 403, { ok: false, error: 'cross-origin write refused' });
        if (method === 'GET' && path === 'info') {
          const info = library.info();
          return send(res, 200, { ok: true, library: { ...info, location: displayStoreLocation(info.location, root) } });
        }
        if (method === 'GET' && path === 'items') return send(res, 200, { ok: true, items: await library.listItems() });
        if ((method === 'GET' || method === 'HEAD') && path.startsWith('media/')) {
          let relative = '';
          try { relative = decodeURIComponent(path.slice('media/'.length)); } catch { return send(res, 400, { ok: false, error: 'bad path' }); }
          const file = library.mediaFile(relative);
          if (!file) return send(res, 404, { ok: false, error: 'media not found' });
          serveFile(req, res, file, method === 'HEAD');
          return undefined;
        }
        if (method === 'GET' && path === 'annotations') return send(res, 200, { ok: true, annotations: await library.listAnnotations() });
        if (method === 'POST' && path === 'annotations') {
          const body = (await readJson(req)) as GenAnnotation;
          const saved = await library.saveAnnotation(body).catch((error: { code?: string; message?: string }) => {
            if (error?.code === 'INVALID_ANNOTATION') throw Object.assign(new Error(error.message), { status: 400 });
            throw error;
          });
          return send(res, 200, { ok: true, annotation: saved });
        }
        if (method === 'GET' && path === 'checks') return send(res, 200, { ok: true, checks: library.listChecks ? await library.listChecks() : null });
        if (method === 'GET' && path === 'comparisons') return send(res, 200, { ok: true, comparisons: library.listComparisons ? await library.listComparisons() : [] });
        if (method === 'POST' && path === 'comparisons') {
          if (!library.saveComparison) return send(res, 404, { ok: false, error: 'comparisons not supported' });
          const body = (await readJson(req)) as GenComparison;
          const saved = await library.saveComparison(body).catch((error: { code?: string; message?: string }) => {
            if (error?.code === 'INVALID_ANNOTATION') throw Object.assign(new Error(error.message), { status: 400 });
            throw error;
          });
          return send(res, 200, { ok: true, comparison: saved });
        }
        if (method === 'GET' && path === 'export/annotations.export.jsonl') {
          return send(res, 200, await library.exportAnnotations({ write: true }), 'application/x-ndjson; charset=utf-8');
        }
        return send(res, 404, { ok: false, error: 'unknown generation library route' });
      } catch (error) {
        const status = (error as { status?: number })?.status ?? 500;
        return send(res, status, { ok: false, error: (error as Error)?.message ?? String(error) });
      }
    })();
  };
}
