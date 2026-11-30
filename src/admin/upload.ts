import { api, type Media } from './api';

const MAX_SIDE = 2400;
const KEEP_IF_UNDER = 1_500_000;
const ACCEPT = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'];
export const ACCEPT_ATTR = ACCEPT.join(',');

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

const toBlob = (c: HTMLCanvasElement, type: string, q: number) => new Promise<Blob | null>((res) => c.toBlob(res, type, q));

/**
 * Yüklemeden önce tarayıcıda küçültür: en uzun kenar 2400px, WebP (desteklenmiyorsa JPEG).
 * Zaten küçük olan dosyalara dokunmaz. Sitedeki son boyutlandırmayı Astro derlemede yapar.
 */
export async function prepareImage(file: File): Promise<{ blob: Blob; name: string }> {
  if (!ACCEPT.includes(file.type)) throw new Error(`${file.name}: desteklenmeyen dosya türü. JPG, PNG, WebP, AVIF ya da GIF seç.`);
  if (file.type === 'image/gif') {
    if (file.size > 3_000_000) throw new Error(`${file.name}: GIF en fazla 3 MB olabilir.`);
    return { blob: file, name: file.name };
  }
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error(`${file.name}: görsel açılamadı.`);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  if (scale === 1 && file.size <= KEEP_IF_UNDER) {
    bmp.close();
    return { blob: file, name: file.name };
  }
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  let blob = await toBlob(c, 'image/webp', 0.88);
  if (!blob || blob.type !== 'image/webp') blob = await toBlob(c, 'image/jpeg', 0.88);
  if (!blob) throw new Error(`${file.name}: görsel işlenemedi.`);
  if (blob.size > 3_000_000) blob = (await toBlob(c, 'image/jpeg', 0.75)) ?? blob;
  return { blob, name: file.name };
}

export async function uploadFile(file: File): Promise<Media> {
  const { blob, name } = await prepareImage(file);
  return api.upload(name, await toBase64(blob));
}

export function pickFiles(multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = ACCEPT_ATTR;
    input.multiple = multiple;
    input.addEventListener('change', () => resolve(Array.from(input.files ?? [])));
    input.click();
  });
}
