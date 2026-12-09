/**
 * RunningHub API Service
 * Docs: https://www.runninghub.cn/ (ComfyUI-based API)
 */

import { resolveRouteIdByDocId } from './runningHubRouteCatalog';
import { requestWithUpload } from './fetchProgress';
import { ProviderSubmissionUnknownError, ProviderTaskStatusUnknownError } from './providerTaskErrors';

const RH_BASE = 'https://www.runninghub.cn/openapi/v2';
const RH_HOST = 'https://www.runninghub.cn';
const POLL_BUDGET_MS = 600_000; // 10 分钟硬上限（按累计等待时间计）
/** 连续瞬时错误（断网、5xx、429、查询超时）上限：超过才判失败，避免一次网络抖动把仍在跑的任务判死。 */
const MAX_CONSECUTIVE_TRANSIENT_POLL_ERRORS = 6;

/** 自适应轮询间隔：前 20 秒 1.5 秒一次（快速失败/快任务尽早反馈），1 分钟内 3 秒，之后 5 秒。 */
export function rhPollIntervalMs(elapsedMs: number): number {
  if (elapsedMs < 20_000) return 1_500;
  if (elapsedMs < 60_000) return 3_000;
  return 5_000;
}

/** 查询时的瞬时错误：可继续轮询，不代表上游任务失败。 */
export function isRunningHubTransientPollError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'TimeoutError') return true;
  if (err instanceof TypeError) return true; // fetch 网络层失败
  const status = (err as { rhHttpStatus?: unknown } | null)?.rhHttpStatus;
  return typeof status === 'number' && (status >= 500 || status === 429 || status === 408);
}

const RUNNINGHUB_DETAIL_ENDPOINTS: Record<string, string> = {
  '2046503667076751361': 'rhart-image-g-2/image-to-image',
  '2027196343409463297': 'rhart-image-n-g31-flash/image-to-image',
  '2034917373414539277': 'rhart-video/sparkvideo-2.0/multimodal-video',
};

// RunningHub 标准模型包：只内置当前项目实际使用的官方详情页端点。
// 这些端点使用 /openapi/v2/<endpoint> + Bearer 认证。

// ── 展示名归一化：去掉版本与渠道标记，只保留「家族 + 模式」（如「可灵 o3-pro 文生视频」→「可灵 文生视频」）。
// 列表展示用；提交仍用 endpoint id，不受影响。官方出新版本时展示名自动合并，无需更新。
const RUNNINGHUB_VERSION_RE = /\b(?:o\d+(?:-[a-z0-9]+)?|v?\d+\.\d+(?:-[a-z0-9.]+)?|v\d+(?:\.\d+)?|q\d+(?:-[a-z0-9]+)?|-[a-z]{1,2}\d+(?:\.\d+)?)\b/gi;
const RUNNINGHUB_CHANNEL_RE = /\s*(?:官方稳定版|低价渠道版|低价通道|通道版|已下架|标准版|基础版|编辑版|预览版)\s*/g;
const RUNNINGHUB_TIER_RE = /\s*(?:fast|pro|std|lite|turbo|mini|preview|hd|ultra)\b/gi;

