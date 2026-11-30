// Deterministic Local Image Processing & Pixel-Preserving QA Engine (H2 + H3).
// Pure RGBA Uint8ClampedArray algorithms — zero external dependencies, runs identically
// in browser Canvas 2D and Node/Vitest, guaranteeing:
//   1. Programmatic feathered mask generation (bbox / polygon) so Agent can drive localized edits.
//   2. Pixel-Preserving Masked Composite-Back: outside-mask pixels are mathematically locked to
//      source RGBA (outsideChangedPixels === 0, outsideMaxChannelDiff === 0), plus a red-overlay
//      pixel-diff heatmap for immediate visual verification.
//   3. Deterministic studio/uniform-backdrop cutout using border flood-fill + trimap alpha feathering
//      + foreground color decontamination (removes gray/green/white fringe).
//   4. Deterministic foreground-on-background compositing with directional key/rim lighting match
//      + optional soft background blur + black/white/red 3-up edgecheck QA strip.

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface NormalizedBoxRegion {
  kind: 'box';
  /** Normalized [0..1] top-left x, y and width, height. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NormalizedPolygonRegion {
  kind: 'polygon';
  /** Normalized [0..1] vertices. */
  points: ReadonlyArray<{ x: number; y: number }>;
}

export type MaskRegion = NormalizedBoxRegion | NormalizedPolygonRegion;

export interface PixelDiffAudit {
  width: number;
  height: number;
  totalPixels: number;
  maskPixels: number;
  outsideMaskPixels: number;
  outsideChangedPixels: number;
  outsideMaxChannelDiff: number;
  changedPixels: number;
  changedPercent: number;
  changedBounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

export interface MaskedCompositeBackResult {
  /** Final image where every pixel with mask === 0 is byte-identical to source. */
  repaired: RgbaImage;
  /** Grayscale source with bright red highlight on modified pixels for visual QA. */
  diffHeatmap: RgbaImage;
  audit: PixelDiffAudit;
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function pointInPolygon(px: number, py: number, poly: ReadonlyArray<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Separable 1D box blur on a single-channel Float32Array (used for smooth feathering & trimap alpha). */
function boxBlurScalar(src: Float32Array, width: number, height: number, radius: number): Float32Array {
  const r = Math.max(0, Math.round(radius));
  if (r === 0) return new Float32Array(src);
  const tmp = new Float32Array(width * height);
  const dst = new Float32Array(width * height);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let acc = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(r, width - 1); x++) {
      acc += src[row + x];
      count++;
    }
    for (let x = 0; x < width; x++) {
      tmp[row + x] = acc / count;
      const right = x + r + 1;
      if (right < width) { acc += src[row + right]; count++; }
      const left = x - r;
      if (left >= 0) { acc -= src[row + left]; count--; }
    }
  }

  // Vertical pass
  for (let x = 0; x < width; x++) {
    let acc = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(r, height - 1); y++) {
      acc += tmp[y * width + x];
      count++;
    }
    for (let y = 0; y < height; y++) {
      dst[y * width + x] = acc / count;
      const bottom = y + r + 1;
      if (bottom < height) { acc += tmp[bottom * width + x]; count++; }
      const top = y - r;
      if (top >= 0) { acc -= tmp[top * width + x]; count--; }
    }
  }
  return dst;
}

/**
 * Generate a feathered single-channel mask (`0..255` stored in R/G/B, A=255) from normalized
 * bounding boxes and/or polygons. Strict interior feather: pixels outside the union of regions
 * remain strictly `0` (so authorized edit boundaries are never expanded outside the requested footprint).
 */
