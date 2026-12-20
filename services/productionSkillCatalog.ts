import { parse } from 'yaml';
import { z } from 'zod';

import exampleSpec from '../.agents/skills/vox-director/examples/production-spec.json';
import exampleSource from '../.agents/skills/vox-director/examples/production-spec.json?raw';
import evalsSource from '../.agents/skills/vox-director/evals/cases.json?raw';
import schemaSource from '../.agents/skills/vox-director/schemas/extension.schema.json?raw';
import creativeDirectionSource from '../.agents/skills/vox-director/references/creative-direction.md?raw';
import inputModesSource from '../.agents/skills/vox-director/references/input-modes.md?raw';
import { hashProductionSkillSnapshot } from './productionSkillSnapshot.js';
import { skillInputsSchema, type SkillInputSlot } from './skillInputs';

// 内置 Skill 目录：.agents/skills/<dir>/ 下凡是带 flovart.skill.yaml + agents/openai.yaml 的包都进 Skill 库。
// 每个包可在 manifest 的 presentation 里声明封面（assets/ 下的图片，构建时打包成 URL）与展示图，
// provenance 里写明作者、来源仓库、提交与改编说明——从外部仓库改编的 Skill 必须写全（见 adaptedNeedsCredit）。

const manifestSources = import.meta.glob('../.agents/skills/*/flovart.skill.yaml', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const openaiSources = import.meta.glob('../.agents/skills/*/agents/openai.yaml', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const skillSources = import.meta.glob('../.agents/skills/*/SKILL.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const assetUrls = import.meta.glob('../.agents/skills/*/assets/**/*.{webp,jpg,jpeg,png}', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

const SKILLS_PREFIX = '../.agents/skills/';
/** 库里的展示顺序：先放 Iris 自带的两个制作 Skill，其余按目录名。 */
const PINNED_ORDER = ['vox-director', 'still-mad'];

const permissionSchema = z.object({
  network: z.literal('none'),
  secrets: z.literal('none'),
  filesystem: z.literal('package-readonly'),
}).strict();

export const SKILL_ADAPTATIONS = ['iris-provider-neutral-example', 'iris-original', 'iris-adapted'] as const;
export type SkillAdaptation = (typeof SKILL_ADAPTATIONS)[number];

const provenanceSchema = z.object({
  source: z.string().url(),
  adaptation: z.enum(SKILL_ADAPTATIONS),
  /** 原作者（姓名或 GitHub 账号）。 */
  author: z.string().min(1).optional(),
  authorUrl: z.string().url().optional(),
  /** 改编所依据的上游提交。 */
  commit: z.string().regex(/^[0-9a-f]{7,40}$/).optional(),
  /** 上游提交下的文件永久链接。 */
  permalink: z.string().url().optional(),
  /** 相对上游做了哪些改动（一句话）。 */
  changes: z.string().min(1).optional(),
  /** 包内保留的许可证 / 版权声明文件。 */
  notice: z.string().min(1).optional(),
}).strict();

/** Skill 库的类别筛选（Inspora 式类别标签）；界面文案在 skillHubParts 的 SKILL_CATEGORY_LABELS。 */
export const SKILL_CATEGORIES = ['video', 'editing', 'motion', 'audio', 'subtitles', 'copywriting'] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

const localizedTextSchema = z.object({ name: z.string().min(1), description: z.string().min(1) }).strict();

const presentationSchema = z.object({
  /** 封面：包内 assets/ 下的图片相对路径。 */
  cover: z.string().regex(/^assets\/[\w./-]+\.(webp|jpe?g|png)$/),
  /** 封面来源说明（例如「上游 showcase 截帧」或「Iris 生成」）。 */
  coverCredit: z.string().min(1).optional(),
  /** 详情里的展示图（同样是 assets/ 下的路径）。 */
  gallery: z.array(z.string().regex(/^assets\/[\w./-]+\.(webp|jpe?g|png)$/)).optional(),
  /** 类别（库里的筛选标签），至少一个。 */
  tags: z.array(z.enum(SKILL_CATEGORIES)).min(1).optional(),
  /** 精选（库里标「精选」，排在前面）。 */
  featured: z.boolean().optional(),
  /** 其它界面语言的名称与说明（缺省用 agents/openai.yaml 的中文）。 */
  i18n: z.object({ en: localizedTextSchema.optional() }).strict().optional(),
}).strict();

const manifestSchema = z.object({
  schemaVersion: z.literal('flovart.production-skill/1'),
  id: z.string().min(1),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  productionSpec: z.object({
    coreVersion: z.literal('1'),
    extensionSchema: z.string().min(1),
  }).strict().optional(),
  runtime: z.object({
    minVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  }).strict(),
  capabilities: z.array(z.string().min(1)).min(1),
  permissions: permissionSchema,
  gates: z.array(z.object({
    id: z.string().min(1),
    type: z.string().min(1),
  }).strict()).optional(),
  evals: z.object({ entry: z.string().min(1) }).strict().optional(),
  license: z.string().min(1),
  provenance: provenanceSchema,
  presentation: presentationSchema.optional(),
  trustTier: z.literal('bundled-example'),
  inputs: skillInputsSchema.optional(),
  /** 起始提示词最后一句（确认闸门）；缺省用 VOX 的「先给叙事节拍和 3 套视觉主题」。 */
  confirmPrompt: z.string().min(1).optional(),
}).strict().superRefine((manifest, context) => {
  if (manifest.provenance.adaptation === 'iris-original') return;
  for (const key of ['author', 'commit', 'changes', 'notice'] as const) {
    if (!manifest.provenance[key]) context.addIssue({ code: 'custom', path: ['provenance', key], message: `改编自外部仓库的 Skill 必须写明 provenance.${key}` });
  }
});

const openaiMetadataSchema = z.object({
  interface: z.object({
    display_name: z.string().min(1),
    short_description: z.string().min(12).max(64),
    default_prompt: z.string().regex(/\$[\w-]+/),
  }).strict(),
}).strict();

export interface SkillCredit {
  /** 原作者；Iris 原创为 undefined。 */
  author?: string;
  authorUrl?: string;
  sourceUrl: string;
  permalink?: string;
  commit?: string;
  license: string;
  adaptation: SkillAdaptation;
  changes?: string;
  notice?: string;
}

export interface BundledProductionSkill {
  id: string;
  /** 包目录名（如 vox-director），也是内置 Agent 技能索引里的 id。 */
  dir: string;
  version: string;
  displayName: string;
  description: string;
  defaultPrompt: string;
  inputs: readonly SkillInputSlot[];
  confirmPrompt?: string;
  trustTier: 'bundled-example';
  license: string;
  sourceUrl: string;
  credit: SkillCredit;
  /** 打包后的封面 URL；包没有封面时为 undefined（界面回退到图标方块）。 */
  cover?: string;
  coverCredit?: string;
  gallery: readonly string[];
  tags: readonly SkillCategory[];
  featured: boolean;
  /** 英文界面的名称与说明。 */
  localized: { en?: { name: string; description: string } };
  runtimeMinVersion: string;
  capabilities: readonly string[];
  gates: readonly { id: string; type: string }[];
  permissions: {
    network: 'none';
    secrets: 'none';
    filesystem: 'package-readonly';
  };
  skillSource: string;
  packageEntries: readonly { path: string; content: string }[];
  /** 只有带 ProductionSpec 示例的包（vox-director）才有。 */
  exampleSpec: Record<string, unknown> | null;
}

export interface ProductionSkillAttachment {
  id: string;
  version: string;
  contentHash: string;
  displayName: string;
  trustTier: string;
}

function packageDir(key: string, suffix: string): string | null {
  if (!key.startsWith(SKILLS_PREFIX) || !key.endsWith(suffix)) return null;
  const dir = key.slice(SKILLS_PREFIX.length, key.length - suffix.length);
  return dir && !dir.includes('/') ? dir : null;
}

function assetUrl(dir: string, path: string | undefined): string | undefined {
  return path ? assetUrls[`${SKILLS_PREFIX}${dir}/${path}`] : undefined;
}

/** 解析一个内置 Skill 包（导出给测试：manifest 校验与封面解析走同一条路径）。 */
export function parseBundledSkillPackage(dir: string, sources: { manifest: string; openai: string; skill: string }, extraEntries: readonly { path: string; content: string }[] = []): BundledProductionSkill {
  const manifest = manifestSchema.parse(parse(sources.manifest));
  const metadata = openaiMetadataSchema.parse(parse(sources.openai)).interface;
  const cover = assetUrl(dir, manifest.presentation?.cover);
  const gallery = (manifest.presentation?.gallery || []).map(path => assetUrl(dir, path)).filter((url): url is string => Boolean(url));
  const entries = [
    { path: 'SKILL.md', content: sources.skill },
    { path: 'agents/openai.yaml', content: sources.openai },
    { path: 'flovart.skill.yaml', content: sources.manifest },
    ...extraEntries,
  ].sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  return Object.freeze({
    id: manifest.id,
    dir,
    version: manifest.version,
    displayName: metadata.display_name,
    description: metadata.short_description,
    defaultPrompt: metadata.default_prompt,
    inputs: Object.freeze(manifest.inputs ?? []),
    confirmPrompt: manifest.confirmPrompt,
    trustTier: manifest.trustTier,
    license: manifest.license,
    sourceUrl: manifest.provenance.source,
    credit: Object.freeze({
      author: manifest.provenance.author,
      authorUrl: manifest.provenance.authorUrl,
      sourceUrl: manifest.provenance.source,
      permalink: manifest.provenance.permalink,
      commit: manifest.provenance.commit,
      license: manifest.license,
      adaptation: manifest.provenance.adaptation,
      changes: manifest.provenance.changes,
      notice: manifest.provenance.notice,
    }),
    cover,
    coverCredit: manifest.presentation?.coverCredit,
    gallery: Object.freeze(gallery),
    tags: Object.freeze([...(manifest.presentation?.tags || [])]),
    featured: manifest.presentation?.featured === true,
    localized: Object.freeze({ en: manifest.presentation?.i18n?.en ? Object.freeze({ ...manifest.presentation.i18n.en }) : undefined }),
    runtimeMinVersion: manifest.runtime.minVersion,
    capabilities: Object.freeze([...manifest.capabilities]),
    gates: Object.freeze((manifest.gates || []).map(gate => Object.freeze({ ...gate }))),
    permissions: Object.freeze({ ...manifest.permissions }),
    skillSource: sources.skill,
    packageEntries: Object.freeze(entries.map(entry => Object.freeze(entry))),
    exampleSpec: null,
  });
}

/** vox-director 带 ProductionSpec 示例与质量门：快照包含它的全部文件（与 productionSkillSnapshot 的路径表一致）。 */
const VOX_EXTRA_ENTRIES = [
  { path: 'evals/cases.json', content: evalsSource },
  { path: 'examples/production-spec.json', content: exampleSource },
  { path: 'references/creative-direction.md', content: creativeDirectionSource },
  { path: 'references/input-modes.md', content: inputModesSource },
  { path: 'schemas/extension.schema.json', content: schemaSource },
];

function loadBundledSkills(): readonly BundledProductionSkill[] {
  const skills: BundledProductionSkill[] = [];
  for (const [key, manifestSource] of Object.entries(manifestSources)) {
    const dir = packageDir(key, '/flovart.skill.yaml');
    if (!dir) continue;
    const openai = openaiSources[`${SKILLS_PREFIX}${dir}/agents/openai.yaml`];
    const skill = skillSources[`${SKILLS_PREFIX}${dir}/SKILL.md`];
    if (!openai || !skill) continue;
    const isVox = dir === 'vox-director';
    const parsed = parseBundledSkillPackage(dir, { manifest: manifestSource, openai, skill }, isVox ? VOX_EXTRA_ENTRIES : []);
    skills.push(isVox ? Object.freeze({ ...parsed, exampleSpec }) : parsed);
  }
  const rank = (dir: string) => {
    const index = PINNED_ORDER.indexOf(dir);
    return index < 0 ? PINNED_ORDER.length : index;
  };
  return Object.freeze(skills.sort((left, right) => rank(left.dir) - rank(right.dir) || left.dir.localeCompare(right.dir)));
}

const bundledSkills = loadBundledSkills();

export function listBundledProductionSkills(): readonly BundledProductionSkill[] {
  return bundledSkills;
}

export function getBundledProductionSkill(id: string): BundledProductionSkill | null {
  return bundledSkills.find(skill => skill.id === id) || null;
}

export async function createProductionSkillAttachment(skill: BundledProductionSkill): Promise<ProductionSkillAttachment> {
  return createSkillAttachment({
    id: skill.id,
    version: skill.version,
    contentHash: await hashProductionSkillSnapshot(skill.packageEntries),
    displayName: skill.displayName,
    trustTier: skill.trustTier,
  });
}

/** Build an attachment for any local Production Skill (bundled or installed) from its manifest. */
export function createSkillAttachment(meta: {
  id: string;
  version: string;
  contentHash: string;
  displayName: string;
  trustTier: string;
}): ProductionSkillAttachment {
  return {
    id: meta.id,
    version: meta.version,
    contentHash: meta.contentHash,
    displayName: meta.displayName,
    trustTier: meta.trustTier,
  };
}
