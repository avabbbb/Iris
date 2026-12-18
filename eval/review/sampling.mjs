import { isoTime } from './shape.mjs';

// Review batches (error discovery): start with ~20 traces, about 65% cluster representatives and
// 35% random draws, and keep adding batches until reviewing stops turning up new failure modes.
// Clusters are cheap and embedding-free: family + the set of check types that failed.

/** Small seeded PRNG (mulberry32) so a batch is reproducible from its seed. */
export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, random) {
  const out = [...list];
  for (let index = out.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [out[index], out[swap]] = [out[swap], out[index]];
  }
  return out;
}

/**
 * @param {Array<{id:string, clusterKey:string}>} traces  summaries or traces
 * @param {object} options
 * @param {number} [options.size=20]
 * @param {number} [options.clusterShare=0.65]
 * @param {number} [options.seed]
 * @param {Iterable<string>} [options.exclude]  trace ids already in earlier batches
 * @returns {{ id: string, createdAt: string, seed: number, traceIds: string[], picks: Array<{traceId:string, reason:'cluster'|'random'}> }}
 */
export function sampleBatch(traces, { size = 20, clusterShare = 0.65, seed = Date.now() % 2147483647, exclude = [], now = new Date() } = {}) {
  const skip = new Set(exclude);
  const pool = traces.filter(trace => !skip.has(trace.id));
  const random = seededRandom(seed);
  const target = Math.min(size, pool.length);
  const clusterTarget = Math.round(target * clusterShare);

  // Representatives: one per cluster, largest clusters first, round-robin until the share is met.
  const clusters = new Map();
  for (const trace of shuffle(pool, random)) {
    const list = clusters.get(trace.clusterKey) ?? [];
    list.push(trace);
    clusters.set(trace.clusterKey, list);
  }
  const ordered = [...clusters.values()].sort((a, b) => b.length - a.length || String(a[0].clusterKey).localeCompare(String(b[0].clusterKey)));
  const picks = [];
  const taken = new Set();
  for (let round = 0; picks.length < clusterTarget; round += 1) {
    let added = false;
    for (const list of ordered) {
      if (picks.length >= clusterTarget) break;
      const trace = list[round];
      if (!trace) continue;
      picks.push({ traceId: trace.id, reason: 'cluster' });
      taken.add(trace.id);
      added = true;
    }
    if (!added) break;
  }
  // Random draws from whatever is left.
  for (const trace of shuffle(pool.filter(entry => !taken.has(entry.id)), random)) {
    if (picks.length >= target) break;
    picks.push({ traceId: trace.id, reason: 'random' });
    taken.add(trace.id);
  }
  const stamp = isoTime(now);
  return {
    id: `batch_${stamp.replace(/[-:.TZ]/g, '').slice(0, 14)}_${seed.toString(36)}`,
    createdAt: stamp,
    seed,
    traceIds: picks.map(pick => pick.traceId),
    picks,
  };
}