export function buildFeatheredMaskRgba(
  width: number,
  height: number,
  regions: readonly MaskRegion[],
  options: { featherPx?: number; invert?: boolean } = {},
): RgbaImage {
  const count = width * height;
  const hard = new Uint8Array(count);

  const pixelPolys = regions
    .filter((r): r is NormalizedPolygonRegion => r.kind === 'polygon' && r.points.length >= 3)
    .map(r => r.points.map(p => ({ x: p.x * width, y: p.y * height })));
  const pixelBoxes = regions
    .filter((r): r is NormalizedBoxRegion => r.kind === 'box')
    .map(r => ({
      x0: Math.max(0, Math.floor(r.x * width)),
      y0: Math.max(0, Math.floor(r.y * height)),
      x1: Math.min(width, Math.ceil((r.x + r.width) * width)),
      y1: Math.min(height, Math.ceil((r.y + r.height) * height)),
    }));

  for (const box of pixelBoxes) {
    for (let y = box.y0; y < box.y1; y++) {
      const row = y * width;
      for (let x = box.x0; x < box.x1; x++) hard[row + x] = 1;
    }
  }

  for (const poly of pixelPolys) {
    let minX = width, minY = height, maxX = 0, maxY = 0;
    for (const pt of poly) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
    const x0 = Math.max(0, Math.floor(minX));
    const y0 = Math.max(0, Math.floor(minY));
    const x1 = Math.min(width - 1, Math.ceil(maxX));
    const y1 = Math.min(height - 1, Math.ceil(maxY));
    for (let y = y0; y <= y1; y++) {
      const row = y * width;
      for (let x = x0; x <= x1; x++) {
        if (pointInPolygon(x + 0.5, y + 0.5, poly)) hard[row + x] = 1;
      }
    }
  }

  const rawFloat = new Float32Array(count);
  for (let i = 0; i < count; i++) rawFloat[i] = hard[i];
  const feather = Math.max(0, Math.min(64, Math.round(options.featherPx ?? 4)));
  const soft = feather > 0 ? boxBlurScalar(boxBlurScalar(rawFloat, width, height, Math.ceil(feather / 2)), width, height, Math.floor(feather / 2)) : rawFloat;

  const data = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++) {
    // Interior-only feather: outside hard footprint stays strictly 0!
    let v = hard[i] === 0 ? 0 : soft[i];
    if (options.invert) v = 1 - v;
    const byte = clampByte(v * 255);
    const o = i * 4;
    data[o] = byte;
    data[o + 1] = byte;
    data[o + 2] = byte;
    data[o + 3] = 255;
  }
  return { width, height, data };
}

/**
 * Pixel-Preserving Masked Composite-Back + Exact Diff Audit + Red-Overlay Visual Heatmap (H3).
 * Guarantees that every pixel where `mask.R === 0` is copied byte-identically from `source`,
 * eliminating provider face/background drift during localized image repair.
 */