export function stripRunningHubVersionName(name: string): string {
  if (!name) return '';
  // 英文 endpoint 路径（含 /）不做版本清洗，原样返回，避免拆坏
  if (/^[A-Za-z0-9._/-]+\/[A-Za-z0-9._/-]+$/.test(name)) return name;
  return name
    .replace(RUNNINGHUB_CHANNEL_RE, ' ')
    .replace(RUNNINGHUB_VERSION_RE, ' ')
    .replace(RUNNINGHUB_TIER_RE, ' ')
    .replace(/[（(]?官方[^）)]*[）)]?/g, ' ')
    .replace(/-+/g, ' ')
    .replace(/[()（）]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const BUILTIN_RUNNINGHUB_MODELS: Array<{ id: string; capability: 'image' | 'video'; description: string }> = [
  { id: RUNNINGHUB_DETAIL_ENDPOINTS['2046503667076751361'], capability: 'image', description: '全能图片 G-2.0 图生图' },
  { id: RUNNINGHUB_DETAIL_ENDPOINTS['2027196343409463297'], capability: 'image', description: '全能图片 V2 图生图' },
  { id: RUNNINGHUB_DETAIL_ENDPOINTS['2034917373414539277'], capability: 'video', description: 'Seedance 2.0 多模态视频 (Sparkvideo)' },
  { id: 'rhart-image-n-pro/edit', capability: 'image', description: 'Nano Banana Pro 编辑 (低价通道)' },
  { id: 'kling-v3.0-std/text-to-video', capability: 'video', description: '可灵 v3.0 文生视频' },
  { id: 'kling-v2.5-turbo-pro/text-to-video', capability: 'video', description: '可灵 v2.5 Turbo Pro 文生视频' },
  { id: 'kling-v2.5-turbo-std/text-to-video', capability: 'video', description: '可灵 v2.5 Turbo 文生视频' },
  { id: 'kling-video-o3-std/reference-to-video', capability: 'video', description: '可灵 O3 参考生视频' },
  { id: 'kling-v3.0-std/motion-control', capability: 'video', description: '可灵 v3.0 动作控制' },
  { id: 'rhart-video/sparkvideo-2.0/text-to-video', capability: 'video', description: 'Seedance 2.0 文生视频' },
  { id: 'rhart-video/sparkvideo-2.0/image-to-video', capability: 'video', description: 'Seedance 2.0 图生视频' },
  { id: 'rhart-video/sparkvideo-2.0/multimodal-video', capability: 'video', description: 'Seedance 2.0 多模态视频' },
  { id: 'rhart-video/sparkvideo-2.0-fast/text-to-video', capability: 'video', description: 'Seedance 2.0 Fast 文生视频' },
  { id: 'rhart-video/sparkvideo-2.0-fast/image-to-video', capability: 'video', description: 'Seedance 2.0 Fast 图生视频' },
  { id: 'rhart-video/sparkvideo-2.0-fast/multimodal-video', capability: 'video', description: 'Seedance 2.0 Fast 多模态视频' },
  { id: 'vidu/text-to-video', capability: 'video', description: 'Vidu Q2 文生视频' },
  { id: 'vidu/text-to-video-q3-pro', capability: 'video', description: 'Vidu Q3 Pro 文生视频 (音画同出)' },
  { id: 'vidu/image-to-video-q3-pro', capability: 'video', description: 'Vidu Q3 Pro 图生视频' },
  { id: 'vidu/image-to-video-q2-pro', capability: 'video', description: 'Vidu Q2 Pro 图生视频' },
  { id: 'vidu/image-to-video-q2-turbo', capability: 'video', description: 'Vidu Q2 Turbo 图生视频' },
  { id: 'rhart-video/wan-2.2/image-to-video', capability: 'video', description: 'Wan 2.2 图生视频' },
  // Veo 3.1 系列（Google DeepMind 旗舰视频模型，原生音频同步 + 口型同步）
  { id: 'rhart-video-v3.1-fast/text-to-video', capability: 'video', description: '全能视频 V3.1 Fast 文生视频 (低价通道)' },
  { id: 'rhart-video-v3.1-fast-official/text-to-video', capability: 'video', description: 'Veo 3.1 Fast 文生视频 (官方稳定)' },
  { id: 'rhart-video-v3.1-fast/image-to-video', capability: 'video', description: '全能视频 V3.1 Fast 图生视频 (低价通道)' },
  { id: 'rhart-video-v3.1-fast/start-end-to-video', capability: 'video', description: '全能视频 V3.1 Fast 首尾帧生视频 (低价通道)' },
  { id: 'rhart-video-v3.1-fast-official/image-to-video', capability: 'video', description: 'Veo 3.1 Fast 图生视频 (官方稳定)' },
  { id: 'rhart-video-v3.1-pro/text-to-video', capability: 'video', description: '全能视频 V3.1 Pro 文生视频 (低价通道)' },
  { id: 'rhart-video-v3.1-pro/image-to-video', capability: 'video', description: '全能视频 V3.1 Pro 图生视频 (低价通道)' },
  { id: 'rhart-video-v3.1-pro/start-end-to-video', capability: 'video', description: '全能视频 V3.1 Pro 首尾帧生视频 (低价通道)' },
  { id: 'rhart-video-v3.1-pro-official/text-to-video', capability: 'video', description: 'Veo 3.1 Pro 文生视频 (官方稳定)' },
  { id: 'rhart-video-v3.1-pro-official/image-to-video', capability: 'video', description: 'Veo 3.1 Pro 图生视频 (官方稳定)' },
  { id: 'rhart-video-v3.1-pro-official/reference-to-video', capability: 'video', description: 'Veo 3.1 Pro 参考生视频 (官方稳定)' },
  { id: 'rhart-video-v3.1-lite-official/text-to-video', capability: 'video', description: 'Veo 3.1 Lite 文生视频 (官方稳定)' },
  { id: 'rhart-video-v3.1-lite-official/image-to-video', capability: 'video', description: 'Veo 3.1 Lite 图生视频 (官方稳定)' },
  { id: 'rhart-video-v3.1-lite-official/start-end-to-video', capability: 'video', description: 'Veo 3.1 Lite 首尾帧视频 (官方稳定)' },
  // SkyReels V4 Omni（天工 AI 统一多模态视频生成）
  { id: 'skyreels-v4/omni-reference-fast', capability: 'video', description: 'SkyReels V4 Omni 参考生视频 (fast)' },
  // 全能视频S（低价渠道版，duration 10/15s，aspectRatio 16:9/9:16）
  { id: 'rhart-video-s/text-to-video', capability: 'video', description: '全能视频S 文生视频 (低价渠道)' },
  // Veo 3.1 Fast 参考生视频（官方稳定版，1-3 张参考图，固定 8s，有 aspectRatio）
  { id: 'rhart-video-v3.1-fast-official/reference-to-video', capability: 'video', description: 'Veo 3.1 Fast 参考生视频 (官方稳定)' },
  // 悠船文生图 v8.1（语义真实时代，文本渲染 + 全景光照，required: hd）
  { id: 'youchuan/text-to-image-v81', capability: 'image', description: '悠船文生图 v8.1' },
  // 全能图片G-2.0 文生图（低价渠道版，顶级图像底座，文本渲染）
  { id: 'rhart-image-g-2/text-to-image', capability: 'image', description: '全能图片G-2.0 文生图 (低价渠道)' },
  // 可灵 o3 系列（文档 448183110-448183113, 448183161-448183162, 449426881-449426885）
  { id: 'kling-video-o3-pro/text-to-video', capability: 'video', description: '可灵 o3-pro 文生视频' },
  { id: 'kling-video-o3-std/text-to-video', capability: 'video', description: '可灵 o3-std 文生视频' },
  { id: 'kling-video-o3-pro/image-to-video', capability: 'video', description: '可灵 o3-pro 图生视频' },
  { id: 'kling-video-o3-std/image-to-video', capability: 'video', description: '可灵 o3-std 图生视频' },
  { id: 'kling-video-o3-4k/text-to-video', capability: 'video', description: '可灵 o3-4k 文生视频' },
  { id: 'kling-video-o3-4k/image-to-video', capability: 'video', description: '可灵 o3-4k 图生视频' },
  { id: 'kling-video-o3-pro/reference-to-video', capability: 'video', description: '可灵 o3-pro 参考生视频' },
  // 可灵 3.0 文生/图生（文档 448183163-448183164, 449426882）
  { id: 'kling-v3.0-pro/text-to-video', capability: 'video', description: '可灵 v3.0-pro 文生视频' },
  { id: 'kling-v3.0-std/text-to-video', capability: 'video', description: '可灵 v3.0-std 文生视频' },
  { id: 'kling-v3.0-pro/image-to-video', capability: 'video', description: '可灵 v3.0-pro 图生视频' },
  { id: 'kling-v3.0-std/image-to-video', capability: 'video', description: '可灵 v3.0-std 图生视频' },
  { id: 'kling-v3.0-4k/image-to-video', capability: 'video', description: '可灵 v3.0-4k 图生视频' },
  // 可灵 2.6（文档 448183152, 448183117, 448183294）
  { id: 'kling-v2.6-pro/text-to-video', capability: 'video', description: '可灵 v2.6-pro 文生视频' },
  { id: 'kling-v2.6-pro/image-to-video', capability: 'video', description: '可灵 v2.6-pro 图生视频' },
  { id: 'kling-v2.6-std/image-to-video', capability: 'video', description: '可灵 v2.6-std 图生视频' },
  // 万相 2.6 / 2.7（文档 448183104-448183108, 448183155, 448183159, 448183185）
  { id: 'rhart-video/wan-2.6/text-to-video', capability: 'video', description: '万相 2.6 文生视频' },
  { id: 'rhart-video/wan-2.6/image-to-video', capability: 'video', description: '万相 2.6 图生视频' },
  { id: 'rhart-video/wan-2.6/reference-to-video', capability: 'video', description: '万相 2.6 参考生视频' },
  { id: 'rhart-video/wan-2.6-flash/image-to-video', capability: 'video', description: '万相 2.6 Flash 图生视频' },
  { id: 'rhart-video/wan-2.7/text-to-video', capability: 'video', description: '万相 2.7 文生视频' },
  { id: 'rhart-video/wan-2.7/image-to-video', capability: 'video', description: '万相 2.7 图生视频' },
  { id: 'rhart-video/wan-2.7/reference-to-video', capability: 'video', description: '万相 2.7 参考生视频' },
  { id: 'rhart-video/wan-2.7/video-extend', capability: 'video', description: '万相 2.7 视频续写' },
  { id: 'rhart-video/wan-2.7/video-edit', capability: 'video', description: '万相 2.7 视频编辑' },
  // Vidu q3-turbo / q2-pro-fast 系列（文档 448183059-448183068, 448183131）
  { id: 'vidu/text-to-video-q3-turbo', capability: 'video', description: 'Vidu Q3 Turbo 文生视频' },
  { id: 'vidu/image-to-video-q3-turbo', capability: 'video', description: 'Vidu Q3 Turbo 图生视频' },
  { id: 'vidu/image-to-video-q2-pro-fast', capability: 'video', description: 'Vidu Q2 Pro Fast 图生视频' },
  { id: 'vidu/start-end-to-video-q3-pro', capability: 'video', description: 'Vidu Q3 Pro 首尾帧生视频' },
  { id: 'vidu/start-end-to-video-q3-turbo', capability: 'video', description: 'Vidu Q3 Turbo 首尾帧生视频' },
  { id: 'vidu/start-end-to-video-q2-pro', capability: 'video', description: 'Vidu Q2 Pro 首尾帧生视频' },
  // 海螺 2.3 系列（文档 448183075-448183079, 448183137-448183139）
  { id: 'rhart-video/hailuo-2.3/text-to-video', capability: 'video', description: '海螺 2.3 文生视频' },
  { id: 'rhart-video/hailuo-2.3/image-to-video', capability: 'video', description: '海螺 2.3 图生视频' },
  { id: 'rhart-video/hailuo-2.3-pro/text-to-video', capability: 'video', description: '海螺 2.3-pro 文生视频' },
  { id: 'rhart-video/hailuo-2.3-fast/image-to-video', capability: 'video', description: '海螺 2.3-fast 图生视频' },
  { id: 'rhart-video/hailuo-2.3-fast-pro/image-to-video', capability: 'video', description: '海螺 2.3-fast-pro 图生视频' },
  // MiniMax-H3（文档 495380672-495380674）
  { id: 'rhart-video/minimax-h3/text-to-video', capability: 'video', description: 'MiniMax-H3 文生视频' },
  { id: 'rhart-video/minimax-h3/image-to-video', capability: 'video', description: 'MiniMax-H3 图生视频（首尾帧）' },
  { id: 'rhart-video/minimax-h3/reference-to-video', capability: 'video', description: 'MiniMax-H3 多模态参考生视频' },
  // FLUX 3 Video（文档 498749506-498749511）
  { id: 'rhart-video/flux-3/text-to-video', capability: 'video', description: 'FLUX 3 Video 文生视频' },
  { id: 'rhart-video/flux-3/image-to-video', capability: 'video', description: 'FLUX 3 Video 图生视频' },
  { id: 'rhart-video/flux-3/video-edit', capability: 'video', description: 'FLUX 3 Video 草稿增强' },
  { id: 'rhart-video/flux-3/video-extend', capability: 'video', description: 'FLUX 3 Video 视频续生' },
  // seedream v5 文生/图生（文档 494858272, 494858277, 498427805）
  { id: 'rhart-image/seedream-v5/text-to-image', capability: 'image', description: 'Seedream v5-pro 文生图' },
  { id: 'rhart-image/seedream-v5/image-to-image', capability: 'image', description: 'Seedream v5-pro 图生图' },
  { id: 'rhart-image/seedream-v5/layer-split', capability: 'image', description: 'Seedream v5-pro 图层拆分' },
  // seedream v4.5 文生图（文档 448183229；Route Catalog 已登记 seedream-v4.5/text-to-image）
  { id: 'seedream-v4.5/text-to-image', capability: 'image', description: 'Seedream v4.5 文生图' },
  // SkyReels V4 文生/图生/std（文档 454760434-454760437）
  { id: 'skyreels-v4/text-to-video-fast', capability: 'video', description: 'SkyReels V4 文生视频 (fast)' },
  { id: 'skyreels-v4/text-to-video-std', capability: 'video', description: 'SkyReels V4 文生视频 (std)' },
  { id: 'skyreels-v4/image-to-video-fast', capability: 'video', description: 'SkyReels V4 图生视频 (fast)' },
  { id: 'skyreels-v4/image-to-video-std', capability: 'video', description: 'SkyReels V4 图生视频 (std)' },
  // 全能视频X v1.5（文档 498749504, 498749508, 494858291）
  { id: 'rhart-video-x-v1.5/text-to-video', capability: 'video', description: '全能视频X v1.5 文生视频' },
  { id: 'rhart-video-x-v1.5/image-to-video', capability: 'video', description: '全能视频X v1.5 图生视频' },
  { id: 'rhart-video-x-v1.5/reference-to-video', capability: 'video', description: '全能视频X v1.5 参考生视频' },
  // seedance 2.5（Token 渠道，英文文档 498749519 / 498749516 / 498749513）
  { id: 'bytedance/seedance-2.5-token/text-to-video', capability: 'video', description: 'Seedance 2.5 文生视频' },
  { id: 'bytedance/seedance-2.5-token/image-to-video', capability: 'video', description: 'Seedance 2.5 图生视频' },
  { id: 'bytedance/seedance-2.5-token/multimodal-video', capability: 'video', description: 'Seedance 2.5 多模态视频' },
];

// RunningHub 产品展示名 → 真实 API endpoint 的别名映射。
// 用户在设置页手填 RH 官网"产品名"（如 nano-banana-pro/edit-channel-low-price）时，
// 通过这里自动重写为真实的 /openapi/v2/<endpoint> 路径，避免 404。
// 家族别名：不含版本的家族名 -> 该系列当前默认端点。
// 官方发布新版本时：用户可直接填新 endpoint（未命中 alias 时原样透传），无需更新本表。
const RUNNINGHUB_FAMILY_ALIASES: Record<string, string> = {
  '可灵文生视频': 'kling-video-o3-pro/text-to-video',
  '可灵图生视频': 'kling-video-o3-pro/image-to-video',
  '可灵首尾帧生视频': 'kling-video-o3-pro/start-end-to-video',
  '可灵参考生视频': 'kling-video-o3-pro/reference-to-video',
  '可灵文生视频pro': 'kling-video-o3-pro/text-to-video',
  '可灵图生视频pro': 'kling-video-o3-pro/image-to-video',
  '可灵文生视频std': 'kling-video-o3-std/text-to-video',
  '可灵图生视频std': 'kling-video-o3-std/image-to-video',
  '万相文生视频': 'rhart-video/wan-2.7/text-to-video',
  '万相图生视频': 'rhart-video/wan-2.7/image-to-video',
  '万相参考生视频': 'rhart-video/wan-2.7/reference-to-video',
  '万相文生图': 'rhart-image/wan-2.7/text-to-image',
  '万相图生图': 'rhart-image/wan-2.7/image-to-image',
  'vidu文生视频': 'vidu/text-to-video-q3-pro',
  'vidu图生视频': 'vidu/image-to-video-q3-pro',
  'vidu首尾帧生视频': 'vidu/start-end-to-video-q3-pro',
  'Vidu文生视频': 'vidu/text-to-video-q3-pro',
  'Vidu图生视频': 'vidu/image-to-video-q3-pro',
  'Vidu首尾帧生视频': 'vidu/start-end-to-video-q3-pro',
  '海螺文生视频': 'rhart-video/hailuo-2.3/text-to-video',
  '海螺图生视频': 'rhart-video/hailuo-2.3/image-to-video',
  'seedance文生视频': 'bytedance/seedance-2.5-token/text-to-video',
  'seedance图生视频': 'bytedance/seedance-2.5-token/image-to-video',
  'seedance多模态视频': 'bytedance/seedance-2.5-token/multimodal-video',
  'seedream文生图': 'rhart-image/seedream-v5/text-to-image',
  'seedream图生图': 'rhart-image/seedream-v5/image-to-image',
  '全能视频X文生视频': 'rhart-video-x-v1.5/text-to-video',
  '全能视频X图生视频': 'rhart-video-x-v1.5/image-to-video',
  '全能视频X参考生视频': 'rhart-video-x-v1.5/reference-to-video',
  'skyreels文生视频': 'skyreels-v4/text-to-video-std',
  'skyreels图生视频': 'skyreels-v4/image-to-video-std',
  'miniMax-H3文生视频': 'rhart-video/minimax-h3/text-to-video',
  'miniMax-H3图生视频': 'rhart-video/minimax-h3/image-to-video',
  'flux文生视频': 'rhart-video/flux-3/text-to-video',
  'flux图生视频': 'rhart-video/flux-3/image-to-video',
};

const RUNNINGHUB_PRODUCT_ALIASES: Record<string, string> = {
  'nano-banana/edit-channel-low-price': 'rhart-image-v1/edit',
  'nano-banana/edit-official-stable': 'rhart-image-v1-official/edit',
  'nano-banana/text-to-image-channel-low-price': 'rhart-image-v1/text-to-image',
  'nano-banana-pro/edit-channel-low-price': 'rhart-image-n-pro/edit',
  'nano-banana-pro/edit-official-stable': 'rhart-image-n-pro-official/edit',
  'nano-banana-pro/edit-ultra-official-stable': 'rhart-image-n-pro-official/edit-ultra',
  'nano-banana-pro/text-to-image-channel-low-price': 'rhart-image-n-pro/text-to-image',
  'nano-banana-pro/text-to-image-official-stable': 'rhart-image-n-pro-official/text-to-image',
  'nano-banana2-gemini31flash/image-to-image-channel-low-price': 'rhart-image-n-g31-flash/image-to-image',
  'nano-banana2-gemini31flash/image-to-image-official-stable': 'rhart-image-n-g31-flash/image-to-image',
  // Seedance 2.0 官方标准模型在 RH API 里使用 rhart-video/sparkvideo-2.0 命名空间。
  'seedance-2.0-global/multimodal-video': 'rhart-video/sparkvideo-2.0/multimodal-video',
  'seedance-2.0-global/image-to-video': 'rhart-video/sparkvideo-2.0/image-to-video',
  'seedance-2.0-global/text-to-video': 'rhart-video/sparkvideo-2.0/text-to-video',
  'seedance-2.0-global-fast/multimodal-video': 'rhart-video/sparkvideo-2.0-fast/multimodal-video',
  'seedance-2.0-global-fast/image-to-video': 'rhart-video/sparkvideo-2.0-fast/image-to-video',
  'seedance-2.0-global-fast/text-to-video': 'rhart-video/sparkvideo-2.0-fast/text-to-video',
  'bytedance/seedance-2.0-global/multimodal-video': 'rhart-video/sparkvideo-2.0/multimodal-video',
  'bytedance/seedance-2.0-global/image-to-video': 'rhart-video/sparkvideo-2.0/image-to-video',
  'bytedance/seedance-2.0-global/text-to-video': 'rhart-video/sparkvideo-2.0/text-to-video',
  'bytedance/seedance-2.0-global-fast/multimodal-video': 'rhart-video/sparkvideo-2.0-fast/multimodal-video',
  'bytedance/seedance-2.0-global-fast/image-to-video': 'rhart-video/sparkvideo-2.0-fast/image-to-video',
  'bytedance/seedance-2.0-global-fast/text-to-video': 'rhart-video/sparkvideo-2.0-fast/text-to-video',
  'seedance2.0/文生视频': 'rhart-video/sparkvideo-2.0/text-to-video',
  'seedance2.0/图生视频': 'rhart-video/sparkvideo-2.0/image-to-video',
  'seedance2.0/多模态视频': 'rhart-video/sparkvideo-2.0/multimodal-video',
  'seedance2.0-fast/文生视频': 'rhart-video/sparkvideo-2.0-fast/text-to-video',
  'seedance2.0-fast/图生视频': 'rhart-video/sparkvideo-2.0-fast/image-to-video',
  'seedance2.0-fast/多模态视频': 'rhart-video/sparkvideo-2.0-fast/multimodal-video',
  'seedance2.0/text-to-video': 'rhart-video/sparkvideo-2.0/text-to-video',
  'seedance2.0/image-to-video': 'rhart-video/sparkvideo-2.0/image-to-video',
  'seedance2.0/multimodal-video': 'rhart-video/sparkvideo-2.0/multimodal-video',
  'seedance2.0-fast/text-to-video': 'rhart-video/sparkvideo-2.0-fast/text-to-video',
  'seedance2.0-fast/image-to-video': 'rhart-video/sparkvideo-2.0-fast/image-to-video',
  'seedance2.0-fast/multimodal-video': 'rhart-video/sparkvideo-2.0-fast/multimodal-video',
  // Wan 2.2 真实 endpoint 在 rhart-video/ 子命名空间下
  'wan-2.2/image-to-video': 'rhart-video/wan-2.2/image-to-video',
  'wan-2.2/text-to-video': 'rhart-video/wan-2.2/text-to-video',
  // 可灵 o3 / 3.0 / 2.6
  'kling-video-o3-pro/text-to-video': 'kling-video-o3-pro/text-to-video',
  'kling-video-o3-std/text-to-video': 'kling-video-o3-std/text-to-video',
  'kling-video-o3-pro/image-to-video': 'kling-video-o3-pro/image-to-video',
  'kling-video-o3-std/image-to-video': 'kling-video-o3-std/image-to-video',
  'kling-video-o3-4k/text-to-video': 'kling-video-o3-4k/text-to-video',
  'kling-video-o3-4k/image-to-video': 'kling-video-o3-4k/image-to-video',
  'kling-video-o3-pro/reference-to-video': 'kling-video-o3-pro/reference-to-video',
  '可灵文生视频o3-pro': 'kling-video-o3-pro/text-to-video',
  '可灵文生视频o3-std': 'kling-video-o3-std/text-to-video',
  '可灵图生视频o3-pro': 'kling-video-o3-pro/image-to-video',
  '可灵图生视频o3-std': 'kling-video-o3-std/image-to-video',
  'kling-v3.0-pro/text-to-video': 'kling-v3.0-pro/text-to-video',
  'kling-v3.0-std/text-to-video': 'kling-v3.0-std/text-to-video',
  'kling-v3.0-pro/image-to-video': 'kling-v3.0-pro/image-to-video',
  'kling-v3.0-std/image-to-video': 'kling-v3.0-std/image-to-video',
  '可灵文生视频3.0-pro': 'kling-v3.0-pro/text-to-video',
  '可灵文生视频3.0-std': 'kling-v3.0-std/text-to-video',
  '可灵图生视频3.0-pro': 'kling-v3.0-pro/image-to-video',
  '可灵图生视频3.0-std': 'kling-v3.0-std/image-to-video',
  'kling-v2.6-pro/text-to-video': 'kling-v2.6-pro/text-to-video',
  '可灵文生视频2.6-pro': 'kling-v2.6-pro/text-to-video',
  '可灵文生视频2.6-标准版': 'kling-v2.6-std/text-to-video',
  '可灵图生视频2.6-pro': 'kling-v2.6-pro/image-to-video',
  '可灵图生视频2.6-标准版': 'kling-v2.6-std/image-to-video',
  // 万相 2.6 / 2.7
  'wan-2.6/text-to-video': 'rhart-video/wan-2.6/text-to-video',
  'wan-2.6/image-to-video': 'rhart-video/wan-2.6/image-to-video',
  'wan-2.6/reference-to-video': 'rhart-video/wan-2.6/reference-to-video',
  'wan-2.7/text-to-video': 'rhart-video/wan-2.7/text-to-video',
  'wan-2.7/image-to-video': 'rhart-video/wan-2.7/image-to-video',
  'wan-2.7/reference-to-video': 'rhart-video/wan-2.7/reference-to-video',
  '万相2.6-文生视频': 'rhart-video/wan-2.6/text-to-video',
  '万相2.6-图生视频': 'rhart-video/wan-2.6/image-to-video',
  '万相2.6-参考生视频': 'rhart-video/wan-2.6/reference-to-video',
  '万相2.7-文生视频': 'rhart-video/wan-2.7/text-to-video',
  '万相2.7-图生视频': 'rhart-video/wan-2.7/image-to-video',
  '万相2.7-参考生视频': 'rhart-video/wan-2.7/reference-to-video',
  // Vidu Q3/Q2 新版本
  'vidu/text-to-video-q3-turbo': 'vidu/text-to-video-q3-turbo',
  'vidu/image-to-video-q3-turbo': 'vidu/image-to-video-q3-turbo',
  'vidu/start-end-to-video-q3-pro': 'vidu/start-end-to-video-q3-pro',
  'Vidu-文生视频-q3-turbo': 'vidu/text-to-video-q3-turbo',
  'Vidu-图生视频-q3-turbo': 'vidu/image-to-video-q3-turbo',
  'Vidu-首尾帧生视频-q3-pro': 'vidu/start-end-to-video-q3-pro',
  // 海螺 2.3 / MiniMax-H3 / FLUX 3 / SkyReels V4 / seedance 2.5 / seedream v5
  'hailuo-2.3/text-to-video': 'rhart-video/hailuo-2.3/text-to-video',
  'hailuo-2.3/image-to-video': 'rhart-video/hailuo-2.3/image-to-video',
  '海螺-2.3-文生视频-标准': 'rhart-video/hailuo-2.3/text-to-video',
  '海螺-2.3-图生视频-标准': 'rhart-video/hailuo-2.3/image-to-video',
  '海螺-2.3-图生视频-pro': 'rhart-video/hailuo-2.3-pro/image-to-video',
  '海螺-2.3-fast-图生视频': 'rhart-video/hailuo-2.3-fast/image-to-video',
  'minimax-h3/text-to-video': 'rhart-video/minimax-h3/text-to-video',
  'MiniMax-H3 文生视频': 'rhart-video/minimax-h3/text-to-video',
  'MiniMax-H3 图生视频（首尾帧）': 'rhart-video/minimax-h3/image-to-video',
  'flux-3/text-to-video': 'rhart-video/flux-3/text-to-video',
  'FLUX 3 Video 文生视频': 'rhart-video/flux-3/text-to-video',
  'FLUX 3 Video 图生视频': 'rhart-video/flux-3/image-to-video',
  'seedream-v5/text-to-image': 'rhart-image/seedream-v5/text-to-image',
  'seedream-v5/image-to-image': 'rhart-image/seedream-v5/image-to-image',
  'seedream-v5-pro-文生图': 'rhart-image/seedream-v5/text-to-image',
  'seedream-v5-pro-图生图': 'rhart-image/seedream-v5/image-to-image',
  'seedream-v4.5-文生图': 'seedream-v4.5/text-to-image',
  'sparkvideo-2.5/text-to-video': 'bytedance/seedance-2.5-token/text-to-video',
  'rhart-video/sparkvideo-2.5/text-to-video': 'bytedance/seedance-2.5-token/text-to-video',
  'rhart-video/sparkvideo-2.5/image-to-video': 'bytedance/seedance-2.5-token/image-to-video',
  'rhart-video/sparkvideo-2.5/multimodal-video': 'bytedance/seedance-2.5-token/multimodal-video',
  'seedance2.5/文生视频': 'bytedance/seedance-2.5-token/text-to-video',
  'seedance2.5/图生视频': 'bytedance/seedance-2.5-token/image-to-video',
  'seedance2.5/多模态视频': 'bytedance/seedance-2.5-token/multimodal-video',
  // 全能视频 V3.1 低价渠道展示名（页面 slug）→ 官方标准模型 endpoint
  'google/veo3.1-fast/text-to-video-channel-low-price': 'rhart-video-v3.1-fast/text-to-video',
  'google/veo3.1-fast/image-to-video-channel-low-price': 'rhart-video-v3.1-fast/image-to-video',
  'google/veo3.1-fast/start-end-to-video-channel-low-price': 'rhart-video-v3.1-fast/start-end-to-video',
  'google/veo3.1-pro/text-to-video-channel-low-price': 'rhart-video-v3.1-pro/text-to-video',
  'google/veo3.1-pro/image-to-video-channel-low-price': 'rhart-video-v3.1-pro/image-to-video',
  'google/veo3.1-pro/start-end-to-video-channel-low-price': 'rhart-video-v3.1-pro/start-end-to-video',
};

export interface RHTaskResult {
  url: string;
  nodeId: string;
  outputType: string; // png, mp4, txt, etc.
  text: string | null;
}

export interface RHTaskResponse {
  taskId: string;
  status: 'QUEUED' | 'RUNNING' | 'SUCCESS' | 'FAILED';
  errorCode: string;
  errorMessage: string;
  results: RHTaskResult[] | null;
  clientId: string;
  usage?: {
    consumeMoney: string | null;
    consumeCoins: string | null;
    taskCostTime: string;
    thirdPartyConsumeMoney: string | null;
  };
}

/**
 * 从 RunningHub 任务结果的 usage 字段取实际扣费（元，CNY）。
 * consumeMoney 是本次任务的实际扣款；第三方模型（Seedream/Seedance 等）可能只填 thirdPartyConsumeMoney。
 * 两者都缺失或不是合法金额时返回 undefined：调用方保持 billableState='unknown'，不假装成 actual。
 * consumeCoins 是 RH 币，单位与人民币不可直接换算，因此不用于回填。
 */
export function runningHubTaskCost(result: Pick<RHTaskResponse, 'usage'> | null | undefined): { amount: number; currency: 'CNY' } | undefined {
  const usage = result?.usage as Record<string, unknown> | undefined;
  if (!usage || typeof usage !== 'object') return undefined;
  for (const field of ['consumeMoney', 'thirdPartyConsumeMoney'] as const) {
    const raw = usage[field];
    if (raw === null || raw === undefined || (typeof raw === 'string' && !raw.trim())) continue;
    const amount = Number(raw);
    if (Number.isFinite(amount) && amount >= 0) return { amount, currency: 'CNY' };
  }
  return undefined;
}

export interface RHSubmitPayload {
  webhookUrl?: string;
  [key: string]: unknown; // RunningHub standard model fields, e.g. 12##text
}
export interface RHRunOptions {
  baseUrl?: string;
  signal?: AbortSignal;
  onProgress?: (status: RHTaskResponse['status'], attempt: number) => void;
  /** 已有供应商 taskId 时跳过重新提交，直接续上轮询（防重复计费/重复生成）。 */
  resumeTaskId?: string;
  /** 任务已确立（提交成功或恢复既有任务）后回调一次 taskId，供上层持久化以便后续恢复。 */
  onTaskId?: (taskId: string) => void | Promise<void>;
}

type RHDebugContext = {
  baseUrl: string;
  modelEndpoint?: string;
  submitUrl?: string;
  taskId?: string;
  payload?: RHSubmitPayload;
  response?: Partial<RHTaskResponse> & Record<string, unknown>;
};

function rhHeaders(apiKey: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
}

function firstString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

function rhResponseError(json: any, phase: string) {
  const code = firstString(json?.errorCode, json?.code);
  const directMessage = firstString(
    json?.errorMessage,
    json?.msg,
    json?.message,
    json?.failedReason?.exception_message,
    json?.failedReason?.message,
  );
  const message = firstString(
    directMessage,
    json?.promptTips,
  );
  const statusUpper = String(json?.status || '').toUpperCase();
  if (statusUpper === 'SUCCESS') return '';
  const failed = statusUpper === 'FAILED' || statusUpper === 'ERROR';
  if (!failed) {
    const code0 = !code || code === '0' || code === '200';
    const msgIsSuccess = !directMessage || /(success|成功)/i.test(directMessage);
    if (code0 && msgIsSuccess) return '';
  }
  const codeText = code && code !== '0' ? ` (${code})` : '';
  return `${phase} failed${codeText}: ${message || 'Unknown error'}`;
}

function rhBase(baseUrl?: string) {
  return (baseUrl || RH_BASE).trim().replace(/\/+$/, '');
}

function runningHubApiDocEndpoint(value: string) {
  const docId = value.match(/(?:^|\/)runninghub-api-doc(?:-cn)?\/api-(\d+)(?:\.md)?$/i)?.[1]
    || value.match(/^api-(\d+)(?:\.md)?$/i)?.[1];
  return docId ? resolveRouteIdByDocId(docId) : undefined;
}

function truncateDebugText(value: string, max = 120) {
  return value.length <= max ? value : `${value.slice(0, max)}...(${value.length})`;
}

function summarizeDebugUrl(value: string) {
  try {
    const parsed = new URL(value);
    return `${parsed.origin}${truncateDebugText(parsed.pathname || '/', 72)}`;
  } catch {
    return truncateDebugText(value);
  }
}

function summarizePayloadValue(key: string, value: unknown): unknown {
  if (Array.isArray(value)) {
    return {
      count: value.length,
      sample: value.slice(0, 3).map(item => summarizePayloadValue(key, item)),
    };
  }
  if (typeof value === 'string') {
    if (/^https?:\/\//i.test(value)) return summarizeDebugUrl(value);
    if (/(^|##)(text|prompt)$/i.test(key) || /(?:prompt|description|caption)/i.test(key)) {
      return `[text ${value.length} chars]`;
    }
    return truncateDebugText(value, 48);
  }
  if (value && typeof value === 'object') {
    return '[object]';
  }
  return value;
}

function summarizePayload(payload?: RHSubmitPayload) {
  if (!payload) return undefined;
  return Object.fromEntries(
    Object.entries(payload)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => [key, summarizePayloadValue(key, value)]),
  );
}

function summarizeResponse(response?: Partial<RHTaskResponse> & Record<string, unknown>) {
  if (!response) return undefined;
  const dataObj = (response as any)?.data;
  return {
    status: firstString(response.status),
    taskId: firstString(response.taskId),
    errorCode: firstString(response.errorCode, response.code),
    errorMessage: firstString(
      response.errorMessage,
      response.message,
      response.msg,
      (response as any)?.failedReason?.exception_message,
      (response as any)?.failedReason?.message,
    ),
    resultCount: Array.isArray(response.results) ? response.results.length : undefined,
    // Upload binary endpoint returns { code, message, data: { download_url, fileName, ... } }.
    // Include it here so upload failures actually show the URL field instead of looking empty.
    dataDownloadUrl: dataObj && typeof dataObj === 'object' ? firstString(dataObj.download_url, dataObj.fileUrl, dataObj.url) : undefined,
    dataFileName: dataObj && typeof dataObj === 'object' ? firstString(dataObj.fileName) : undefined,
  };
}

function runningHubDebugContext(baseUrl: string, modelEndpoint?: string, payload?: RHSubmitPayload): RHDebugContext {
  const normalizedEndpoint = modelEndpoint ? normalizeRunningHubModelEndpoint(modelEndpoint) : '';
  const normalizedBaseUrl = rhBase(baseUrl);
  return {
    baseUrl: normalizedBaseUrl,
    modelEndpoint: normalizedEndpoint || undefined,
    submitUrl: normalizedEndpoint ? `${normalizedBaseUrl}/${normalizedEndpoint}` : undefined,
    payload,
  };
}

function withRunningHubDebug(message: string, _context: RHDebugContext) {
  return message;
}

export function normalizeRunningHubModelEndpoint(modelEndpoint?: string) {
  let value = (modelEndpoint || '').trim().replace(/\\/g, '/');
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      const detailId = parsed.pathname.match(/\/call-api\/api-detail\/(\d+)/i)?.[1];
      if (detailId && RUNNINGHUB_DETAIL_ENDPOINTS[detailId]) return RUNNINGHUB_DETAIL_ENDPOINTS[detailId];
      const docEndpoint = runningHubApiDocEndpoint(parsed.pathname);
      if (docEndpoint) return docEndpoint;
      value = parsed.pathname || '';
    } catch {
      return '';
    }
  }
  value = value
    .split('#')[0]
    .split('?')[0]
    .trim()
    .replace(/^\/+/, '')
    .replace(/^openapi\/v2\/?/i, '')
    .replace(/^runninghub\/+/i, '')
    .replace(/\/+$/, '');
  const docEndpoint = runningHubApiDocEndpoint(value);
  if (docEndpoint) return docEndpoint;
  const alias = RUNNINGHUB_PRODUCT_ALIASES[value.toLowerCase()];
  if (alias) return alias;
  // 家族名匹配：不含版本的家族名（含空格/大小写归一）落到该系列默认端点
  const familyKey = value.toLowerCase().replace(/\s+/g, '');
  const familyAlias = RUNNINGHUB_FAMILY_ALIASES[familyKey];
  if (familyAlias) return familyAlias;
  // 过滤空段与相对路径段（. / ..），防止 path traversal 片段拼进最终任务 URL。
  return value.split('/').filter(segment => segment && segment !== '.' && segment !== '..').join('/');
}

