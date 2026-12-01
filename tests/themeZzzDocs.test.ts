// Guard: the design doc, changelog and blog describe the dark-first ZZZ theme that the tokens implement
// (DESIGN.md is the single visual source of truth; AGENTS.md requires a blog post per push to main).
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

describe('docs · dark-first ZZZ theme', () => {
  it('DESIGN.md is dark-first with the mint-green accent, black label and the §17 detail vocabulary', () => {
    const design = read('docs/design/DESIGN.md');
    expect(design).toMatch(/暗色是默认设计语言/);
    expect(design).toMatch(/默认 `dark`[^\n]*DEFAULT_THEME_MODE/);
    expect(design).toMatch(/\| 强调 · 主操作 · 进度 · 成功 \| `#19c8b9` \| 薄荷青 `#3ad9c9`/);
    expect(design).toMatch(/`--isl-on-accent`/);
    expect(design).toMatch(/## 17\. ZZZ 细节词汇/);
    for (const cls of ['.isl-num', '.isl-eyebrow', '.isl-mono', '.isl-cut', '.isl-slant', '.isl-sticker', '.isl-ring', '.isl-crumbs', '.isl-switch', '.isl-kv', '.isl-mech']) {
      expect(design, cls).toContain('`' + cls);
    }
    expect(design).toMatch(/圆角矩形，不是胶囊/);
    expect(design).not.toMatch(/\| App 底 \| `#f5f5f7` \| `#131210`/);
  });

  it('changelog and blog record the change', () => {
    expect(read('CHANGELOG.md').split('## Unreleased')[1]).toMatch(/暗色成为默认主题/);
    expect(existsSync(resolve(root, 'docs/blog/2026-12-01-zzz-dark-default.md'))).toBe(true);
    expect(read('docs/index.md')).toContain('blog/2026-12-01-zzz-dark-default.md');
  });
});