export function applyMaskedCompositeBackAndDiff(
  source: RgbaImage,
  edited: RgbaImage,
  mask: RgbaImage,
): MaskedCompositeBackResult {
  if (source.width !== edited.width || source.height !== edited.height) {
    throw new Error(`Dimensions mismatch: source=${source.width}x${source.height}, edited=${edited.width}x${edited.height}`);
  }
  if (source.width !== mask.width || source.height !== mask.height) {
    throw new Error(`Mask dimensions mismatch: source=${source.width}x${source.height}, mask=${mask.width}x${mask.height}`);
  }

  const { width, height } = source;
  const totalPixels = width * height;
  const out = new Uint8ClampedArray(source.data.length);
  const heat = new Uint8ClampedArray(source.data.length);

  let maskPixels = 0;
  let outsideMaskPixels = 0;
  let outsideChangedPixels = 0;
  let outsideMaxChannelDiff = 0;
  let changedPixels = 0;
  let minX = width, minY = height, maxX = -1, maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const o = idx * 4;
      const mVal = mask.data[o]; // 0..255 white = authorized repair zone
      const sr = source.data[o];
      const sg = source.data[o + 1];
      const sb = source.data[o + 2];
      const sa = source.data[o + 3];

      let dr = sr, dg = sg, db = sb, da = sa;
      if (mVal > 0) {
        maskPixels++;
        const a = mVal / 255;
        dr = clampByte(sr * (1 - a) + edited.data[o] * a);
        dg = clampByte(sg * (1 - a) + edited.data[o + 1] * a);
        db = clampByte(sb * (1 - a) + edited.data[o + 2] * a);
        da = clampByte(sa * (1 - a) + edited.data[o + 3] * a);
      } else {
        outsideMaskPixels++;
      }

      out[o] = dr;
      out[o + 1] = dg;
      out[o + 2] = db;
      out[o + 3] = da;

      const diff = Math.max(Math.abs(sr - dr), Math.abs(sg - dg), Math.abs(sb - db), Math.abs(sa - da));
      const luma = clampByte((sr * 0.299 + sg * 0.587 + sb * 0.114) * 0.45);
      if (mVal === 0 && diff > 0) {
        outsideChangedPixels++;
        if (diff > outsideMaxChannelDiff) outsideMaxChannelDiff = diff;
      }
      if (diff > 0) {
        changedPixels++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        const boost = Math.min(1, 0.45 + (diff / 255) * 0.55);
        heat[o] = clampByte(luma * (1 - boost) + 245 * boost);
        heat[o + 1] = clampByte(luma * (1 - boost) + 56 * boost);
        heat[o + 2] = clampByte(luma * (1 - boost) + 56 * boost);
        heat[o + 3] = 255;
      } else {
        heat[o] = luma;
        heat[o + 1] = luma;
        heat[o + 2] = luma;
        heat[o + 3] = 255;
      }
    }
  }

  return {
    repaired: { width, height, data: out },
    diffHeatmap: { width, height, data: heat },
    audit: {
      width,
      height,
      totalPixels,
      maskPixels,
      outsideMaskPixels,
      outsideChangedPixels,
      outsideMaxChannelDiff,
      changedPixels,
      changedPercent: Number(((changedPixels / Math.max(1, totalPixels)) * 100).toFixed(3)),
      changedBounds: maxX >= minX ? { minX, minY, maxX, maxY } : null,
    },
  };
}

/**
 * Deterministic Studio / Uniform Backdrop Subject Cutout (H2).
 * Uses border-seeded flood-fill against sampled corner backdrop color (so interior pixels
 * matching the backdrop color are protected), soft trimap edge feathering, and foreground
 * color decontamination to strip gray/green/white halos.
 */
