import { describe, expect, it } from 'vitest';
import { describeRepair, triageDroppedFilesBatch } from '../services/localMediaFirstMinute';
import { triageAssetBatch } from '../services/assetTriage';

function pngBytes(width: number, height: number, salt = 0): Uint8Array {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  bytes[33] = salt;
  return bytes;
}

describe('import button: odd-dimension images (bug 2026-12-10)', () => {
  it('keeps odd-size images on import and does not call them "syntax repaired"', async () => {
    const files = [
      new File([pngBytes(1081, 721, 1)], 'odd_1081x721.png', { type: 'image/png' }),
      new File([pngBytes(1023, 1024, 2)], 'odd_w.png', { type: 'image/png' }),
      new File([pngBytes(1024, 1024, 3)], 'even.png', { type: 'image/png' }),
    ];
    const triage = await triageDroppedFilesBatch(files, 'zho');
    expect(triage.keptMediaFiles.map(f => f.name).sort()).toEqual(['even.png', 'odd_1081x721.png', 'odd_w.png']);
    expect(triage.quarantinedCount).toBe(0);
    expect(triage.repairedCount).toBe(0);
    expect(triage.summaryMarkdown).not.toContain('修复语法');
    expect(triage.manifest.assets.every(a => !a.issues.some(i => i.code === 'odd_dimensions_for_h264'))).toBe(true);
  });

  it('JSON repair note says what was repaired; generic triage still emits the H.264 pad hint for video prep', async () => {
    const manifest = await triageAssetBatch([
      { path: 'cfg.json', bytes: new TextEncoder().encode('{"a":1,}') },
      { path: 'odd.png', bytes: pngBytes(1081, 721) },
    ], { checkH264EvenDimensions: true });
    const json = manifest.assets.find(a => a.fileName === 'cfg.json')!;
    const odd = manifest.assets.find(a => a.fileName === 'odd.png')!;
    expect(describeRepair(json, true)).toContain('尾逗号');
    expect(odd.ffmpegNormalizeFilter).toBe('pad=ceil(iw/2)*2:ceil(ih/2)*2');
    expect(describeRepair(odd, true)).toContain('图片本身照常可用');
    expect(describeRepair(odd, true)).not.toContain('语法');
  });
});
