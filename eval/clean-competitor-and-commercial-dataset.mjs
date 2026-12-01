#!/usr/bin/env node
// Cleans, scrubs (zero PII/credentials/OS-paths), normalizes, and packages real Playwright
// competitive interaction traces (TapNow >=100 + Hark Pro >=100) alongside Iris's 500-persona
// commercial dataset (`eval/datasets/iris-agent-commercial-v1`).

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(process.cwd());
const OUT_DIR = path.join(REPO_ROOT, 'eval', 'datasets', 'iris-agent-commercial-v1');
const SCRATCH_ROOT = process.env.IRIS_SCRATCH_DIR || 'C:/Users/ava/.gemini/antigravity-cli/brain/247edd83-1977-4e18-9788-846b16018b03/scratch';

const TAPNOW_RAW = path.join(SCRATCH_ROOT, 'tapnow-100plus', 'tapnow_interactions.jsonl');
const HARK_RAW = path.join(SCRATCH_ROOT, 'hark-100plus', 'hark_interactions.jsonl');
const IRIS_WALKTHROUGH = path.join(SCRATCH_ROOT, 'iris-recording', 'walkthrough-summary.json');

const REDACT_RULES = [
  [/\b1[3-9]\d{9}\b/g, '[REDACTED_PHONE]'],
  [/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, '[REDACTED_EMAIL]'],
  [/\bsk-[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_KEY]'],
  [/[A-Za-z]:\\Users\\[^"'\s]+/gi, '[REDACTED_PATH]'],
  [/\/Users\/[^"'\s]+/gi, '[REDACTED_PATH]'],
  [/(?:token|auth|session|key|code)=[^&\s"']+/gi, 'token=[REDACTED]'],
];

function scrubText(value) {
  let out = String(value ?? '');
  for (const [re, replacement] of REDACT_RULES) {
    out = out.replace(re, replacement);
  }
  return out;
}

function classifyTaxonomy(area, actionType, label) {
  const s = `${area} ${actionType} ${label}`.toLowerCase();
  if (/auth|login|session/.test(s)) return 'authentication';
  if (/search|query|ctrl\+k/.test(s)) return 'global_search';
  if (/asset|资产|file|library/.test(s)) return 'asset_management';
  if (/app|skill|template|模板|白模|3d/.test(s)) return 'skill_marketplace';
  if (/setting|pref|偏好|shortcut|connector|连接器|user_menu|account|usage|memory/.test(s)) return 'settings_and_connectors';
  if (/viewport|pan|zoom|fit|100%|shortcut/.test(s)) return 'canvas_viewport';
  if (/node|toolbar|icon|flip|翻转|media|video|image/.test(s)) return 'node_inspection_and_toolbar';
  if (/brush|圈|annot|circle/.test(s)) return 'visual_annotation';
  if (/composer|prompt|mention|thread|chat|timeline|conversation/.test(s)) return 'agent_conversation_and_composer';
  if (/project|canvas_entry|tree|switch|folder|新建|教程/.test(s)) return 'project_and_workspace_navigation';
  return 'ui_surface_affordance';
}

function readJsonl(filePath) {
  if (!fs.existsSync(filePath)) return [];
  return fs.readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .map(l => JSON.parse(l));
}

function cleanCompetitorStream(appName, rawRows) {
  const cleaned = [];
  let piiScrubbedCount = 0;
  let failedFilteredCount = 0;
  const byTaxonomy = {};
  const byActionType = {};
  const latencies = [];

  for (const row of rawRows) {
    if (row.outcome && row.outcome !== 'ok') {
      failedFilteredCount++;
      continue;
    }
    const rawStr = JSON.stringify(row);
    const scrubbedLabel = scrubText(row.elementLabel || '');
    const scrubbedDetail = scrubText(row.detail || '');
    const scrubbedUrl = scrubText(row.url || '').replace(/\/[0-9a-f]{20,}/gi, '/[PROJECT_ID]');
    if (scrubbedLabel !== String(row.elementLabel || '') || scrubbedDetail !== String(row.detail || '') || scrubbedUrl !== String(row.url || '')) {
      piiScrubbedCount++;
    }
    const taxonomy = classifyTaxonomy(row.area, row.actionType, scrubbedLabel);
    byTaxonomy[taxonomy] = (byTaxonomy[taxonomy] || 0) + 1;
    byActionType[row.actionType] = (byActionType[row.actionType] || 0) + 1;
    if (typeof row.latencyMs === 'number') latencies.push(row.latencyMs);

    const sha = crypto
      .createHash('sha256')
      .update(`${appName}|${row.step}|${row.area}|${row.actionType}|${scrubbedLabel}`)
      .digest('hex')
      .slice(0, 16);

    cleaned.push({
      id: `${appName}_${String(cleaned.length + 1).padStart(3, '0')}`,
      schemaVersion: 'iris.competitor-ui-trace/1',
      app: appName,
      step: row.step,
      area: row.area,
      taxonomy,
      actionType: row.actionType,
      elementLabel: scrubbedLabel,
      url: scrubbedUrl,
      latencyMs: row.latencyMs ?? 0,
      outcome: 'ok',
      ...(scrubbedDetail ? { detail: scrubbedDetail } : {}),
      ...(row.screenshot ? { checkpointScreenshot: row.screenshot } : {}),
      trace_sha256: sha,
    });
  }

  latencies.sort((a, b) => a - b);
  const p50 = latencies.length ? latencies[Math.floor(latencies.length * 0.5)] : 0;
  const p95 = latencies.length ? latencies[Math.floor(latencies.length * 0.95)] : 0;

  return {
    cleaned,
    stats: {
      app: appName,
      rawTotal: rawRows.length,
      failedFilteredCount,
      piiScrubbedCount,
      cleanTotal: cleaned.length,
      meets100PlusTarget: cleaned.length >= 100,
      p50LatencyMs: p50,
      p95LatencyMs: p95,
      byTaxonomy,
      byActionType,
    },
  };
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tapnow = cleanCompetitorStream('tapnow', readJsonl(TAPNOW_RAW));
  const hark = cleanCompetitorStream('hark_pro', readJsonl(HARK_RAW));

  if (tapnow.cleaned.length > 0) {
    fs.writeFileSync(
      path.join(OUT_DIR, 'competitor_tapnow_100plus_clean.jsonl'),
      tapnow.cleaned.map(r => JSON.stringify(r)).join('\n') + '\n',
      'utf8',
    );
  }
  if (hark.cleaned.length > 0) {
    fs.writeFileSync(
      path.join(OUT_DIR, 'competitor_hark_100plus_clean.jsonl'),
      hark.cleaned.map(r => JSON.stringify(r)).join('\n') + '\n',
      'utf8',
    );
  }

  const irisWalkthrough = fs.existsSync(IRIS_WALKTHROUGH) ? JSON.parse(fs.readFileSync(IRIS_WALKTHROUGH, 'utf8')) : null;
  const irisAuditPath = path.join(OUT_DIR, 'cleaning_audit.json');
  const irisAudit = fs.existsSync(irisAuditPath) ? JSON.parse(fs.readFileSync(irisAuditPath, 'utf8')) : null;

  const matrix = {
    schemaVersion: 'iris.competitor-benchmark-matrix/1',
    generatedAt: new Date().toISOString(),
    tapnow: tapnow.stats,
    harkPro: hark.stats,
    irisWalkthrough: irisWalkthrough
      ? {
          ok: irisWalkthrough.ok,
          videoBytes: irisWalkthrough.videoBytes,
          consoleErrorCount: irisWalkthrough.consoleErrorCount,
          pageErrorCount: irisWalkthrough.pageErrorCount,
          phasesCount: irisWalkthrough.phases?.length || 0,
        }
      : null,
    irisPersonaDataset: irisAudit?.audit || null,
  };

  fs.writeFileSync(path.join(OUT_DIR, 'competitor_benchmark_matrix.json'), JSON.stringify(matrix, null, 2), 'utf8');
  console.log(JSON.stringify(matrix, null, 2));
}

main();