export function cutoutUniformBackdropRgba(
  source: RgbaImage,
  options: {
    /** Color distance threshold (0..255) for definite background. Default 28. */
    bgThreshold?: number;
    /** Soft transition band above bgThreshold for semi-transparent edges. Default 22. */
    softBand?: number;
    /** Optional explicit backdrop RGB; defaults to median of top-left / top-right corners. */
    backdropRgb?: [number, number, number];
    /** Feather radius in px for alpha transition. Default 2. */
    featherPx?: number;
  } = {},
): {
  cutout: RgbaImage;
  mask: RgbaImage;
  backdropRgb: [number, number, number];
  stats: { foregroundRatio: number; semiTransparentEdgePixels: number };
} {
  const { width, height, data } = source;
  const count = width * height;
  const bgThreshold = options.bgThreshold ?? 28;
  const softBand = options.softBand ?? 22;

  // Sample 12x12 patches from top-left and top-right corners for clean studio backdrop color
  let bgR = 0, bgG = 0, bgB = 0;
  if (options.backdropRgb) {
    [bgR, bgG, bgB] = options.backdropRgb;
  } else {
    let samples = 0;
    const patch = Math.min(12, Math.floor(width / 8), Math.floor(height / 8));
    for (let y = 0; y < Math.max(1, patch); y++) {
      for (let x = 0; x < Math.max(1, patch); x++) {
        for (const sx of [x, width - 1 - x]) {
          const o = (y * width + sx) * 4;
          bgR += data[o];
          bgG += data[o + 1];
          bgB += data[o + 2];
          samples++;
        }
      }
    }
    bgR /= Math.max(1, samples);
    bgG /= Math.max(1, samples);
    bgB /= Math.max(1, samples);
  }

  const distAt = (idx: number): number => {
    const o = idx * 4;
    const dr = data[o] - bgR;
    const dg = data[o + 1] - bgG;
    const db = data[o + 2] - bgB;
    return Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11);
  };

  const pixelGrad = (aIdx: number, bIdx: number): number => {
    const ao = aIdx * 4;
    const bo = bIdx * 4;
    return Math.max(
      Math.abs(data[ao] - data[bo]),
      Math.abs(data[ao + 1] - data[bo + 1]),
      Math.abs(data[ao + 2] - data[bo + 2]),
    );
  };

  // Chromaticity-aware distance to backdrop (handles soft studio spotlight vignette while blocking warm skin/collar leaks)
  const bgChromaRB = bgR - bgB;
  const bgChromaRG = bgR - bgG;
  const isBackdropPixel = (idx: number, limit: number, maxChroma: number): boolean => {
    const o = idx * 4;
    if (distAt(idx) > limit) return false;
    const dRB = Math.abs((data[o] - data[o + 2]) - bgChromaRB);
    const dRG = Math.abs((data[o] - data[o + 1]) - bgChromaRG);
    return dRB <= maxChroma && dRG <= maxChroma;
  };

  // BFS border flood-fill with tight step-gradient barrier (walks smoothly across studio vignette, stops cold at collar/hair/suit edges!)
  const isBg = new Uint8Array(count);
  const queue = new Int32Array(count);
  let qHead = 0;
  let qTail = 0;
  const floodLimit = bgThreshold + softBand * 0.9; // covers studio spotlight vignette (~45 luma delta)
  const maxChroma = 14;
  const maxStepGrad = 12;
  const trySeed = (x: number, y: number) => {
    const idx = y * width + x;
    if (isBg[idx]) return;
    if (isBackdropPixel(idx, floodLimit, maxChroma)) {
      isBg[idx] = 1;
      queue[qTail++] = idx;
    }
  };
  for (let x = 0; x < width; x++) {
    trySeed(x, 0);
    trySeed(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    trySeed(0, y);
    trySeed(width - 1, y);
  }

  while (qHead < qTail) {
    const cur = queue[qHead++];
    const cx = cur % width;
    const cy = (cur - cx) / width;
    const tryPush = (n: number) => {
      if (!isBg[n] && isBackdropPixel(n, floodLimit, maxChroma) && pixelGrad(cur, n) <= maxStepGrad) {
        isBg[n] = 1;
        queue[qTail++] = n;
      }
    };
    if (cx > 0) tryPush(cur - 1);
    if (cx + 1 < width) tryPush(cur + 1);
    if (cy > 0) tryPush(cur - width);
    if (cy + 1 < height) tryPush(cur + width);
  }

  // Pass 2: Detect enclosed studio backdrop holes (e.g. arm-torso triangular gaps on large portraits)
  // Only triggers on high-res photos (>= 256px) where enclosed gap is smooth neutral backdrop flanked by dark suit pixels
  if (width >= 256 && height >= 256) {
    const minHolePx = Math.max(48, Math.round(count * 0.00007));
    const maxHolePx = Math.round(count * 0.03);
    const visitedHole = new Uint8Array(count);
    const holeQueue = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      if (isBg[i] || visitedHole[i]) continue;
      const x0 = i % width;
      const y0 = (i - x0) / width;
      if (y0 < height * 0.45) continue;
      if (!isBackdropPixel(i, floodLimit * 0.85, 10)) continue;
      const smooth =
        (x0 > 0 && pixelGrad(i, i - 1) <= 8) &&
        (x0 + 1 < width && pixelGrad(i, i + 1) <= 8) &&
        (y0 > 0 && pixelGrad(i, i - width) <= 8) &&
        (y0 + 1 < height && pixelGrad(i, i + width) <= 8);
      if (!smooth) continue;

      let hHead = 0, hTail = 0;
      let darkBorderHits = 0;
      let brightBorderHits = 0;
      let totalBorderHits = 0;
      const bgLuma = bgR * 0.299 + bgG * 0.587 + bgB * 0.114;
      visitedHole[i] = 1;
      holeQueue[hTail++] = i;
      while (hHead < hTail) {
        const cur = holeQueue[hHead++];
        const cx = cur % width;
        const cy = (cur - cx) / width;
        const checkN = (n: number) => {
          if (isBg[n] || visitedHole[n]) return;
          if (isBackdropPixel(n, floodLimit * 0.9, 12) && pixelGrad(cur, n) <= 14) {
            visitedHole[n] = 1;
            holeQueue[hTail++] = n;
          } else {
            totalBorderHits++;
            // Step 2px past anti-aliased edge to read true surrounding garment luminance
            const dx = (n % width) - cx;
            const dy = ((n - (n % width)) / width) - cy;
            const sx = Math.max(0, Math.min(width - 1, cx + dx * 3));
            const sy = Math.max(0, Math.min(height - 1, cy + dy * 3));
            const so = (sy * width + sx) * 4;
            const nLuma = data[so] * 0.299 + data[so + 1] * 0.587 + data[so + 2] * 0.114;
            if (nLuma < bgLuma - 18) darkBorderHits++;
            if (nLuma > bgLuma + 28) brightBorderHits++;
          }
        };
        if (cx > 0) checkN(cur - 1);
        if (cx + 1 < width) checkN(cur + 1);
        if (cy > 0) checkN(cur - width);
        if (cy + 1 < height) checkN(cur + width);
      }
      // Arm-torso gap is surrounded mostly by darker clothing/suit edges (never bright white shirt)
      if (
        hTail >= minHolePx &&
        hTail <= maxHolePx &&
        totalBorderHits > 0 &&
        darkBorderHits / totalBorderHits >= 0.72 &&
        brightBorderHits / totalBorderHits <= 0.12
      ) {
        for (let k = 0; k < hTail; k++) isBg[holeQueue[k]] = 1;
      }
    }
  }

  // Initial soft alpha: background = 0, edge pixels near bg = distance-graded, interior = 1
  const rawAlpha = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    if (isBg[i]) {
      rawAlpha[i] = 0;
    } else {
      const d = distAt(i);
      if (d < bgThreshold + softBand) {
        // Check if adjacent to background (only soften boundary ring!)
        const x = i % width;
        const y = (i - x) / width;
        const touchesBg =
          (x > 0 && isBg[i - 1]) ||
          (x + 1 < width && isBg[i + 1]) ||
          (y > 0 && isBg[i - width]) ||
          (y + 1 < height && isBg[i + width]);
        rawAlpha[i] = touchesBg ? Math.max(0, Math.min(1, (d - bgThreshold) / Math.max(1, softBand))) : 1;
      } else {
        rawAlpha[i] = 1;
      }
    }
  }

  const feather = Math.max(0, Math.min(8, Math.round(options.featherPx ?? 2)));
  const smoothAlpha = feather > 0 ? boxBlurScalar(rawAlpha, width, height, feather) : rawAlpha;

  const cutoutData = new Uint8ClampedArray(count * 4);
  const maskData = new Uint8ClampedArray(count * 4);
  let fgPixels = 0;
  let edgePixels = 0;

  for (let i = 0; i < count; i++) {
    // Keep definite background strictly 0 to prevent stray haze far from silhouette
    const a = isBg[i] && smoothAlpha[i] < 0.15 ? 0 : Math.max(0, Math.min(1, smoothAlpha[i]));
    const aByte = clampByte(a * 255);
    const o = i * 4;
    let r = data[o];
    let g = data[o + 1];
    let b = data[o + 2];

    // Color decontamination on semi-transparent boundary pixels: F = (C - (1 - a) * B) / a
    if (a > 0.05 && a < 0.96) {
      edgePixels++;
      r = clampByte((r - (1 - a) * bgR) / a);
      g = clampByte((g - (1 - a) * bgG) / a);
      b = clampByte((b - (1 - a) * bgB) / a);
    }
    if (a >= 0.5) fgPixels++;

    cutoutData[o] = aByte === 0 ? 0 : r;
    cutoutData[o + 1] = aByte === 0 ? 0 : g;
    cutoutData[o + 2] = aByte === 0 ? 0 : b;
    cutoutData[o + 3] = aByte;

    maskData[o] = aByte;
    maskData[o + 1] = aByte;
    maskData[o + 2] = aByte;
    maskData[o + 3] = 255;
  }

  return {
    cutout: { width, height, data: cutoutData },
    mask: { width, height, data: maskData },
    backdropRgb: [Math.round(bgR), Math.round(bgG), Math.round(bgB)],
    stats: {
      foregroundRatio: Number((fgPixels / Math.max(1, count)).toFixed(4)),
      semiTransparentEdgePixels: edgePixels,
    },
  };
}

