// 视频节点的当前播放位置（秒）：节点内 <video> 的 timeupdate 写入，节点工具条「截取当前帧」读取。
// 只是一个进程内的读数缓存，不进项目文件、不参与撤销。
const playheads = new Map<string, number>();

export function setVideoPlayhead(nodeId: string, seconds: number) {
  if (!nodeId || !Number.isFinite(seconds) || seconds < 0) return;
  playheads.set(nodeId, seconds);
}

export function getVideoPlayhead(nodeId: string): number {
  return playheads.get(nodeId) ?? 0;
}

export function clearVideoPlayhead(nodeId: string) {
  playheads.delete(nodeId);
}
