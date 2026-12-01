import { invoke, isTauri } from '@tauri-apps/api/core';

function downloadBlobInBrowser(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}

const EXTENSION_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'application/json': 'json',
  'application/zip': 'zip',
};

function withExtension(filename: string, mimeType: string): string {
  if (/\.[a-z0-9]{1,5}$/i.test(filename)) return filename;
  const extension = EXTENSION_BY_MIME[mimeType.split(';')[0].trim().toLowerCase()];
  return extension ? filename + '.' + extension : filename;
}

// jsdom 等环境的 Blob 可能没有 arrayBuffer()，回退 FileReader。
function blobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer().then(buffer => new Uint8Array(buffer));
  const { promise, resolve, reject } = Promise.withResolvers<Uint8Array>();
  const reader = new FileReader();
  reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
  reader.onerror = () => reject(reader.error || new Error('无法读取文件数据'));
  reader.readAsArrayBuffer(blob);
  return promise;
}

// 保存文件到本地。桌面端弹系统“另存为”并由 Rust 写盘（打包后 WebView 的 <a download> 不可靠）；
// Web 端走浏览器下载。返回 false 表示用户在桌面端取消了保存。
export async function saveBlob(blob: Blob, filename: string): Promise<boolean> {
  const name = withExtension(filename, blob.type);
  if (typeof window !== 'undefined' && isTauri()) {
    const savedPath = await invoke<string | null>('desktop_save_file', await blobBytes(blob), {
      headers: { 'x-iris-file-name': encodeURIComponent(name) },
    });
    return savedPath !== null;
  }
  downloadBlobInBrowser(blob, name);
  return true;
}