export function isLikelyRunningHubModelEndpoint(modelEndpoint?: string) {
  const normalized = normalizeRunningHubModelEndpoint(modelEndpoint);
  if (!normalized) return false;
  if (!/^[A-Za-z0-9._/-]+$/.test(normalized)) return false;
  if (normalized.split('/').some(segment => segment === '.' || segment === '..')) return false;
  if (/^(query|page-api)$/i.test(normalized)) return false;
  if (/^media\/upload\/binary$/i.test(normalized)) return false;
  if (/^(call-api|search-api|runninghub-api-doc)/i.test(normalized)) return false;
  return true;
}

export function assertRunningHubModelEndpoint(modelEndpoint?: string) {
  const normalized = normalizeRunningHubModelEndpoint(modelEndpoint);
  if (!isLikelyRunningHubModelEndpoint(normalized)) {
    throw new Error('RunningHub 模型 ID 无效，请先在设置中点击"获取模型"并重新选择官方标准模型。');
  }
  return normalized;
}

function rhTaskUrl(baseUrl: string, modelEndpoint: string) {
  return `${rhBase(baseUrl)}/${assertRunningHubModelEndpoint(modelEndpoint)}`;
}

function assertNotAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw signal.reason || new DOMException('RunningHub request aborted', 'AbortError');
}

