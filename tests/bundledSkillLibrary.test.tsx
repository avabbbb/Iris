import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SKILL_COPY, SkillCreditLine, creditSourceLabel, splitAuthor } from '../components/agent/skillHubParts';
import { createBundledSkillCatalog } from '../services/agentSkillCatalog';
import { buildSkillIndex, parseSkillFrontmatterBlock } from '../services/agentSkills';
import { getBundledProductionSkill, listBundledProductionSkills, parseBundledSkillPackage, SKILL_CATEGORIES } from '../services/productionSkillCatalog';
import { buildProductionSkillStarterPrompt } from '../services/productionSkillLaunch';

const skillsRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../.agents/skills');

const AV_SKILLS = [
  'ai-video-director',
  'beat-sync-editing',
  'lyric-writer',
  'make-the-film',
  'motion-art-direction',
  'seedance-prompt',
  'short-video-script',
  'subtitle-translation',
];

describe('bundled Skill library', () => {
  it('lists every bundled package, VOX first, each with a cover', () => {
    const skills = listBundledProductionSkills();
    const dirs = skills.map(skill => skill.dir);
    expect(dirs.slice(0, 2)).toEqual(['vox-director', 'still-mad']);
    expect(dirs).toEqual(expect.arrayContaining([...AV_SKILLS, 'creative-media-prep']));
    for (const skill of skills) {
      expect(skill.cover, `${skill.dir} cover`).toBeTruthy();
      const manifest = readFileSync(resolve(skillsRoot, skill.dir, 'flovart.skill.yaml'), 'utf8');
      const coverPath = /cover:\s*(\S+)/.exec(manifest)?.[1];
      expect(coverPath, `${skill.dir} declares a cover`).toBeTruthy();
      const size = statSync(resolve(skillsRoot, skill.dir, coverPath!)).size;
      expect(size, `${skill.dir} cover stays small`).toBeLessThan(80_000);
    }
  });

  it('tags every bundled Skill with at least one library category and features VOX only', () => {
    for (const skill of listBundledProductionSkills()) {
      expect(skill.tags.length, `${skill.dir} tags`).toBeGreaterThan(0);
      for (const tag of skill.tags) expect(SKILL_CATEGORIES).toContain(tag);
    }
    expect(listBundledProductionSkills().filter(skill => skill.featured).map(skill => skill.dir)).toEqual(['vox-director']);
    const manifest = readFileSync(resolve(skillsRoot, 'lyric-writer/flovart.skill.yaml'), 'utf8').replace(/tags: \[[^\]]*\]/, 'tags: [painting]');
    const openai = readFileSync(resolve(skillsRoot, 'lyric-writer/agents/openai.yaml'), 'utf8');
    expect(() => parseBundledSkillPackage('lyric-writer', { manifest, openai, skill: '---\nname: x\n---\n' })).toThrow();
  });

  it.each(['make-the-film', 'motion-art-direction'])('uses real upstream showcase frames for %s and credits them', dir => {
    const skill = listBundledProductionSkills().find(item => item.dir === dir)!;
    expect(skill.gallery).toHaveLength(5);
    expect(skill.coverCredit).toMatch(/上游/);
    expect(skill.credit.changes).toMatch(/截帧/);
    expect(readFileSync(resolve(skillsRoot, 'THIRD_PARTY_NOTICES.md'), 'utf8')).toContain(`\`${dir}\`: frames taken from the upstream`);
    for (const name of ['cover', 'gallery-1', 'gallery-5']) {
      expect(statSync(resolve(skillsRoot, dir, `assets/${name}.webp`)).size).toBeLessThan(80_000);
    }
  });

  it('uses the upstream VOX showcase as cover and gallery', () => {
    const vox = getBundledProductionSkill('community.vox-director');
    expect(vox?.gallery).toHaveLength(5);
    expect(vox?.credit).toMatchObject({
      author: 'Alisa Qian (@Alisa0808)',
      sourceUrl: 'https://github.com/Alisa0808/vox-director',
      license: 'MIT',
      commit: '6a85a7c341610442a6a5b1885e6e0217ab82a11f',
    });
    expect(readFileSync(resolve(skillsRoot, 'vox-director/LICENSE'), 'utf8')).toContain('Copyright (c) 2026 Alisa Qian');
  });

  it.each(AV_SKILLS)('credits the upstream author of %s everywhere it is required', dir => {
    const skill = listBundledProductionSkills().find(item => item.dir === dir)!;
    expect(skill.credit.adaptation).toBe('iris-adapted');
    expect(skill.credit.author).toBeTruthy();
    expect(skill.credit.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(skill.credit.permalink).toContain(skill.credit.commit);
    expect(skill.credit.changes).toBeTruthy();
    for (const file of skill.credit.notice!.split(',').map(item => item.trim())) {
      expect(existsSync(resolve(skillsRoot, dir, file)), `${dir}/${file}`).toBe(true);
    }
    const markdown = readFileSync(resolve(skillsRoot, dir, 'SKILL.md'), 'utf8');
    const front = parseSkillFrontmatterBlock(markdown);
    expect(front.name).toBe(dir);
    expect(front.license).toBe(skill.license);
    expect(markdown).toMatch(/\n {2}author: .+/);
    expect(markdown).toContain(`  source: ${skill.credit.sourceUrl}`);
    expect(markdown).toContain(`  commit: ${skill.credit.commit}`);
    expect(markdown).toMatch(/\n {2}adapted: .+/);
    expect(markdown).toContain(skill.credit.sourceUrl.replace('https://github.com/', ''));
    const upstream = readFileSync(resolve(skillsRoot, dir, 'references/upstream-SKILL.md'), 'utf8');
    expect(upstream).toContain(`${skill.credit.sourceUrl}/blob/${skill.credit.commit}/`);
    expect(markdown).not.toMatch(/API_KEY|api\.atlascloud\.ai/);
  });

  it('refuses an adapted manifest that leaves out the author', () => {
    const manifest = readFileSync(resolve(skillsRoot, 'make-the-film/flovart.skill.yaml'), 'utf8').replace(/\n {2}author: .+/, '');
    const openai = readFileSync(resolve(skillsRoot, 'make-the-film/agents/openai.yaml'), 'utf8');
    expect(() => parseBundledSkillPackage('make-the-film', { manifest, openai, skill: '---\nname: x\n---\n' })).toThrow(/provenance\.author/);
  });

  it('puts the new skills in the built-in Agent index', () => {
    const index = buildSkillIndex(createBundledSkillCatalog().list()).map(entry => entry.id);
    expect(index).toEqual(expect.arrayContaining(AV_SKILLS));
  });

  it('seeds a neutral confirmation line for adapted skills and keeps the VOX one', () => {
    const film = getBundledProductionSkill('community.make-the-film')!;
    const prompt = buildProductionSkillStarterPrompt({ id: film.id, displayName: film.displayName, inputs: film.inputs, confirmPrompt: film.confirmPrompt });
    expect(prompt).toContain('使用 $make-the-film');
    expect(prompt).toContain('先给我方案供确认');
    expect(prompt).not.toContain('3 套视觉主题');
    expect(buildProductionSkillStarterPrompt({ id: 'community.vox-director', displayName: 'VOX' })).toContain('3 套视觉主题');
  });
});

