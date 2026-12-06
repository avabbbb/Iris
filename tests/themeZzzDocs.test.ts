// Guard: the design doc, changelog and blog describe the dark-only ZZZ theme that the tokens implement (dark only since
// 2026-12-01, like TapNow)
// (DESIGN.md is the single visual source of truth; AGENTS.md requires a blog post per push to main).
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

describe('docs · dark-only ZZZ theme', () => {
  it('DESIGN.md is dark only with the mint-green accent, black label and the §17 detail vocabulary', () => {
    const design = read('docs/design/DESIGN.md');
    expect(design).toMatch(/Iris 只有暗色/);
    expect(design).toMatch(/`ThemeMode = 'dark'`/);
    expect(design).toMatch(/\| 强调 · 主操作 · 进度 · 成功 \| 薄荷青 `#3ad9c9`/);
    expect(design).not.toMatch(/`#19c8b9`|`#f5f5f7`/);
    expect(design).toMatch(/`--isl-on-accent`/);
    // 2026-12-03: the ZZZ detail vocabulary was withdrawn; §17 is the Craft language.
    expect(design).toMatch(/## 17\. Craft 语言/);
    for (const tok of ['--craft-r-xs/sm/md/lg/xl', '--craft-content', '--craft-d-1…4', 'tests/visualCraft.test.ts']) expect(design, tok).toContain(tok);
    expect(design).toMatch(/内层圆角 = 外层圆角 − 内边距/);
    expect(design).toMatch(/默认圆角矩形；\*\*胶囊（`999px`）只在参考原作用胶囊 \/ 圆的地方用\*\*/);
    expect(design).not.toMatch(/圆角矩形，不是胶囊/);
    expect(design).not.toMatch(/styles\/zzz\.css/);
    expect(design).not.toMatch(/\| App 底 \| `#f5f5f7` \| `#131210`/);
  });

  it('changelog and blog record the change', () => {
    expect(read('CHANGELOG.md').split('## Unreleased')[1]).toMatch(/暗色成为默认主题/);
    expect(existsSync(resolve(root, 'docs/blog/2026-12-01-zzz-dark-default.md'))).toBe(true);
    expect(read('docs/index.md')).toContain('blog/2026-12-01-zzz-dark-default.md');
    expect(read('CHANGELOG.md').split('## Unreleased')[1]).toMatch(/Iris 只有暗色/);
    expect(read('docs/index.md')).toContain('blog/2026-12-01-dark-only.md');
  });
});