const RH_FETCH_TIMEOUT_MS = 30_000;

function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number, userSignal?: AbortSignal): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('RunningHub request timeout', 'TimeoutError')), timeoutMs);
  if (userSignal) {
    if (userSignal.aborted) {
      clearTimeout(timer);
      controller.abort(userSignal.reason);
    } else {
      userSignal.addEventListener('abort', () => {
        clearTimeout(timer);
        controller.abort(userSignal.reason);
      }, { once: true });
    }
  }
  return fetch(url, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer));
}

function delay(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason || new DOMException('RunningHub request aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason || new DOMException('RunningHub request aborted', 'AbortError'));
    }, { once: true });
  });
}

/** Submit a task to a RunningHub model endpoint */
export async function rhSubmitTask(
  apiKey: string,
  modelEndpoint: string,
  payload: RHSubmitPayload,
  options: Pick<RHRunOptions, 'baseUrl' | 'signal'> = {},
): Promise<RHTaskResponse> {
  assertNotAborted(options.signal);
  const debugContext = runningHubDebugContext(options.baseUrl || RH_BASE, modelEndpoint, payload);
  const url = rhTaskUrl(options.baseUrl || RH_BASE, modelEndpoint);
  let res: Response;
  try {
    res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: rhHeaders(apiKey),
      body: JSON.stringify(payload),
    }, 60_000, options.signal);
  } catch (error) {
    // 用户停止：照常抛 AbortError，由上层按「已停止」处理。
    if (options.signal?.aborted) throw error;
    // 请求可能已到达服务端（断网、超时）：上游也许已经建了任务并计费，不能当作「没提交」。
    if (isRunningHubSubmitOutcomeUnknown(error)) {
      throw new ProviderSubmissionUnknownError(RH_SUBMIT_UNKNOWN_MESSAGE + '（请求已发出但未收到响应）', error);
    }
    throw error;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    // 5xx / 网关错误：服务端可能已受理；4xx（含 429）是明确拒绝，可以安全地改了再提。
    if (res.status >= 500 || res.status === 408) {
      throw new ProviderSubmissionUnknownError(RH_SUBMIT_UNKNOWN_MESSAGE + `（HTTP ${res.status}）`);
    }
    throw Object.assign(new Error(withRunningHubDebug(`RunningHub submit failed (${res.status}): ${text}`, debugContext)), { rhHttpStatus: res.status });
  }
  let json: any;
  try {
    json = await res.json();
  } catch (parseError) {
    throw new ProviderSubmissionUnknownError(RH_SUBMIT_UNKNOWN_MESSAGE + '（响应无法解析）', parseError);
  }
  const error = rhResponseError(json, 'RunningHub submit');
  if (error) {
    throw new Error(withRunningHubDebug(error, { ...debugContext, response: json }));
  }
  return json;
}

