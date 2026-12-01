#!/usr/bin/env node
/**
 * Real-API Prompt Cache Live Verifier (`scripts/verify-live-prompt-cache.mjs`).
 *
 * Why this exists:
 *   Offline benchmarks (`eval/perf-benchmark.mjs`) can only prove LOCAL prefix byte-stability
 *   (0% -> 100%) and local JS prompt-assembly speedup. Real server-side KV Prompt Cache hits
 *   (`prompt_cache_hit_tokens` / `prompt_tokens_details.cached_tokens` / `cache_read_input_tokens`)
 *   and real network TTFT MUST be verified against a real LLM provider API!
 *
 * Usage (provide any one key via env; key is NEVER logged or written to disk):
 *   DEEPSEEK_API_KEY=... node scripts/verify-live-prompt-cache.mjs
 *   OPENAI_API_KEY=...   node scripts/verify-live-prompt-cache.mjs
 *   OPENROUTER_API_KEY=... node scripts/verify-live-prompt-cache.mjs
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

const root = path.resolve(process.cwd());
const require = createRequire(path.resolve(root, 'package.json'));
const { build } = require('esbuild');

function detectLiveRouteFromEnv() {
  if (process.env.DEEPSEEK_API_KEY) {
    return {
      provider: 'deepseek',
      model: process.env.IRIS_CACHE_TEST_MODEL || 'deepseek-chat',
      baseUrl: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1',
      apiKey: process.env.DEEPSEEK_API_KEY,
    };
  }
  if (process.env.OPENAI_API_KEY) {
    return {
      provider: 'openai',
      model: process.env.IRIS_CACHE_TEST_MODEL || 'gpt-4.1-mini',
      baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
      apiKey: process.env.OPENAI_API_KEY,
    };
  }
  if (process.env.OPENROUTER_API_KEY) {
    return {
      provider: 'openrouter',
      model: process.env.IRIS_CACHE_TEST_MODEL || 'anthropic/claude-sonnet-4',
      baseUrl: process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1',
      apiKey: process.env.OPENROUTER_API_KEY,
    };
  }
  return null;
}

async function loadIrisPromptModules() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-live-cache-'));
  const entry = path.join(tmpDir, 'entry.ts');
  const out = path.join(tmpDir, 'bundle.mjs');
  fs.writeFileSync(
    entry,
    `
    export * from ${JSON.stringify(path.join(root, 'services/promptCacheEngine.ts'))};
    export * from ${JSON.stringify(path.join(root, 'services/tokenUsage.ts'))};
    `,
    'utf8',
  );
  await build({
    entryPoints: [entry],
    outfile: out,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(out).href);
  return { mod, cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true }) };
}

async function sendTurn(route, body) {
  const t0 = performance.now();
  const res = await fetch(`${route.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${route.apiKey}`,
    },
    body: JSON.stringify({ ...body, stream: false }),
  });
  const elapsedMs = Number((performance.now() - t0).toFixed(1));
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${JSON.stringify(json?.error || json || 'unknown')}`);
  }
  return { elapsedMs, json };
}

async function main() {
  const route = detectLiveRouteFromEnv();
  if (!route) {
    console.log(JSON.stringify({
      status: 'NOT_RUN',
      reason: 'No live LLM API key found in environment (DEEPSEEK_API_KEY / OPENAI_API_KEY / OPENROUTER_API_KEY).',
      note: 'Offline benchmarks only verify local prefix stability (0% -> 100%) and local compilation speed. Pass a real API key via env to measure real server-side cachedInputTokens and real network TTFT.',
    }, null, 2));
    return;
  }

  const { mod, cleanup } = await loadIrisPromptModules();
  try {
    // Build a realistic >= 1,500-token immutable L0+L1 prefix so providers meet minimum cacheable token thresholds (1024+ tokens)
    const staticSystem = [
      'You are Iris Creative Agent operating on a spatial canvas. Reply in <= 12 words.',
      '## Deterministic Creative Standards\n' + 'Rule: Preserve user-pinned nodes, enforce spend/delete hard gates, verify outside-mask zero pixel drift, prefer deterministic $0 local tools before paid generation.\n'.repeat(45),
    ].join('\n\n');

    const cache = new mod.PromptCacheEngine();
    const compiled1 = cache.compile(
      { baseSystemPrompt: staticSystem },
      { projectId: 'live-cache-probe', versionKey: 'v1', projectBrief: 'Live Prompt Cache Probe' },
      { hostContext: 'Resolve 01:00:00:01', readSkillIds: [] },
    );
    const compiled2 = cache.compile(
      { baseSystemPrompt: staticSystem },
      { projectId: 'live-cache-probe', versionKey: 'v1', projectBrief: 'Live Prompt Cache Probe' },
      { hostContext: 'Resolve 01:00:05:12', readSkillIds: ['creative-media-prep'] },
    );

    const stability = mod.auditPromptPrefixStability([compiled1.stableSystemPrompt, compiled2.stableSystemPrompt]);
    const systemMsgs = cache.buildSystemMessages(compiled1.stableSystemPrompt, route);

    const makeBody = (compiled, userPrompt) => ({
      model: route.model,
      messages: [
        ...systemMsgs,
        { role: 'user', content: `${mod.formatTurnDeltaEnvelope({ hostContext: compiled.turnDeltaText })}\n\n${userPrompt}`.trim() },
      ],
      ...(mod.supportsOpenAiPromptCacheKey(route) ? { prompt_cache_key: compiled.promptCacheKey } : {}),
      temperature: 0,
      max_tokens: 32,
    });

    const turn1 = await sendTurn(route, makeBody(compiled1, 'Say "TURN_1_OK".'));
    const turn2 = await sendTurn(route, makeBody(compiled2, 'Say "TURN_2_OK".'));

    const u1 = mod.extractTokenUsage(turn1.json);
    const u2 = mod.extractTokenUsage(turn2.json);
    const hitRate2 = u2 && u2.inputTokens > 0 && u2.cachedInputTokens
      ? Number(((u2.cachedInputTokens / u2.inputTokens) * 100).toFixed(2))
      : 0;

    console.log(JSON.stringify({
      status: 'LIVE_VERIFIED',
      provider: route.provider,
      model: route.model,
      localPrefixStable: stability.stable,
      promptCacheKey: compiled1.promptCacheKey,
      turn1: { wallMs: turn1.elapsedMs, usage: u1 },
      turn2: { wallMs: turn2.elapsedMs, usage: u2, serverCacheHitPct: hitRate2 },
    }, null, 2));
  } finally {
    cleanup();
  }
}

await main();