describe('splitAuthor', () => {
  it('splits a display name and its @handle', () => {
    expect(splitAuthor('Serge Shima (@smixs)')).toEqual({ name: 'Serge Shima', handle: '@smixs' });
    expect(splitAuthor('iart.ai')).toEqual({ name: 'iart.ai', handle: '' });
  });
});

describe('SkillCreditLine', () => {
  it('shows the author, a source link and the license', () => {
    const skill = getBundledProductionSkill('community.ai-video-director')!;
    render(<SkillCreditLine credit={skill.credit} copy={SKILL_COPY.zho} detailed />);
    expect(screen.getByText('作者 Serge Shima (@smixs)')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /来源 smixs\/visual-skills/ });
    expect(link).toHaveAttribute('href', skill.credit.permalink);
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByText('许可 CC-BY-4.0')).toBeInTheDocument();
    expect(screen.getByText(/已为 Iris 改编 · df65a20/)).toBeInTheDocument();
  });

  it('labels Iris-original skills without a source link', () => {
    const skill = getBundledProductionSkill('community.still-mad')!;
    render(<SkillCreditLine credit={skill.credit} copy={SKILL_COPY.zho} detailed />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Iris 原创')).toBeInTheDocument();
  });

  it('shortens GitHub URLs to owner/repo', () => {
    expect(creditSourceLabel('https://github.com/iart-ai/motion-design-skills/blob/abc/skills/x/SKILL.md')).toBe('iart-ai/motion-design-skills');
    expect(creditSourceLabel('https://sergeshima.com/about')).toBe('sergeshima.com');
  });
});