const RH_SUBMIT_UNKNOWN_MESSAGE = 'RunningHub 提交结果未知：供应商可能已创建任务并计费，已禁止自动重提。请先到 RunningHub 任务记录核对，确认没有在跑再重新生成';

/** 提交时的网络层失败（断网、超时）：请求可能已被服务端受理，结果未知。 */
export function isRunningHubSubmitOutcomeUnknown(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'TimeoutError') return true;
  if (err instanceof Error && err.name === 'TimeoutError') return true;
  return err instanceof TypeError;
}

/** Query task status */
export async function rhQueryTask(
  apiKey: string,
  taskId: string,
  options: Pick<RHRunOptions, 'baseUrl' | 'signal'> = {},
): Promise<RHTaskResponse> {
  assertNotAborted(options.signal);
  const res = await fetchWithTimeout(`${rhBase(options.baseUrl)}/query`, {
    method: 'POST',
    headers: rhHeaders(apiKey),
    body: JSON.stringify({ taskId }),
  }, RH_FETCH_TIMEOUT_MS, options.signal);
  if (!res.ok) {
    const text = await res.text();
    const error = new Error(withRunningHubDebug(`RunningHub query failed (${res.status}): ${text}`, {
      baseUrl: rhBase(options.baseUrl),
      taskId,
    }));
    Object.assign(error, { rhHttpStatus: res.status });
    throw error;
  }
  const json = await res.json();
  const error = rhResponseError(json, 'RunningHub query');
  if (error) throw new Error(withRunningHubDebug(error, {
    baseUrl: rhBase(options.baseUrl),
    taskId,
    response: json,
  }));
  return json;
}