/**
 * Deterministic RGBA Foreground-on-Background Compositing (H2).
 * Supports placement (normalized centerX, bottomY, heightRatio), directional warm window light
 * matching, subtle background depth blur, and generates a 3-up Black/White/Red edgecheck QA sheet.
 */
export function compositeForegroundRgba(
  background: RgbaImage,
  foreground: RgbaImage,
  options: {
    /** Normalized horizontal center in [0..1]. Default 0.68 (right-of-center presenter). */
    centerX?: number;
    /** Normalized bottom anchor in [0..1]. Default 1.0 (flush with bottom frame). */
    bottomY?: number;
    /** Target foreground height as fraction of background height. Default 0.85. */
    heightRatio?: number;
    /** Directional key light side for gentle exposure + warmth matching. Default 'left'. */
    lightDirection?: 'left' | 'right' | 'none';
    /** Warmth tint strength [0..0.25]. Default 0.08. */
    warmth?: number;
    /** Optional subtle background depth-of-field blur radius in px. Default 2. */
    backgroundBlurPx?: number;
  } = {},
): { composite: RgbaImage; edgeCheck: RgbaImage } {
  const bw = background.width;
  const bh = background.height;
  const centerX = options.centerX ?? 0.68;
  const bottomY = options.bottomY ?? 1.0;
  const heightRatio = Math.max(0.1, Math.min(1.5, options.heightRatio ?? 0.85));
  const lightDir = options.lightDirection ?? 'left';
  const warmth = Math.max(0, Math.min(0.25, options.warmth ?? 0.08));
  const blurPx = Math.max(0, Math.min(12, Math.round(options.backgroundBlurPx ?? 2)));

  // Optionally apply mild depth-of-field blur to background channels
  const out = new Uint8ClampedArray(background.data);
  if (blurPx > 0) {
    const n = bw * bh;
    for (let c = 0; c < 3; c++) {
      const ch = new Float32Array(n);
      for (let i = 0; i < n; i++) ch[i] = background.data[i * 4 + c];
      const blurred = boxBlurScalar(ch, bw, bh, blurPx);
      for (let i = 0; i < n; i++) out[i * 4 + c] = clampByte(blurred[i]);
    }
  }

  // Bilinear sample foreground onto destination rectangle
  const targetH = Math.max(1, Math.round(bh * heightRatio));
  const scale = targetH / Math.max(1, foreground.height);
  const targetW = Math.max(1, Math.round(foreground.width * scale));
  const dstX0 = Math.round(centerX * bw - targetW / 2);
  const dstY0 = Math.round(bottomY * bh - targetH);

  const xStart = Math.max(0, dstX0);
  const yStart = Math.max(0, dstY0);
  const xEnd = Math.min(bw, dstX0 + targetW);
  const yEnd = Math.min(bh, dstY0 + targetH);

  for (let y = yStart; y < yEnd; y++) {
    const fy = ((y - dstY0) / targetH) * (foreground.height - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(foreground.height - 1, y0 + 1);
    const wy = fy - y0;
    for (let x = xStart; x < xEnd; x++) {
      const fx = ((x - dstX0) / targetW) * (foreground.width - 1);
      const x0 = Math.floor(fx);
      const x1 = Math.min(foreground.width - 1, x0 + 1);
      const wx = fx - x0;
      const u = (x - dstX0) / Math.max(1, targetW); // 0=left edge of subject, 1=right edge

      const i00 = (y0 * foreground.width + x0) * 4;
      const i10 = (y0 * foreground.width + x1) * 4;
      const i01 = (y1 * foreground.width + x0) * 4;
      const i11 = (y1 * foreground.width + x1) * 4;

      const sample = (ch: number) =>
        (foreground.data[i00 + ch] * (1 - wx) + foreground.data[i10 + ch] * wx) * (1 - wy) +
        (foreground.data[i01 + ch] * (1 - wx) + foreground.data[i11 + ch] * wx) * wy;

      const fa = sample(3) / 255;
      if (fa <= 0.002) continue;

      let fr = sample(0);
      let fg = sample(1);
      let fb = sample(2);

      // Gentle directional window-light relighting (left bright warm -> right subtle shadow)
      if (lightDir !== 'none') {
        const sideFactor = lightDir === 'left' ? (1 - u) : u; // 1 on lit side, 0 on shadow side
        const exposure = 0.93 + sideFactor * 0.14;
        fr = fr * exposure * (1 + warmth * sideFactor);
        fg = fg * exposure * (1 + warmth * 0.35 * sideFactor);
        fb = fb * exposure * (1 - warmth * 0.5 * sideFactor);
      }

      const o = (y * bw + x) * 4;
      out[o] = clampByte(out[o] * (1 - fa) + fr * fa);
      out[o + 1] = clampByte(out[o + 1] * (1 - fa) + fg * fa);
      out[o + 2] = clampByte(out[o + 2] * (1 - fa) + fb * fa);
      out[o + 3] = 255;
    }
  }

  // Generate 3-up Black / White / Red edgecheck strip of foreground cutout for visual edge QA
  const stripW = Math.min(360, foreground.width);
  const stripH = Math.max(1, Math.round((stripW / Math.max(1, foreground.width)) * foreground.height));
  const ecW = stripW * 3;
  const ecH = stripH;
  const ecData = new Uint8ClampedArray(ecW * ecH * 4);
  const backdrops: Array<[number, number, number]> = [[12, 12, 14], [248, 248, 250], [220, 48, 48]];
  for (let panel = 0; panel < 3; panel++) {
    const [br, bg, bb] = backdrops[panel];
    for (let y = 0; y < stripH; y++) {
      const sy = Math.min(foreground.height - 1, Math.floor((y / stripH) * foreground.height));
      for (let x = 0; x < stripW; x++) {
        const sx = Math.min(foreground.width - 1, Math.floor((x / stripW) * foreground.width));
        const so = (sy * foreground.width + sx) * 4;
        const fa = foreground.data[so + 3] / 255;
        const doff = (y * ecW + (panel * stripW + x)) * 4;
        ecData[doff] = clampByte(br * (1 - fa) + foreground.data[so] * fa);
        ecData[doff + 1] = clampByte(bg * (1 - fa) + foreground.data[so + 1] * fa);
        ecData[doff + 2] = clampByte(bb * (1 - fa) + foreground.data[so + 2] * fa);
        ecData[doff + 3] = 255;
      }
    }
  }

  return {
    composite: { width: bw, height: bh, data: out },
    edgeCheck: { width: ecW, height: ecH, data: ecData },
  };
}