/**
 * Cancel a RunningHub server task (best-effort).
 *
 * Endpoint: POST {RH_HOST}/task/openapi/cancel with body {apiKey, taskId}.
 * Documented under ComfyUI Workflows but works for any taskId returned by the
 * v2 standard model API (unified task system). Swallows all errors so abort
 * flow is never blocked by a failed cancel.
 */
/** 从 RunningHub baseUrl（含代理路径前缀）规范推导取消端点。 */
export function rhCancelUrl(baseUrl?: string): string {
  const url = new URL((baseUrl || RH_BASE).trim());
  const prefix = url.pathname.replace(/\/+$/, '').replace(/\/openapi\/v2$/i, '');
  url.pathname = prefix + '/task/openapi/cancel';
  url.search = '';
  url.hash = '';
  return url.toString();
}

/** 请求供应商取消任务；非 2xx 或业务码非 0 时抛错，由调用方决定如何处理。 */
export async function rhCancelTask(
  apiKey: string,
  taskId: string,
  options: Pick<RHRunOptions, 'baseUrl'> = {},
): Promise<void> {
  if (!apiKey || !taskId) return;
  const res = await fetchWithTimeout(rhCancelUrl(options.baseUrl), {
    method: 'POST',
    headers: rhHeaders(apiKey),
    body: JSON.stringify({ apiKey, taskId }),
  }, 15_000);
  if (!res.ok) {
    throw new Error('RunningHub 取消任务失败：HTTP ' + res.status);
  }
  const json = await res.json().catch(() => null);
  const code = firstString(json?.code);
  if (code && code !== '0') {
    throw new Error(('RunningHub 取消任务失败：' + code + ' ' + (firstString(json?.msg) || '')).trim());
  }
}

// ── 上传去重：同一份内容（参考图与首帧 slot 常是同一张图）在有效期内只传一次。
// RunningHub 临时 URL 有效 24h，这里只缓存 12h；失败的上传不缓存。
const RH_UPLOAD_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const RH_UPLOAD_CACHE_MAX_ENTRIES = 200;
/** 超过该大小不做内容哈希（避免为大视频额外读一遍整个文件），直接上传。 */
const RH_UPLOAD_HASH_MAX_BYTES = 64 * 1024 * 1024;
const rhUploadCache = new Map<string, { promise: Promise<string>; expiresAt: number }>();

/** 仅供测试：清空上传去重缓存。 */
export function __resetRunningHubUploadCacheForTests(): void {
  rhUploadCache.clear();
}

function readBlobBytes(file: Blob): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

async function rhUploadCacheKey(apiKey: string, file: Blob, baseUrl?: string): Promise<string | null> {
  if (file.size > RH_UPLOAD_HASH_MAX_BYTES) return null;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  try {
    const digest = await subtle.digest('SHA-256', await readBlobBytes(file));
    const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    // Key 只取尾部做区分，不把完整密钥留在内存索引里。
    return `${rhBase(baseUrl)}|${apiKey.slice(-6)}|${file.type}|${hex}`;
  } catch {
    return null;
  }
}

/** Upload a file and get a temporary URL (valid 24h). Identical content is uploaded once and shared. */
export async function rhUploadFile(
  apiKey: string,
  file: File | Blob,
  fileName?: string,
  options: Pick<RHRunOptions, 'baseUrl' | 'signal'> & { onUploadProgress?: (loaded: number, total?: number) => void } = {},
): Promise<string> {
  assertNotAborted(options.signal);
  const key = await rhUploadCacheKey(apiKey, file, options.baseUrl);
  if (!key) return rhUploadFileUncached(apiKey, file, fileName, options);
  const now = Date.now();
  const hit = rhUploadCache.get(key);
  if (hit && hit.expiresAt > now) {
    options.onUploadProgress?.(file.size, file.size);
    // 共享的上传若因「别人的」取消而失败，本次调用自己没取消就重新上传一次。
    return hit.promise.catch(err => {
      const aborted = err instanceof DOMException && err.name === 'AbortError';
      if (aborted && !options.signal?.aborted) return rhUploadFile(apiKey, file, fileName, options);
      throw err;
    });
  }
  const promise = rhUploadFileUncached(apiKey, file, fileName, options);
  rhUploadCache.set(key, { promise, expiresAt: now + RH_UPLOAD_CACHE_TTL_MS });
  while (rhUploadCache.size > RH_UPLOAD_CACHE_MAX_ENTRIES) {
    const oldest = rhUploadCache.keys().next().value;
    if (oldest === undefined) break;
    rhUploadCache.delete(oldest);
  }
  promise.catch(() => {
    if (rhUploadCache.get(key)?.promise === promise) rhUploadCache.delete(key);
  });
  return promise;
}

async function rhUploadFileUncached(
  apiKey: string,
  file: File | Blob,
  fileName?: string,
  options: Pick<RHRunOptions, 'baseUrl' | 'signal'> & { onUploadProgress?: (loaded: number, total?: number) => void } = {},
): Promise<string> {
  assertNotAborted(options.signal);
  const formData = new FormData();
  formData.append('file', file, fileName || 'upload.png');
  const uploadUrl = `${rhBase(options.baseUrl)}/media/upload/binary`;
  const res = await requestWithUpload(uploadUrl, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + apiKey },
    body: formData,
    signal: options.signal,
    timeoutMs: 30_000,
  }, options.onUploadProgress);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(withRunningHubDebug(`RunningHub upload failed (${res.status}): ${text}`, {
      baseUrl: rhBase(options.baseUrl),
      submitUrl: uploadUrl,
    }));
  }

  const json = await res.json();
  const error = rhResponseError(json, 'RunningHub upload');
  if (error) throw new Error(withRunningHubDebug(error, {
    baseUrl: rhBase(options.baseUrl),
    submitUrl: uploadUrl,
    response: json,
  }));
  const url = firstString(json.data?.download_url, json.data?.fileUrl, json.data?.url, json.download_url, json.fileUrl, json.url);
  if (!/^https?:\/\//i.test(url)) {
    throw new Error(withRunningHubDebug('RunningHub upload failed: 未返回可用媒体 URL。', {
      baseUrl: rhBase(options.baseUrl),
      submitUrl: uploadUrl,
      response: json,
    }));
  }
  return url;
}

/** Convert a data URL to a Blob for upload */
function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mime = header.match(/:(.*?);/)?.[1] || 'image/png';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** Upload a data URL image and get a temporary URL */
export async function rhUploadDataUrl(
  apiKey: string,
  dataUrl: string,
  options: Pick<RHRunOptions, 'baseUrl' | 'signal'> & { onUploadProgress?: (loaded: number, total?: number) => void } = {},
): Promise<string> {
  const blob = dataUrlToBlob(dataUrl);
  const ext = blob.type.split('/')[1] || 'png';
  return rhUploadFile(apiKey, blob, `upload.${ext}`, options);
}

/** RunningHub 任务状态 → 显式阶段。取消类状态是终态；未知状态按进行中处理，由轮询上限兜底。 */
export type RHTaskPhase = 'pending' | 'succeeded' | 'failed' | 'cancelled';
export function rhTaskPhase(status: string | undefined): RHTaskPhase {
  switch ((status || '').toUpperCase()) {
    case 'SUCCESS':
      return 'succeeded';
    case 'FAILED':
    case 'ERROR':
      return 'failed';
    case 'CANCEL':
    case 'CANCELED':
    case 'CANCELLED':
      return 'cancelled';
    default:
      return 'pending';
  }
}

function rhTerminalMessage(phase: 'failed' | 'cancelled', errorMessage: string | undefined, errorCode?: string): string {
  // 带上业务码（如 1519 版权、1026 停服），界面据此区分「可重试」与「需换模型 / 改内容」。
  const codeText = errorCode && errorCode !== '0' ? ` (${errorCode})` : '';
  return (phase === 'cancelled' ? 'RunningHub task cancelled' : 'RunningHub task failed') + codeText + ': ' + (errorMessage || 'Unknown error');
}

/**
 * Submit a task and poll until completion.
 * Returns the final task response with results.
 */
export async function rhRunTask(
  apiKey: string,
  modelEndpoint: string,
  payload: RHSubmitPayload,
  onProgressOrOptions?: ((status: string, attempt: number) => void) | RHRunOptions,
): Promise<RHTaskResponse> {
  const options: RHRunOptions = typeof onProgressOrOptions === 'function'
    ? { onProgress: onProgressOrOptions as RHRunOptions['onProgress'] }
    : onProgressOrOptions || {};
  const debugContext = runningHubDebugContext(options.baseUrl || RH_BASE, modelEndpoint, payload);
  const submitResult = options.resumeTaskId
    ? { taskId: options.resumeTaskId, status: 'QUEUED' as const, errorCode: '', errorMessage: '' }
    : await rhSubmitTask(apiKey, modelEndpoint, payload, options);
  if (submitResult.taskId) await options.onTaskId?.(submitResult.taskId);
  const submitPhase = rhTaskPhase(submitResult.status);
  // 续跑占位永远是 QUEUED，只有真实的提交响应会走到这里。
  if (submitPhase === 'succeeded') return submitResult as RHTaskResponse;
  if (submitPhase === 'failed' || submitPhase === 'cancelled') {
    throw new Error(withRunningHubDebug(rhTerminalMessage(submitPhase, submitResult.errorMessage, submitResult.errorCode), {
      ...debugContext,
      response: { ...submitResult },
    }));
  }
  const taskId = submitResult.taskId;
  if (!taskId) {
    // 提交返回成功却没有 taskId：上游是否建了任务无从得知，按「结果未知」处理，禁止盲目重提。
    throw new ProviderSubmissionUnknownError(RH_SUBMIT_UNKNOWN_MESSAGE + '（未返回 taskId）');
  }
  // 尽力取消上游任务，避免继续消耗额度；取消失败只告警，不能掩盖原始错误。
  const cancelBestEffort = () => rhCancelTask(apiKey, taskId, { baseUrl: options.baseUrl }).catch(cancelError => {
    console.warn('[RunningHub] cancel request failed', { taskId, error: cancelError instanceof Error ? cancelError.message : String(cancelError) });
  });
  let waitedMs = 0;
  let attempt = 0;
  let consecutiveTransient = 0;
  while (waitedMs < POLL_BUDGET_MS) {
    const intervalMs = Math.min(rhPollIntervalMs(waitedMs), POLL_BUDGET_MS - waitedMs);
    try {
      await delay(intervalMs, options.signal);
      waitedMs += intervalMs;
      attempt += 1;
      const result = await rhQueryTask(apiKey, taskId, options);
      consecutiveTransient = 0;
      options.onProgress?.(result.status, attempt);

      const phase = rhTaskPhase(result.status);
      if (phase === 'succeeded') return result;
      if (phase === 'failed' || phase === 'cancelled') {
        throw new Error(
          withRunningHubDebug(rhTerminalMessage(phase, result.errorMessage, result.errorCode), {
            ...debugContext,
            taskId,
            response: { ...result },
          }),
        );
      }
      // pending（QUEUED / RUNNING / 未知非终态）— 继续轮询
    } catch (err) {
      // User abort: stop polling AND cancel the server task so it stops consuming quota.
      if (options.signal?.aborted) {
        await cancelBestEffort();
        throw err;
      }
      // 瞬时查询错误：上游任务多半仍在正常跑，继续轮询；连续多次才判失败，并取消上游避免继续计费。
      if (isRunningHubTransientPollError(err)) {
        consecutiveTransient += 1;
        console.warn('[RunningHub] task status query failed transiently; retrying', {
          attempt,
          consecutive: consecutiveTransient,
          error: err instanceof Error ? err.message : String(err),
        });
        if (consecutiveTransient >= MAX_CONSECUTIVE_TRANSIENT_POLL_ERRORS) {
          // 查询失败 ≠ 生成失败：不取消上游（它多半仍在跑、已经计费），保留任务 ID 交给上层续查。
          throw new ProviderTaskStatusUnknownError(RH_STATUS_UNKNOWN_MESSAGE, taskId, err);
        }
        options.onProgress?.('RUNNING', attempt);
        continue;
      }
      throw err;
    }
  }

  // 本地等待预算耗尽：停止本地轮询 ≠ 上游已取消。不取消已计费的任务，保留任务 ID，重试时续查同一个任务。
  throw new ProviderTaskStatusUnknownError(RH_STATUS_TIMEOUT_MESSAGE, taskId);
}

const RH_STATUS_UNKNOWN_MESSAGE = '网络中断，暂时查不到任务状态。任务可能仍在 RunningHub 生成，点「继续查询」会接着查原任务，不会重新提交或扣费';
const RH_STATUS_TIMEOUT_MESSAGE = '已等待 10 分钟仍未完成。任务可能仍在 RunningHub 生成，点「继续查询」会接着查原任务，不会重新提交或扣费';

export type RunningHubKeyProbe = 'valid' | 'invalid' | 'unreachable';

/**
 * 探测 RunningHub Key：区分「Key 无效」与「连不上服务」。
 * 网络错误、CORS 拦截、超时、5xx 都只说明没连上，不能据此判定 Key 无效。
 */
export async function rhProbeApiKey(apiKey: string, baseUrl?: string): Promise<RunningHubKeyProbe> {
  let res: Response;
  try {
    // Use a lightweight query with a dummy task ID to test auth
    res = await fetchWithTimeout(`${rhBase(baseUrl)}/query`, {
      method: 'POST',
      headers: rhHeaders(apiKey),
      body: JSON.stringify({ taskId: '1234567890123456789' }),
    }, 30_000);
  } catch {
    return 'unreachable';
  }
  // If auth fails, RunningHub may still return HTTP 200 with a business error code.
  // A missing dummy task means the key reached the API; auth codes/messages mean it did not.
  if (res.status === 401 || res.status === 403) return 'invalid';
  if (res.status >= 500) return 'unreachable';
  const json = await res.json().catch(() => null);
  const code = firstString(json?.errorCode, json?.code);
  const message = firstString(json?.errorMessage, json?.msg, json?.message);
  if (/^(401|403|802|806)$/i.test(code) || /api\s*key|apikey|unauthori[sz]ed|forbidden|permission|token|认证|鉴权|权限/i.test(message)) {
    return 'invalid';
  }
  return 'valid';
}

/** Quick test: verify API key validity（连不上也返回 false；需要区分原因时用 rhProbeApiKey）。 */
export async function rhTestApiKey(apiKey: string, baseUrl?: string): Promise<boolean> {
  return (await rhProbeApiKey(apiKey, baseUrl)) === 'valid';
}
